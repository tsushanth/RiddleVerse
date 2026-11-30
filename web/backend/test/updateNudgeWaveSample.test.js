// A wave unlocks the next only if it was a real sample: it must have accepted at least half of its cap, unless the
// audience ran out. A tiny or interrupted wave must not unlock a bigger one (recheck probes GAP-1 and GAP-2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcile } from '../services/updateNudge/reconcile.js';
import { NOW, later, cfg, world, fakeMailer, run, deliver } from './helpers/nudgeKit.js';

const campaignRow = (w) => w.db.store.update_nudge_campaigns[0];

test('GAP-1: a one-mail wave 1 does not unlock wave 2, however clean and old it is', async () => {
    const w = world(5000);
    const mailer = fakeMailer();
    const r1 = await run(w, { mailer, wave: 1, size: 1 });
    assert.equal(r1.sent, 1);
    deliver(w, 1);
    const r2 = await run(w, { mailer, wave: 2, size: 500, now: later(48) });
    assert.equal(r2.skipped, 'previous_wave_too_small');
    assert.equal(mailer.sent.length, 1);
});

test('GAP-1: the 1 / 1 / 2000 chain from the recheck cannot start', async () => {
    const w = world(5000);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 1 });
    deliver(w, 1);
    assert.equal((await run(w, { mailer, wave: 2, size: 1, now: later(48) })).skipped, 'previous_wave_too_small');
    assert.equal((await run(w, { mailer, wave: 3, size: 2000, now: later(96) })).skipped, 'previous_wave_missing');
    assert.equal(mailer.sent.length, 1);
});

test('the threshold is half of the previous wave cap, rounded up: 49 of 100 is too small, 50 passes', async () => {
    const small = world(3000);
    const m1 = fakeMailer();
    await run(small, { mailer: m1, wave: 1, size: 49 });
    deliver(small, 1);
    assert.equal((await run(small, { mailer: m1, wave: 2, size: 500, now: later(48) })).skipped, 'previous_wave_too_small');
    const ok = world(3000);
    const m2 = fakeMailer();
    await run(ok, { mailer: m2, wave: 1, size: 50 });
    deliver(ok, 1);
    const r = await run(ok, { mailer: m2, wave: 2, size: 500, now: later(48) });
    assert.equal(r.skipped, undefined);
    assert.equal(r.sent, 500);
});

test('the threshold scales with the ramp: wave 3 needs 250 from wave 2, wave 4 needs 1000 from wave 3', async () => {
    const w = world(6000);
    const mailer = fakeMailer();
    await run(w, { mailer, wave: 1, size: 100 }); deliver(w, 1);
    const r2 = await run(w, { mailer, wave: 2, size: 249, now: later(48) });
    assert.equal(r2.sent, 249); deliver(w, 2);
    assert.equal((await run(w, { mailer, wave: 3, size: 2000, now: later(96) })).skipped, 'previous_wave_too_small');
    const w2 = world(6000);
    const m2 = fakeMailer();
    await run(w2, { mailer: m2, wave: 1, size: 100 }); deliver(w2, 1);
    await run(w2, { mailer: m2, wave: 2, size: 250, now: later(48) }); deliver(w2, 2);
    const r3 = await run(w2, { mailer: m2, wave: 3, size: 999, now: later(96) });
    assert.equal(r3.sent, 999); deliver(w2, 3);
    assert.equal((await run(w2, { mailer: m2, wave: 4, size: 5000, now: later(144) })).skipped, 'previous_wave_too_small');
});

test('a small wave that ran out of audience is recorded as exhausted and does not block the next wave', async () => {
    const w = world(30, () => ({}));
    const mailer = fakeMailer();
    const r1 = await run(w, { mailer, wave: 1, size: 100 });
    assert.ok(r1.sent > 0 && r1.sent < 50, `sent ${r1.sent}`);
    assert.equal(r1.exhausted, true);
    assert.equal(campaignRow(w).wave_progress[1].exhausted, true);
    deliver(w, 1);
    const r2 = await run(w, { mailer, wave: 2, size: 500, now: later(48) });
    assert.notEqual(r2.skipped, 'previous_wave_too_small');
});

test('a wave that fell short of its wanted size only because the caller asked for less is not exhausted', async () => {
    const w = world(3000);
    const r1 = await run(w, { mailer: fakeMailer(), wave: 1, size: 10 });
    assert.equal(r1.exhausted, false);
    assert.equal(campaignRow(w).wave_progress[1].exhausted, false);
});

test('a wave stopped part-way is not exhausted even if few mails went out', async () => {
    const w = world(3000);
    const mailer = { sent: [], async send(msg) { if (this.sent.length >= 2) throw Object.assign(new Error('rejected'), { hard: true, code: 'invalid_recipient' }); this.sent.push(msg); return { id: `msg_${this.sent.length}` }; } };
    const r = await run(w, { mailer, wave: 1, size: 100 });
    assert.equal(r.stopped, 'provider_rejected');
    assert.equal(r.exhausted, false);
    assert.ok(!campaignRow(w).wave_progress?.[1]);
});

test('GAP-2: reconcile closes a one-mail interrupted wave 1 as partial, and wave 2 stays refused', async () => {
    const w = world(3000);
    const mailer = fakeMailer();
    const config = cfg();
    w.db.failOn['update update_nudge_ledger'] = (n, row) => (row && row.state === 'sent' ? { code: 'XX000', message: 'boom' } : null);
    const r1 = await run(w, { mailer, wave: 1, size: 100, config });
    assert.equal(r1.stopped, 'ledger_unconfirmed');
    for (const key of Object.keys(w.db.failOn)) delete w.db.failOn[key];
    const rec = await reconcile({ db: w.db, config, now: later(30) });
    assert.equal(rec.resumed, true);
    assert.equal(campaignRow(w).wave_progress[1].partial, true);
    assert.notEqual(campaignRow(w).wave_progress[1].exhausted, true, 'reconcile never claims the audience was exhausted');
    deliver(w, 1);
    w.db.store.update_nudge_ledger.filter((x) => x.state === 'sent').forEach((x) => { x.delivered_at = NOW.toISOString(); });
    const r2 = await run(w, { mailer, wave: 2, size: 500, config, now: later(72) });
    assert.equal(r2.skipped, 'previous_wave_too_small');
    assert.equal(mailer.sent.length, 1);
});

test('a partial wave that did reach half of its cap still unlocks the next one', async () => {
    const w = world(3000);
    const mailer = fakeMailer();
    const config = cfg();
    let sentOk = 0;
    w.db.failOn['update update_nudge_ledger'] = (n, row) => (row && row.state === 'sent' && ++sentOk >= 61 ? { code: 'XX000' } : null);
    const r1 = await run(w, { mailer, wave: 1, size: 100, config });
    assert.equal(r1.stopped, 'ledger_unconfirmed');
    for (const key of Object.keys(w.db.failOn)) delete w.db.failOn[key];
    const rec = await reconcile({ db: w.db, config, now: later(30) });
    assert.equal(rec.resumed, true);
    deliver(w, 1);
    w.db.store.update_nudge_ledger.filter((x) => x.state === 'sent').forEach((x) => { x.delivered_at = NOW.toISOString(); });
    const r2 = await run(w, { mailer, wave: 2, size: 500, config, now: later(72) });
    assert.equal(r2.skipped, undefined);
});
