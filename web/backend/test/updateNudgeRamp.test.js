// The owner's ramp: wave 1 at most 100, wave 2 at most 500, wave 3 at most 2,000, later waves at most 5,000, and a wave may
// only start after the previous one is complete, at least 24 hours old, and clean. The world is larger than every cap, so a
// cap that is not enforced shows up as a larger send.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WAVE_MAX } from '../services/updateNudge/config.js';
import { NOW, later, cfg, world, fakeMailer, run, deliver, runWaves } from './helpers/nudgeKit.js';

test('each wave is capped by its place in the ramp: 100, 500, 2000, then 5000', async () => {
    const w = world(9500);
    const mailer = fakeMailer();
    const results = await runWaves(w, mailer, 4, 100000);
    assert.deepEqual(results.map((r) => r.sent), [100, 500, 2000, 5000]);
    assert.deepEqual(results.map((r) => r.wanted), [100, 500, 2000, 5000]);
    assert.equal(mailer.sent.length, 7600);
    assert.equal(new Set(mailer.sent.map((m) => m.to)).size, 7600, 'nobody is mailed twice');
});

test('a smaller size is honoured, a bigger one is cut to the wave cap', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    const first = await run(w, { mailer, wave: 1, size: 60 });
    assert.equal(first.sent, 60);
    deliver(w, 1);
    const second = await run(w, { mailer, wave: 2, size: 5000, now: later(48) });
    assert.equal(second.sent, 500, 'asking for 5000 in wave 2 must not send more than 500');
});

test('the ramp tops out at 5000 for every later wave', () => {
    assert.equal(WAVE_MAX, 5000);
});

test('wave 3 may not start until wave 2 has been run, even if wave 1 is clean', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 100 });
    deliver(w, 1);
    const r = await run(w, { mailer, wave: 3, size: 2000, now: later(72) });
    assert.equal(r.skipped, 'previous_wave_missing');
    assert.equal(mailer.sent.length, 100);
});

test('the previous wave must be complete: a wave that did not finish blocks the next', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 100 });
    deliver(w, 1);
    // the process died before the wave was marked complete
    delete w.db.store.update_nudge_campaigns[0].wave_progress;
    const r = await run(w, { mailer, wave: 2, size: 500, now: later(48) });
    assert.equal(r.skipped, 'previous_wave_incomplete');
    assert.equal(mailer.sent.length, 100);
});

test('a mail left in the sending state blocks the next wave', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 100 });
    deliver(w, 1);
    w.db.store.update_nudge_ledger.find((x) => x.arm === 'send').state = 'sending';
    const r = await run(w, { mailer, wave: 2, size: 500, now: later(48) });
    assert.equal(r.skipped, 'previous_wave_incomplete');
});

test('the previous wave must be at least 24 hours old', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    // every mail of wave 1 is stamped at exactly NOW
    await run(w, { mailer, wave: 1, size: 100, clock: () => NOW });
    deliver(w, 1);
    const young = await run(w, { mailer, wave: 2, size: 500, now: new Date(NOW.getTime() + 24 * 3600e3 - 1) });
    assert.equal(young.skipped, 'previous_wave_settling');
    const old = await run(w, { mailer, wave: 2, size: 500, now: new Date(NOW.getTime() + 24 * 3600e3) });
    assert.equal(old.sent, 500);
});

test('a configured delivery wait longer than 24 hours also delays the next wave', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    const config = cfg({ UPDATE_NUDGE_DELIVERY_WAIT_HOURS: '48' });
    await run(w, { mailer, wave: 1, size: 100, config });
    deliver(w, 1);
    const early = await run(w, { mailer, wave: 2, size: 500, config, now: later(30) });
    assert.equal(early.skipped, 'previous_wave_settling');
    const ok = await run(w, { mailer, wave: 2, size: 500, config, now: later(49) });
    assert.equal(ok.sent, 500);
});

test('the previous wave must be clean: a complaint blocks, even if the campaign row was not halted', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 100 });
    deliver(w, 1);
    const row = w.db.store.update_nudge_ledger.find((x) => x.arm === 'send');
    row.complained_at = NOW.toISOString();
    row.state = 'complained';
    const r = await run(w, { mailer, wave: 2, size: 500, now: later(48) });
    assert.equal(r.skipped, 'previous_wave_not_clean');
});

test('bounce rate is judged on delivered plus bounced and must be under 2 percent', async () => {
    const make = async (bounced) => {
        const w = world(1500);
        const mailer = fakeMailer();
        await run(w, { mailer, wave: 1, size: 100 });
        deliver(w, 1);
        const sent = w.db.store.update_nudge_ledger.filter((x) => x.arm === 'send');
        // 100 mails: `bounced` of them bounced, 98 were reported delivered, any others got no event
        sent.slice(0, bounced).forEach((x) => { x.state = 'bounced'; x.bounced_at = NOW.toISOString(); delete x.delivered_at; });
        sent.slice(bounced).forEach((x, i) => { if (i >= 98) delete x.delivered_at; });
        return run(w, { mailer, wave: 2, size: 500, now: later(48), config: cfg({ UPDATE_NUDGE_MIN_DELIVERED_SHARE: '0.5' }) });
    };
    assert.equal((await make(1)).sent, 500, '1 bounce of 99 events is under 2 percent');
    assert.equal((await make(2)).skipped, 'previous_wave_not_clean', '2 of 100 events is exactly 2 percent, which is not under');
});

test('a tripped auto-halt keeps every later wave closed', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 100 });
    deliver(w, 1);
    w.db.store.update_nudge_campaigns[0].state = 'halted';
    const r = await run(w, { mailer, wave: 2, size: 500, now: later(48) });
    assert.equal(r.skipped, 'halted');
});

test('webhook events must have arrived for the previous wave: none at all refuses the next wave', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 100 });
    // no delivered event was ever received
    const r = await run(w, { mailer, wave: 2, size: 500, now: later(48) });
    assert.equal(r.skipped, 'webhook_silent');
    assert.equal(mailer.sent.length, 100);
});

test('webhook events for fewer than half of the previous wave refuse the next wave; half is enough', async () => {
    const attempt = async (share) => {
        const w = world(1500);
        const mailer = fakeMailer();
        await run(w, { mailer, wave: 1, size: 100 });
        deliver(w, 1, share);
        return run(w, { mailer, wave: 2, size: 500, now: later(48) });
    };
    assert.equal((await attempt(0.49)).skipped, 'webhook_silent');
    assert.equal((await attempt(0.5)).sent, 500);
});

test('the delivered share can be made stricter by the environment but never looser', async () => {
    assert.equal(cfg({ UPDATE_NUDGE_MIN_DELIVERED_SHARE: '0.9' }).minDeliveredShare, 0.9);
    assert.equal(cfg({ UPDATE_NUDGE_MIN_DELIVERED_SHARE: '0.1' }).minDeliveredShare, 0.5);
    assert.equal(cfg({ UPDATE_NUDGE_MIN_DELIVERED_SHARE: 'x' }).minDeliveredShare, 0.5);
    assert.equal(cfg({ UPDATE_NUDGE_MIN_DELIVERED_SHARE: '7' }).minDeliveredShare, 1);
    const w = world(1500);
    const mailer = fakeMailer();
    const config = cfg({ UPDATE_NUDGE_MIN_DELIVERED_SHARE: '0.9' });
    await run(w, { mailer, wave: 1, size: 100, config });
    deliver(w, 1, 0.8);
    const r = await run(w, { mailer, wave: 2, size: 500, config, now: later(48) });
    assert.equal(r.skipped, 'webhook_silent');
});

test('the wave summary shows how many of the previous wave were reported delivered', async () => {
    const w = world(1500);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 100 });
    deliver(w, 1);
    const r = await run(w, { mailer, wave: 2, size: 500, now: later(48) });
    assert.deepEqual(r.previousWave, { wave: 1, accepted: 100, delivered: 100, bounced: 0, events: 100 });
});
