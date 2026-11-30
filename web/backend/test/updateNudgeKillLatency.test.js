// A kill or halt written to the database (the kill command, a complaint webhook) must stop a running send before the
// NEXT mail, not at the next batch boundary. The state is read before every mail; a read that fails or returns nothing
// usable stops the run (fail closed). Mails already handed to the provider cannot be recalled.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createHandlers } from '../services/updateNudge/handlers.js';
import { NOW, WH_SECRET, keys, cfg, world, fakeMailer, run } from './helpers/nudgeKit.js';

const campaignRow = (w) => w.db.store.update_nudge_campaigns[0];
const sendRows = (w) => w.db.store.update_nudge_ledger.filter((r) => r.arm === 'send');

function signed(payload) {
    const id = `evt_${Math.random().toString(36).slice(2)}`;
    const at = Math.floor(NOW.getTime() / 1000);
    const raw = Buffer.from(JSON.stringify(payload));
    const key = Buffer.from(WH_SECRET.replace(/^whsec_/, ''), 'base64');
    const sig = crypto.createHmac('sha256', key).update(`${id}.${at}.${raw.toString()}`).digest('base64');
    return { body: raw, headers: { 'svix-id': id, 'svix-timestamp': String(at), 'svix-signature': `v1,${sig}` } };
}
const fakeRes = () => { const r = { code: 200 }; r.status = (c) => { r.code = c; return r; }; r.send = () => r; r.type = () => r; return r; };

for (const batch of ['20', '100']) {
    test(`a kill written to the database after mail 2 stops the run at exactly 2 mails (batch ${batch})`, async () => {
        const w = world(300);
        const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) campaignRow(w).state = 'killed'; } });
        const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: batch }) });
        assert.equal(r.stopped, 'killed');
        assert.equal(r.sent, 2);
        assert.equal(mailer.sent.length, 2, 'the check sits before each mail: the mail in flight when the kill landed is the last');
        assert.equal(sendRows(w).length, 2, 'no ledger row is written for a mail that is not sent');
        assert.equal(campaignRow(w).state, 'killed', 'killed stays killed');
        assert.equal(campaignRow(w).wave_progress?.[1], undefined, 'a stopped wave is not marked complete');
    });
}

test('a database halt with any reason stops the run before the next mail and keeps its reason', async () => {
    for (const reason of ['complaint', 'bounce_rate', 'send_errors', null]) {
        const w = world(300);
        const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) Object.assign(campaignRow(w), { state: 'halted', halted_reason: reason }); } });
        const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '100' }) });
        assert.equal(r.stopped, reason || 'halted', String(reason));
        assert.equal(mailer.sent.length, 2, String(reason));
        assert.equal(campaignRow(w).state, 'halted');
        assert.equal(campaignRow(w).halted_reason, reason, 'the stop does not rewrite the halt');
        assert.equal(campaignRow(w).wave_progress?.[1], undefined);
    }
});

for (const batch of ['20', '100']) {
    test(`a complaint webhook that lands mid-batch halts the run at exactly 2 mails (batch ${batch})`, async () => {
        const w = world(300);
        const h = createHandlers({ db: w.db, keys, config: cfg(), now: () => NOW });
        const mailer = fakeMailer({
            onSend: async (_m, n) => {
                // the complaint is for mail 1, which is already recorded: the webhook halts the campaign in the database
                if (n === 2) { const res = fakeRes(); await h.webhook(signed({ type: 'email.complained', data: { email_id: 'msg_1' } }), res); assert.equal(res.code, 200); }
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

test('the per-batch complaint check still works when the complaint is only in the ledger', async () => {
    const w = world(300);
    const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) Object.assign(w.db.store.update_nudge_ledger.find((x) => x.provider_message_id === 'msg_1'), { state: 'complained', complained_at: NOW.toISOString() }); } });
    const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '5' }) });
    assert.equal(r.stopped, 'complaint');
    assert.equal(mailer.sent.length, 5, 'a ledger-only complaint is still seen at the batch boundary');
    assert.equal(campaignRow(w).halted_reason, 'complaint');
});

test('a per-mail state read that keeps failing stops the run: no further mail, the campaign row is left untouched', async () => {
    const w = world(300);
    // the first reads (start, batch check, check before mail 1) work; the read before mail 3 fails
    let reads = 0;
    const mailer = fakeMailer({
        onSend: async (_m, n) => {
            if (n === 2) w.db.failOn['select update_nudge_campaigns'] = () => { reads++; return { code: 'XX000', message: 'down' }; };
        },
    });
    const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '100' }) });
    assert.ok(reads >= 1);
    assert.equal(r.stopped, 'state_unreadable');
    assert.equal(mailer.sent.length, 2, 'nothing is sent after the read failed');
    assert.equal(sendRows(w).length, 2);
    assert.equal(r.skipped, undefined);
    assert.equal(campaignRow(w).state, 'active', 'not halted: the database could not say anything, so nothing is written');
    assert.equal(campaignRow(w).wave_progress?.[1], undefined);
});

test('a per-mail state read that throws stops the run unchanged; one that returns no row or an unusable row halts the campaign', async () => {
    const modes = {
        throws: () => { throw new Error('socket closed'); },
        'no row': null,
        'row without a state': [{ campaign_id: 'update_nudge_1' }],
        'state not a string': [{ state: 7 }],
    };
    for (const [name, mode] of Object.entries(modes)) {
        const w = world(300);
        const mailer = fakeMailer({
            onSend: async (_m, n) => {
                if (n !== 2) return;
                const from = w.db.from.bind(w.db);
                w.db.from = (table) => {
                    const q = from(table);
                    if (table !== 'update_nudge_campaigns') return q;
                    const sel = q.select.bind(q);
                    q.select = (cols, opts) => {
                        const api = sel(cols, opts);
                        if (cols !== 'state,halted_reason') return api; // only the per-mail read is tampered with
                        if (typeof mode === 'function') { api.then = () => { throw new Error('socket closed'); }; return api; }
                        api.then = (resolve) => Promise.resolve({ data: mode === null ? [] : mode, error: null }).then(resolve);
                        return api;
                    };
                    return q;
                };
            },
        });
        const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '100' }) });
        if (name === 'throws') {
            assert.equal(r.stopped, 'state_unreadable', name);
            assert.equal(campaignRow(w).state, 'active', name);
        } else {
            assert.equal(r.stopped, 'ledger_unavailable', name); // the database answered but the row is missing or unusable: not a blip
        }
        assert.equal(mailer.sent.length, 2, name);
    }
});

test('a state other than active (unknown value) stops the run too', async () => {
    const w = world(300);
    const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 2) campaignRow(w).state = 'paused'; } });
    const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '100' }) });
    assert.equal(r.stopped, 'halted');
    assert.equal(mailer.sent.length, 2);
});

test('a normal wave still sends every mail and is marked complete', async () => {
    for (const batch of ['7', '20', '100']) {
        const w = world(300);
        const mailer = fakeMailer();
        const r = await run(w, { mailer, size: 60, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: batch }) });
        assert.equal(r.stopped, null, batch);
        assert.equal(mailer.sent.length, r.sent, batch);
        assert.ok(r.sent >= 50, `sent ${r.sent}`);
        assert.equal(sendRows(w).filter((x) => x.state === 'sent').length, r.sent);
        assert.equal(campaignRow(w).state, 'active');
        assert.equal(campaignRow(w).wave_progress[1].complete, true);
    }
});
