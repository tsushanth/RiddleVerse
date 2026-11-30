// A campaign state that cannot be read for a moment must not end the campaign. The per-mail read is tried 4 times with
// growing pauses (4.75 s in all); if it still fails the run STOPS, sends nothing more, writes nothing to the campaign
// row (no halt), and the wave is finished later with `--resume`. A kill or halt seen in the database still stops the run
// before the next mail, and a row that is missing or unusable (the database answered, but nonsense) still halts it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createHandlers } from '../services/updateNudge/handlers.js';
import { STATE_READ_PAUSES_MS } from '../services/updateNudge/campaign.js';
import { runCli, USAGE } from '../services/updateNudge/cli.js';
import { templateFingerprint } from '../services/updateNudge/template.js';
import { NOW, WH_SECRET, ENV, keys, cfg, tmpFile, world, fakeMailer, run, deliver, later } from './helpers/nudgeKit.js';

const ERR = { code: 'XX000', message: 'down' };
const campaignRow = (w) => w.db.store.update_nudge_campaigns[0];
const sendRows = (w) => w.db.store.update_nudge_ledger.filter((r) => r.arm === 'send');
const BATCH = { UPDATE_NUDGE_BATCH_SIZE: '100' };
const campaignWrites = (w) => w.db.calls.filter((c) => c === 'update update_nudge_campaigns' || c === 'insert update_nudge_campaigns').length;

/** The next `k` reads of the campaign table fail (error object, or an exception), then the database answers again. */
function blip(w, k, how = 'error') {
    let left = k;
    w.db.failOn['select update_nudge_campaigns'] = () => {
        if (left <= 0) return null;
        left--;
        if (how === 'thrown') throw new Error('connection reset');
        return ERR;
    };
}
/** A mailer that starts the failure right after its `at`-th mail, so the very next per-mail read is the first to fail. */
const blipAfter = (w, at, k, how) => fakeMailer({ onSend: async (_m, n) => { if (n === at) blip(w, k, how); } });
const heal = (w) => { for (const key of Object.keys(w.db.failOn)) delete w.db.failOn[key]; };

function signed(payload) {
    const id = `evt_${Math.random().toString(36).slice(2)}`;
    const at = Math.floor(NOW.getTime() / 1000);
    const raw = Buffer.from(JSON.stringify(payload));
    const key = Buffer.from(WH_SECRET.replace(/^whsec_/, ''), 'base64');
    const sig = crypto.createHmac('sha256', key).update(`${id}.${at}.${raw.toString()}`).digest('base64');
    return { body: raw, headers: { 'svix-id': id, 'svix-timestamp': String(at), 'svix-signature': `v1,${sig}` } };
}
const fakeRes = () => { const r = { code: 200 }; r.status = (c) => { r.code = c; return r; }; r.send = () => r; r.type = () => r; return r; };

// ---------- a blip is ridden out ----------

for (const how of ['error', 'thrown']) {
    for (const k of [1, 2, 3]) {
        test(`${k} failed state read(s) in a row (${how}) are ridden out: the run goes on and the wave completes`, async () => {
            const w = world(300);
            const sleeps = [];
            const mailer = blipAfter(w, 2, k, how);
            const r = await run(w, { mailer, size: 30, config: cfg({ ...BATCH, UPDATE_NUDGE_FALLBACK_FILE: tmpFile() }), sleep: async (ms) => { sleeps.push(ms); } });
            assert.equal(r.stopped, null);
            assert.equal(mailer.sent.length, 30);
            assert.equal(campaignRow(w).state, 'active');
            assert.equal(campaignRow(w).halted_reason ?? null, null);
            assert.equal(campaignRow(w).wave_progress[1].complete, true);
            for (const ms of STATE_READ_PAUSES_MS.slice(0, k)) assert.ok(sleeps.includes(ms), `paused ${ms} ms`);
            for (const ms of STATE_READ_PAUSES_MS.slice(k)) assert.ok(!sleeps.includes(ms), `no ${ms} ms pause after the read worked`);
        });
    }
}

test('the pauses grow, there are 4 tries, and the total wait is within about 5 seconds', () => {
    assert.equal(STATE_READ_PAUSES_MS.length, 3, '4 tries, 3 pauses');
    assert.ok(STATE_READ_PAUSES_MS.every((ms, i) => i === 0 || ms > STATE_READ_PAUSES_MS[i - 1]));
    const total = STATE_READ_PAUSES_MS.reduce((a, b) => a + b, 0);
    assert.ok(total >= 4000 && total <= 5000, `total ${total} ms`);
});

// ---------- it does not clear up: the run stops, nothing else happens ----------

for (const how of ['error', 'thrown']) {
    test(`4 failed state reads in a row (${how}) stop the run with state_unreadable: nothing more is sent, the campaign row is not touched`, async () => {
        const w = world(300);
        const file = tmpFile();
        const reports = [];
        const sleeps = [];
        let atStop;
        const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) { blip(w, 99, how); atStop = { row: JSON.stringify(campaignRow(w)), writes: campaignWrites(w) }; } } });
        const r = await run(w, { mailer, size: 100, config: cfg({ ...BATCH, UPDATE_NUDGE_FALLBACK_FILE: file }), sleep: async (ms) => { sleeps.push(ms); }, report: (...a) => reports.push(a) });
        assert.equal(r.stopped, 'state_unreadable');
        assert.equal(mailer.sent.length, 2, 'nothing is sent while the state is unknown');
        assert.equal(sendRows(w).length, 2, 'no ledger row for a mail that was not sent');
        assert.equal(JSON.stringify(campaignRow(w)), atStop.row, 'the campaign row is exactly as it was');
        assert.equal(campaignWrites(w), atStop.writes, 'no write to the campaign table at all');
        assert.equal(campaignRow(w).state, 'active');
        assert.equal(campaignRow(w).wave_progress?.[1], undefined, 'the wave is not marked complete');
        assert.ok(!fs.existsSync(file) || fs.readFileSync(file, 'utf8').trim() === '', 'nothing in the fallback file, so a rerun is not blocked as unreconciled');
        assert.equal(reports.length, 1, 'one report, not one per mail');
        assert.deepEqual(sleeps.slice(-3), STATE_READ_PAUSES_MS, 'the pauses were all taken, in order');
        assert.ok(r.logs.some((l) => l.includes('could not be read')));
        assert.equal(r.skipped, undefined);
    });
}

test('an unreadable state at the first batch start sends nothing and leaves the campaign active', async () => {
    const w = world(300, () => ({}), { db: { failOn: { 'select update_nudge_campaigns': (n) => (n >= 3 ? ERR : null) } } });
    const mailer = fakeMailer();
    const r = await run(w, { mailer, size: 100 });
    assert.equal(r.stopped, 'state_unreadable');
    assert.equal(mailer.sent.length, 0);
    assert.equal(sendRows(w).length, 0);
    assert.equal(campaignRow(w).state, 'active');
});

// ---------- the wave can be finished: no recipient twice, nobody beyond the cap ----------

function assertNoDuplicates(w, mailer) {
    const to = mailer.sent.map((m) => m.to);
    assert.equal(new Set(to).size, to.length, 'no address mailed twice');
    const idem = mailer.sent.map((m) => m.idempotencyKey);
    assert.equal(new Set(idem).size, idem.length, 'no idempotency key used twice');
    const hashes = w.db.store.update_nudge_ledger.map((r) => r.email_hash);
    assert.equal(new Set(hashes).size, hashes.length, 'one ledger row per person');
    assert.equal(sendRows(w).filter((r) => r.state === 'sent').length, mailer.sent.length, 'every mail has a confirmed row');
}

test('after a state_unreadable stop, running the wave again WITHOUT --resume still does nothing (wave_already_ran)', async () => {
    const w = world(300);
    const mailer = blipAfter(w, 2, 99);
    await run(w, { mailer, size: 100, config: cfg(BATCH) });
    heal(w);
    const again = await run(w, { mailer, size: 100, config: cfg(BATCH) });
    assert.equal(again.skipped, 'wave_already_ran');
    assert.equal(mailer.sent.length, 2);
});

test('--resume finishes the wave after a state_unreadable stop: the rest come from outside the ledger, nobody twice, wave complete', async () => {
    const w = world(300);
    const mailer = blipAfter(w, 2, 99);
    const first = await run(w, { mailer, size: 100, config: cfg(BATCH) });
    assert.equal(first.stopped, 'state_unreadable');
    const firstTwo = mailer.sent.map((m) => m.to);
    heal(w);
    const r = await run(w, { mailer, size: 100, resume: true, config: cfg(BATCH) });
    assert.equal(r.stopped, null);
    assert.equal(r.resumed, true);
    assert.equal(r.alreadyInWave, 2);
    assert.equal(r.sent, 98);
    assert.equal(mailer.sent.length, 100, 'exactly the wave size in total');
    assert.deepEqual(mailer.sent.slice(0, 2).map((m) => m.to), firstTwo);
    assertNoDuplicates(w, mailer);
    assert.equal(campaignRow(w).state, 'active');
    const done = campaignRow(w).wave_progress[1];
    assert.equal(done.complete, true);
    assert.equal(done.sent, 100);
    assert.equal(done.resumed, true);
    const again = await run(w, { mailer, size: 100, resume: true, config: cfg(BATCH) });
    assert.equal(again.skipped, 'wave_already_ran', 'a completed wave cannot be resumed');
    assert.equal(mailer.sent.length, 100);
});

test('a wave interrupted several times is finished by repeated --resume, still without a duplicate and never over its cap', async () => {
    const w = world(400);
    const mailer = fakeMailer();
    let attempt = 0;
    for (const target of [5, 17, 40]) {
        w.db.failOn['select update_nudge_campaigns'] = () => (mailer.sent.length >= target ? ERR : null);
        const r = await run(w, { mailer, size: 100, resume: attempt++ > 0, config: cfg(BATCH) });
        assert.equal(r.stopped, 'state_unreadable');
        assert.equal(mailer.sent.length, target);
        heal(w);
    }
    const last = await run(w, { mailer, size: 100, resume: true, config: cfg(BATCH) });
    assert.equal(last.stopped, null);
    assert.equal(mailer.sent.length, 100);
    assertNoDuplicates(w, mailer);
    assert.equal(campaignRow(w).wave_progress[1].complete, true);
});

test('a state_unreadable stop before the first mail leaves the held-out people alone; --resume then draws the wave', async () => {
    const w = world(300, () => ({}), { db: { failOn: { 'select update_nudge_campaigns': (n) => (n >= 3 ? ERR : null) } } });
    const mailer = fakeMailer();
    const first = await run(w, { mailer, size: 100, config: cfg(BATCH) });
    assert.equal(first.stopped, 'state_unreadable');
    assert.equal(mailer.sent.length, 0);
    const held = w.db.store.update_nudge_ledger.filter((r) => r.arm === 'holdout').length;
    assert.ok(held > 0, 'the draw had already written hold-out rows');
    heal(w);
    const r = await run(w, { mailer, size: 100, resume: true, config: cfg(BATCH) });
    assert.equal(r.stopped, null);
    assert.equal(mailer.sent.length, 100);
    assertNoDuplicates(w, mailer);
    const heldTo = new Set(w.db.store.update_nudge_ledger.filter((x) => x.arm === 'holdout').map((x) => x.email_hash));
    assert.ok(sendRows(w).every((x) => !heldTo.has(x.email_hash)), 'nobody is both held out and mailed');
});

test('--resume never goes over the wave cap or the requested size', async () => {
    const w = world(900);
    const mailer = blipAfter(w, 40, 99);
    await run(w, { mailer, size: 100, config: cfg(BATCH) });
    heal(w);
    const big = await run(w, { mailer, size: 1000, resume: true, config: cfg(BATCH) });
    assert.equal(big.stopped, null);
    assert.equal(mailer.sent.length, 100, 'wave 1 is capped at 100 in total, however large --size is');
    const w2 = world(900);
    const m2 = blipAfter(w2, 40, 99);
    await run(w2, { mailer: m2, size: 100, config: cfg(BATCH) });
    heal(w2);
    const small = await run(w2, { mailer: m2, size: 60, resume: true, config: cfg(BATCH) });
    assert.equal(m2.sent.length, 60, 'a smaller --size is a smaller wave in total');
    assert.equal(small.stopped, null);
    const w3 = world(900);
    const m3 = blipAfter(w3, 40, 99);
    await run(w3, { mailer: m3, size: 100, config: cfg(BATCH) });
    heal(w3);
    const full = await run(w3, { mailer: m3, size: 30, resume: true, config: cfg(BATCH) });
    assert.equal(full.skipped, 'wave_already_full');
    assert.equal(m3.sent.length, 40);
});

test('a later wave can be resumed too, and the next wave stays blocked until it is complete', async () => {
    const w = world(900);
    const m1 = fakeMailer();
    await run(w, { mailer: m1, wave: 1, size: 100, config: cfg(BATCH) });
    deliver(w, 1);
    const m2 = fakeMailer({ onSend: async (_m, n) => { if (n === 120) blip(w, 99); } });
    const first = await run(w, { mailer: m2, wave: 2, size: 500, now: later(48), config: cfg(BATCH) });
    assert.equal(first.stopped, 'state_unreadable');
    assert.equal(m2.sent.length, 120);
    heal(w);
    const skip = await run(w, { mailer: m2, wave: 3, size: 2000, now: later(96), config: cfg(BATCH) });
    assert.equal(skip.skipped, 'previous_wave_incomplete');
    const r = await run(w, { mailer: m2, wave: 2, size: 500, resume: true, now: later(48), config: cfg(BATCH) });
    assert.equal(r.stopped, null);
    assert.equal(m2.sent.length, 500);
    assert.equal(sendRows(w).filter((x) => x.wave === 2).length, 500);
    const all = [...m1.sent, ...m2.sent].map((m) => m.to);
    assert.equal(new Set(all).size, all.length, 'nobody mailed in both waves, nobody twice');
    assert.equal(campaignRow(w).wave_progress[2].complete, true);
});

// ---------- --resume is not a way around anything ----------

test('--resume refuses where there is nothing safe to resume', async () => {
    // a wave that does not exist
    const fresh = world(300);
    assert.equal((await run(fresh, { resume: true })).skipped, 'nothing_to_resume');
    assert.equal(fresh.db.store.update_nudge_ledger.length, 0);
    // a mail whose outcome is unknown (a row still in 'sending'): reconcile first
    const w = world(300);
    const mailer = blipAfter(w, 5, 99);
    await run(w, { mailer, size: 100, config: cfg(BATCH) });
    heal(w);
    sendRows(w)[0].state = 'sending';
    const sending = await run(w, { mailer, size: 100, resume: true, config: cfg(BATCH) });
    assert.equal(sending.skipped, 'wave_unsettled');
    assert.equal(mailer.sent.length, 5);
    // a later wave already has rows
    const later1 = world(300);
    const m = blipAfter(later1, 5, 99);
    await run(later1, { mailer: m, size: 100, config: cfg(BATCH) });
    heal(later1);
    later1.db.store.update_nudge_ledger.push({ campaign_id: 'update_nudge_1', email_hash: 'x'.repeat(64), arm: 'send', wave: 2, state: 'sent', sent_at: NOW.toISOString(), key_id: 'k1' });
    assert.equal((await run(later1, { mailer: m, size: 100, resume: true, config: cfg(BATCH) })).skipped, 'wave_not_latest');
    assert.equal(m.sent.length, 5);
});

test('--resume does not undo a kill or a halt, and a complaint still blocks it', async () => {
    for (const patch of [{ state: 'killed', halted_reason: 'operator' }, { state: 'halted', halted_reason: 'complaint' }, { state: 'halted', halted_reason: 'ledger_unconfirmed' }, { state: 'halted', halted_reason: 'bounce_rate' }]) {
        const w = world(300);
        const mailer = blipAfter(w, 5, 99);
        await run(w, { mailer, size: 100, config: cfg(BATCH) });
        heal(w);
        Object.assign(campaignRow(w), patch);
        const r = await run(w, { mailer, size: 100, resume: true, config: cfg(BATCH) });
        assert.equal(r.skipped, patch.state, patch.halted_reason);
        assert.equal(mailer.sent.length, 5, patch.halted_reason);
        assert.equal(campaignRow(w).state, patch.state, 'the state is unchanged');
    }
    // a complaint recorded on a ledger row while the campaign row still says active: the first batch check halts it
    const w = world(300);
    const mailer = blipAfter(w, 5, 99);
    await run(w, { mailer, size: 100, config: cfg(BATCH) });
    heal(w);
    Object.assign(sendRows(w)[0], { state: 'complained', complained_at: NOW.toISOString() });
    const r = await run(w, { mailer, size: 100, resume: true, config: cfg(BATCH) });
    assert.equal(r.stopped, 'complaint');
    assert.equal(mailer.sent.length, 5);
    assert.equal(campaignRow(w).halted_reason, 'complaint');
});

test('--resume on wave 2 still needs wave 1 to be clean, settled and confirmed by events', async () => {
    const w = world(900);
    await run(w, { mailer: fakeMailer(), wave: 1, size: 100, config: cfg(BATCH) });
    deliver(w, 1);
    const m2 = fakeMailer({ onSend: async (_m, n) => { if (n === 10) blip(w, 99); } });
    await run(w, { mailer: m2, wave: 2, size: 500, now: later(48), config: cfg(BATCH) });
    heal(w);
    for (const row of w.db.store.update_nudge_ledger.filter((x) => x.wave === 1)) delete row.delivered_at;
    const r = await run(w, { mailer: m2, wave: 2, size: 500, resume: true, now: later(48), config: cfg(BATCH) });
    assert.equal(r.skipped, 'webhook_silent');
    assert.equal(m2.sent.length, 10);
});

// ---------- kill, halt and complaint still stop within one mail ----------

test('a kill that lands while the state read is being retried stops the run before the next mail', async () => {
    const w = world(300);
    const mailer = blipAfter(w, 2, 2);
    let first = true;
    const r = await run(w, { mailer, size: 100, config: cfg(BATCH), sleep: async (ms) => { if (ms === 1000 && first) { first = false; campaignRow(w).state = 'killed'; } } });
    assert.equal(r.stopped, 'killed');
    assert.equal(mailer.sent.length, 2);
    assert.equal(campaignRow(w).state, 'killed');
});

test('a complaint that lands while the state read is being retried stops the run before the next mail', async () => {
    const w = world(300);
    const h = createHandlers({ db: w.db, keys, config: cfg(), now: () => NOW });
    let seen = false;
    const mailer = blipAfter(w, 2, 2);
    const r = await run(w, {
        mailer, size: 100, config: cfg(BATCH),
        sleep: async (ms) => {
            if (ms === 250 && !seen) { seen = true; const res = fakeRes(); heal(w); await h.webhook(signed({ type: 'email.complained', data: { email_id: 'msg_1' } }), res); assert.equal(res.code, 200); }
        },
    });
    assert.equal(r.stopped, 'complaint');
    assert.equal(mailer.sent.length, 2);
    assert.equal(campaignRow(w).halted_reason, 'complaint');
});

for (const batch of ['20', '100']) {
    test(`after a ridden-out blip a kill written after mail 5 still stops the run at exactly 5 mails (batch ${batch})`, async () => {
        const w = world(300);
        const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) blip(w, 2); if (n === 5) { heal(w); campaignRow(w).state = 'killed'; } } });
        const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: batch }) });
        assert.equal(r.stopped, 'killed');
        assert.equal(mailer.sent.length, 5);
        assert.equal(campaignRow(w).state, 'killed');
    });
}

test('the environment kill switch still stops before the next mail and leaves the campaign resumable', async () => {
    const w = world(300);
    let killed = false;
    const mailerKill = fakeMailer({ onSend: async (_m, n) => { if (n === 3) killed = true; } });
    const r = await run(w, { mailer: mailerKill, size: 100, isKilled: () => killed, config: cfg(BATCH) });
    assert.equal(r.stopped, 'killed');
    assert.equal(mailerKill.sent.length, 3);
    assert.equal(campaignRow(w).state, 'active');
});

test('the state read is for this campaign only: another campaign that is killed or halted does not stop it', async () => {
    const w = world(300);
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_0', state: 'killed', halted_reason: 'operator', text_fingerprint: 'x', wave_progress: {} });
    w.db.store.update_nudge_campaigns.unshift({ campaign_id: 'update_nudge_older', state: 'halted', halted_reason: 'complaint', text_fingerprint: 'x', wave_progress: {} });
    const mailer = fakeMailer();
    const r = await run(w, { mailer, size: 30, config: cfg(BATCH) });
    assert.equal(r.stopped, null);
    assert.equal(mailer.sent.length, 30);
    const mine = w.db.store.update_nudge_campaigns.find((c) => c.campaign_id === 'update_nudge_1');
    assert.equal(mine.wave_progress[1].complete, true);
    // and the other way round: this campaign is killed while the others stay active
    const w2 = world(300);
    w2.db.store.update_nudge_campaigns.unshift({ campaign_id: 'update_nudge_older', state: 'active', halted_reason: null, text_fingerprint: 'x', wave_progress: {} });
    const m2 = fakeMailer({ onSend: async (_m, n) => { if (n === 2) w2.db.store.update_nudge_campaigns.find((c) => c.campaign_id === 'update_nudge_1').state = 'killed'; } });
    const r2 = await run(w2, { mailer: m2, size: 30, config: cfg(BATCH) });
    assert.equal(r2.stopped, 'killed');
    assert.equal(m2.sent.length, 2);
});

// ---------- the one case that stays a persistent halt ----------

test('a row that is gone, or has no usable state, still halts the campaign (the database answered: this is not a blip)', async () => {
    for (const how of ['gone', 'no_state']) {
        const w = world(300);
        const file = tmpFile();
        const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) { if (how === 'gone') w.db.store.update_nudge_campaigns.length = 0; else delete campaignRow(w).state; } } });
        const r = await run(w, { mailer, size: 100, config: cfg({ ...BATCH, UPDATE_NUDGE_FALLBACK_FILE: file }) });
        assert.equal(r.stopped, 'ledger_unavailable', how);
        assert.equal(mailer.sent.length, 2, how);
        assert.ok(fs.readFileSync(file, 'utf8').includes('halt_unrecorded'), `${how}: the fallback entry keeps later runs from sending`);
        const again = await run(w, { mailer, size: 100, resume: true, config: cfg({ ...BATCH, UPDATE_NUDGE_FALLBACK_FILE: file }) });
        assert.equal(again.skipped, 'unreconciled', how);
        assert.equal(mailer.sent.length, 2, how);
    }
});

test('a state that is a string but not "active" stops the run as halted, never sends', async () => {
    const w = world(300);
    const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) campaignRow(w).state = 'ACTIVE'; } });
    const r = await run(w, { mailer, size: 100, config: cfg(BATCH) });
    assert.equal(r.stopped, 'halted');
    assert.equal(mailer.sent.length, 2);
});

// ---------- command line ----------

test('send --resume reaches runWave; without it the same command is wave_already_ran; the usage line lists it', async () => {
    assert.ok(USAGE.includes('[--resume]'));
    const w = world(300);
    const mailer = blipAfter(w, 2, 99);
    await run(w, { mailer, size: 100, config: cfg(BATCH) });
    heal(w);
    const env = { ...ENV, UPDATE_NUDGE_FALLBACK_FILE: tmpFile(), UPDATE_NUDGE_BATCH_SIZE: '100' };
    const out = [];
    const deps = { getDb: async () => w.db, getAuth: async () => w.auth, createMailer: () => mailer, report: () => {}, log: () => {} };
    const argv = ['send', '--wave', '1', '--size', '4', '--confirm', templateFingerprint()];
    await runCli(argv, { env, deps, print: (o) => out.push(o), error: () => {} });
    assert.equal(out[0].skipped, 'wave_already_ran');
    assert.equal(mailer.sent.length, 2);
    await runCli([...argv, '--resume'], { env, deps, print: (o) => out.push(o), error: () => {} });
    assert.equal(out[1].resumed, true);
    assert.equal(out[1].sent, 2);
    assert.equal(mailer.sent.length, 4);
    assertNoDuplicates(w, mailer);
});
