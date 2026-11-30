// A kill or halt written to the database (the kill command, the complaint webhook) stops a running send before the next
// mail, whatever the batch size. A campaign state that cannot be read stops the run (fail closed) instead of sending.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createHandlers } from '../services/updateNudge/handlers.js';
import { NOW, WH_SECRET, keys, cfg, tmpFile, world, fakeMailer, run } from './helpers/nudgeKit.js';

const campaignRow = (w) => w.db.store.update_nudge_campaigns[0];
const ERR = { code: 'XX000', message: 'boom' };

function signed(payload) {
    const raw = Buffer.from(JSON.stringify(payload));
    const id = `evt_${Math.random().toString(36).slice(2)}`;
    const at = Math.floor(NOW.getTime() / 1000);
    const key = Buffer.from(WH_SECRET.replace(/^whsec_/, ''), 'base64');
    const sig = crypto.createHmac('sha256', key).update(`${id}.${at}.${raw.toString()}`).digest('base64');
    return { body: raw, headers: { 'svix-id': id, 'svix-timestamp': String(at), 'svix-signature': `v1,${sig}` } };
}
const fakeRes = () => { const r = { code: 200 }; r.status = (c) => { r.code = c; return r; }; r.send = () => r; r.type = () => r; return r; };

for (const batch of ['20', '100']) {
    test(`a kill written to the database after mail 2 stops the run before mail 3 (batch ${batch})`, async () => {
        const w = world(300);
        const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) campaignRow(w).state = 'killed'; } });
        const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: batch }) });
        assert.equal(r.stopped, 'killed');
        assert.equal(mailer.sent.length, 2, 'the check sits before every mail: 2 sent, not a whole batch');
        assert.equal(campaignRow(w).state, 'killed');
        assert.equal(campaignRow(w).wave_progress?.[1], undefined, 'a stopped wave is not marked complete');
        assert.equal(w.db.store.update_nudge_ledger.filter((x) => x.arm === 'send').length, 2, 'no ledger row for a mail that was not sent');
    });

    test(`a complaint webhook halt after mail 2 stops the run before mail 3 (batch ${batch})`, async () => {
        const w = world(300);
        const h = createHandlers({ db: w.db, keys, config: cfg(), now: () => NOW });
        const mailer = fakeMailer({
            onSend: async (_m, n) => {
                if (n !== 2) return;
                const res = fakeRes();
                await h.webhook(signed({ type: 'email.complained', data: { email_id: 'msg_1' } }), res);
                assert.equal(res.code, 200);
            },
        });
        const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: batch }) });
        assert.equal(r.stopped, 'complaint');
        assert.equal(mailer.sent.length, 2);
        assert.equal(campaignRow(w).state, 'halted');
        assert.equal(campaignRow(w).halted_reason, 'complaint');
        assert.equal(campaignRow(w).wave_progress?.[1], undefined);
    });
}

test('a halt for any other reason written to the database also stops the run before the next mail, with its reason', async () => {
    const w = world(300);
    const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) Object.assign(campaignRow(w), { state: 'halted', halted_reason: 'bounce_rate' }); } });
    const r = await run(w, { mailer, size: 100 });
    assert.equal(r.stopped, 'bounce_rate');
    assert.equal(mailer.sent.length, 2);
});

test('a state read that fails before a mail stops the run: no further mail; an unreadable state leaves the campaign alone, a missing or unusable row halts it', async () => {
    for (const how of ['error', 'thrown', 'no_state', 'no_row']) {
        const w = world(300);
        const file = tmpFile();
        const mailer = fakeMailer({
            onSend: async (_m, n) => {
                if (n !== 2) return;
                if (how === 'error') w.db.failOn['select update_nudge_campaigns'] = ERR;
                if (how === 'thrown') w.db.failOn['select update_nudge_campaigns'] = () => { throw new Error('connection reset'); };
                if (how === 'no_state') delete campaignRow(w).state;
                if (how === 'no_row') w.db.store.update_nudge_campaigns.length = 0;
            },
        });
        const sleeps = [];
        const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_FALLBACK_FILE: file }), sleep: async (ms) => { sleeps.push(ms); } });
        assert.equal(mailer.sent.length, 2, how);
        assert.ok([250, 1000, 3500].every((ms) => sleeps.includes(ms)), `${how}: 4 tries with growing pauses`);
        if (how === 'error' || how === 'thrown') {
            assert.equal(r.stopped, 'state_unreadable', how);
            assert.equal(campaignRow(w).state, 'active', how);
            assert.equal(campaignRow(w).halted_reason ?? null, null, how);
            assert.ok(!fs.existsSync(file) || !fs.readFileSync(file, 'utf8').includes('halt_unrecorded'), `${how}: nothing is written to the fallback file`);
        } else {
            assert.equal(r.stopped, 'ledger_unavailable', how);
            // the halt cannot be recorded on a row that is missing or has no state: the fallback file keeps later runs from sending
            assert.ok(fs.readFileSync(file, 'utf8').includes('halt_unrecorded'), how);
        }
    }
});

test('a state read that fails once is retried and the run goes on', async () => {
    const w = world(300);
    let armed = false;
    const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) { armed = true; w.db.failOn['select update_nudge_campaigns'] = () => { if (!armed) return null; armed = false; return ERR; }; } } });
    const r = await run(w, { mailer, size: 10 });
    assert.equal(r.stopped, null);
    assert.equal(mailer.sent.length, 10);
});

test('a state read that fails when the batch starts sends nothing and leaves the campaign unchanged (the batch-boundary read fails closed too)', async () => {
    const w = world(300, () => ({}), { db: { failOn: { 'select update_nudge_campaigns': (n) => (n >= 3 ? ERR : null) } } });
    const mailer = fakeMailer();
    const r = await run(w, { mailer, size: 100 });
    assert.equal(r.stopped, 'state_unreadable');
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'active');
    assert.equal(mailer.sent.length, 0);
    assert.equal(w.db.store.update_nudge_ledger.filter((x) => x.arm === 'send').length, 0);
});

test('no regression: a normal wave sends every mail, in several batches, and is marked complete', async () => {
    for (const batch of ['7', '20', '100']) {
        const w = world(300);
        const mailer = fakeMailer();
        const r = await run(w, { mailer, size: 30, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: batch }) });
        assert.equal(r.stopped, null, batch);
        assert.equal(r.sent, 30, batch);
        assert.equal(mailer.sent.length, 30, batch);
        assert.equal(campaignRow(w).state, 'active');
        assert.equal(campaignRow(w).wave_progress[1].complete, true);
    }
});
