// The auto-halt depends on the provider's webhook, so a send needs a working, verified webhook, and an event that arrives
// before its mail is recorded must be kept and matched later, never dropped.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { sendProblems } from '../services/updateNudge/config.js';
import { createHandlers } from '../services/updateNudge/handlers.js';
import { emailHash } from '../services/updateNudge/tokens.js';
import { verifySvix, signSvix } from '../services/updateNudge/resend.js';
import { NOW, WH_SECRET, keys, cfg, world, fakeMailer, run } from './helpers/nudgeKit.js';

function signed(payload, { id = `evt_${Math.random().toString(36).slice(2)}`, at = Math.floor(NOW.getTime() / 1000) } = {}) {
    const raw = Buffer.from(JSON.stringify(payload));
    const key = Buffer.from(WH_SECRET.replace(/^whsec_/, ''), 'base64');
    const sig = crypto.createHmac('sha256', key).update(`${id}.${at}.${raw.toString()}`).digest('base64');
    return { body: raw, headers: { 'svix-id': id, 'svix-timestamp': String(at), 'svix-signature': `v1,${sig}` } };
}
const fakeRes = () => { const r = { code: 200 }; r.status = (c) => { r.code = c; return r; }; r.send = () => r; r.type = () => r; return r; };
const handlersFor = (w, extra = {}) => createHandlers({ db: w.db, keys, config: cfg(), now: () => NOW, ...extra });
const post = async (h, payload, opts) => { const res = fakeRes(); await h.webhook(signed(payload, opts), res); return res; };

test('a send needs the webhook signing secret and the provider key', () => {
    assert.deepEqual(sendProblems(cfg()), []);
    assert.ok(sendProblems(cfg({ UPDATE_NUDGE_WEBHOOK_SECRET: '' })).some((p) => /WEBHOOK_SECRET/.test(p)));
    assert.ok(sendProblems(cfg({ UPDATE_NUDGE_RESEND_API_KEY: '' })).some((p) => /RESEND_API_KEY/.test(p)));
    assert.ok(sendProblems(cfg({ UPDATE_NUDGE_WEBHOOK_SECRET: 'whsec_' })).some((p) => /WEBHOOK_SECRET/.test(p)), 'a secret that decodes to nothing is no secret');
    const text = JSON.stringify(sendProblems(cfg({ UPDATE_NUDGE_WEBHOOK_SECRET: '' })));
    assert.ok(!text.includes('re_test_key_value'));
});

test('no mail goes out until a verified webhook event is on record (this campaign or a self-test)', async () => {
    const none = world(300, () => ({}), { noSelftest: true });
    const mailer = fakeMailer();
    const refused = await run(none, { mailer });
    assert.equal(refused.skipped, 'webhook_unverified');
    assert.equal(mailer.sent.length, 0);
    assert.equal(none.db.store.update_nudge_ledger.length, 0);

    const other = world(300, () => ({}), { noSelftest: true });
    other.db.store.update_nudge_webhook_events.push({ event_id: 'e1', event_type: 'email.delivered', campaign_id: 'some_other_campaign', selftest: false, matched: true });
    assert.equal((await run(other, { mailer })).skipped, 'webhook_unverified', 'another campaign proves nothing about this one');

    const mine = world(300, () => ({}), { noSelftest: true });
    mine.db.store.update_nudge_webhook_events.push({ event_id: 'e2', event_type: 'email.delivered', campaign_id: 'update_nudge_1', selftest: false, matched: true });
    assert.equal((await run(mine, { mailer, size: 10 })).sent, 10);

    const selftest = world(300);
    assert.equal((await run(selftest, { mailer, size: 10 })).sent, 10);
});

test('a webhook that cannot read the event record fails closed', async () => {
    const w = world(300, () => ({}), { db: { failOn: { 'select update_nudge_webhook_events': { code: 'XX000', message: 'down' } } } });
    const mailer = fakeMailer();
    const r = await run(w, { mailer });
    assert.equal(r.skipped, 'webhook_unverified');
    assert.equal(mailer.sent.length, 0);
});

test('an event for an unknown message id is stored, not dropped, and answers 200', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    const h = handlersFor(w);
    const res = await post(h, { type: 'email.complained', data: { email_id: 'not_yet_recorded' } }, { id: 'evt_1' });
    assert.equal(res.code, 200);
    const stored = w.db.store.update_nudge_webhook_events;
    assert.equal(stored.length, 1);
    assert.equal(stored[0].email_id, 'not_yet_recorded');
    assert.equal(stored[0].event_type, 'email.complained');
    assert.equal(stored[0].matched, false);
    assert.ok(!JSON.stringify(stored).includes('@'));
});

test('an event that cannot be stored answers 500 so the provider retries it', async () => {
    const w = world(3, () => ({}), { noSelftest: true, db: { failOn: { 'insert update_nudge_webhook_events': { code: 'XX000', message: 'down' } } } });
    const res = await post(handlersFor(w), { type: 'email.complained', data: { email_id: 'not_yet_recorded' } });
    assert.equal(res.code, 500);
});

test('a retried delivery of the same event is harmless', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    const h = handlersFor(w);
    assert.equal((await post(h, { type: 'email.complained', data: { email_id: 'x1' } }, { id: 'evt_same' })).code, 200);
    assert.equal((await post(h, { type: 'email.complained', data: { email_id: 'x1' } }, { id: 'evt_same' })).code, 200);
    assert.equal(w.db.store.update_nudge_webhook_events.length, 1);
});

test('a matched event is recorded against its campaign', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    const hash = emailHash('person@mail.test', keys);
    w.db.store.update_nudge_ledger.push({ campaign_id: 'update_nudge_1', email_hash: hash, arm: 'send', wave: 1, state: 'sent', provider_message_id: 'msg_9', sent_at: NOW.toISOString() });
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    const res = await post(handlersFor(w), { type: 'email.delivered', data: { email_id: 'msg_9' } }, { id: 'evt_d' });
    assert.equal(res.code, 200);
    assert.ok(w.db.store.update_nudge_ledger[0].delivered_at);
    assert.deepEqual(w.db.store.update_nudge_webhook_events.map((e) => [e.campaign_id, e.matched, e.selftest]), [['update_nudge_1', true, false]]);
});

test('a complaint that arrives before its mail is recorded still halts the run and suppresses the person', async () => {
    const w = world(300);
    const h = handlersFor(w);
    const mailer = fakeMailer({
        onSend: async (_m, n) => {
            // the provider's complaint is delivered to us before this send call has even returned its id
            if (n === 5) assert.equal((await post(h, { type: 'email.complained', data: { email_id: 'msg_5' } })).code, 200);
        },
    });
    const r = await run(w, { mailer, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '10' }) });
    assert.equal(r.stopped, 'complaint');
    assert.ok(mailer.sent.length <= 10, `sent ${mailer.sent.length}`);
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'halted');
    assert.equal(w.db.store.update_nudge_campaigns[0].halted_reason, 'complaint');
    const complained = w.db.store.update_nudge_ledger.filter((x) => x.state === 'complained');
    assert.equal(complained.length, 1);
    assert.deepEqual(w.db.store.update_nudge_suppressions.map((s) => [s.email_hash, s.reason]), [[complained[0].email_hash, 'complaint']]);
    assert.ok(w.db.store.update_nudge_webhook_events.some((e) => e.email_id === 'msg_5' && e.matched === true));
});

test('events that are not ours or not recognised do not stop anything', async () => {
    const w = world(300);
    const h = handlersFor(w);
    assert.equal((await post(h, { type: 'email.opened', data: { email_id: 'whatever' } })).code, 200);
    assert.equal((await post(h, { type: 'email.complained', data: {} })).code, 200);
    const r = await run(w, { size: 10 });
    assert.equal(r.sent, 10);
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'active');
});

test('a complaint that arrives during the last batch is applied before the wave is called finished', async () => {
    const w = world(300);
    const h = handlersFor(w);
    const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 4) await post(h, { type: 'email.complained', data: { email_id: 'msg_4' } }); } });
    const r = await run(w, { mailer, size: 10 });
    assert.equal(r.stopped, 'complaint');
    assert.equal(mailer.sent.length, 10, 'it was one batch');
    assert.equal(w.db.store.update_nudge_campaigns[0].halted_reason, 'complaint');
    assert.equal(w.db.store.update_nudge_campaigns[0].wave_progress?.[1], undefined, 'a wave that ended in a halt is not complete');
});

test('verifySvix refuses everything when there is no secret, even a body signed with the text "undefined"', () => {
    const rawBody = Buffer.from('{"type":"email.delivered"}');
    const ts = Math.floor(NOW.getTime() / 1000);
    for (const secret of [undefined, null, '']) {
        const headers = signSvix({ secret, id: 'evt_s', timestamp: ts, rawBody });
        assert.equal(verifySvix({ secret, headers, rawBody, now: NOW }), false, `secret ${String(secret)}`);
    }
    const good = signSvix({ secret: WH_SECRET, id: 'evt_s', timestamp: ts, rawBody });
    assert.equal(verifySvix({ secret: WH_SECRET, headers: good, rawBody, now: NOW }), true);
});

test('a server with no webhook secret answers 401 to a body signed with the text "undefined"', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    const rawBody = Buffer.from(JSON.stringify({ type: 'email.complained', data: { email_id: 'x1' } }));
    const headers = signSvix({ secret: undefined, id: 'evt_u', timestamp: Math.floor(NOW.getTime() / 1000), rawBody });
    const res = fakeRes();
    await handlersFor(w, { config: cfg({ UPDATE_NUDGE_WEBHOOK_SECRET: '' }) }).webhook({ body: rawBody, headers }, res);
    assert.equal(res.code, 401);
    assert.equal(w.db.store.update_nudge_webhook_events.length, 0);
});
