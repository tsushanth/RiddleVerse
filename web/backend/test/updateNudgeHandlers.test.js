// Unsubscribe (link and one-click), tracked click redirect, provider webhook, provider transport. All faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeSupabase } from './helpers/fakeSupabase.js';
import { nudgeConfig } from '../services/updateNudge/config.js';
import { deriveKeys, emailHash, signToken } from '../services/updateNudge/tokens.js';
import { playLink } from '../services/updateNudge/template.js';
import { createHandlers } from '../services/updateNudge/handlers.js';
import { verifySvix, createResendMailer } from '../services/updateNudge/resend.js';

const SECRET = 'h'.repeat(40);
const keys = deriveKeys(SECRET);
const config = nudgeConfig({ UPDATE_NUDGE_ENABLED: 'true', UPDATE_NUDGE_SECRET: SECRET, UPDATE_NUDGE_CAMPAIGN: 'update_nudge_1' });
const NOW = new Date('2026-12-02T16:00:00Z');
const hash = emailHash('person@mail.test', keys);
const PK = { update_nudge_ledger: ['campaign_id', 'email_hash'], update_nudge_campaigns: ['campaign_id'], update_nudge_suppressions: ['email_hash'] };

function setup() {
    const db = fakeSupabase({
        update_nudge_ledger: [{ campaign_id: 'update_nudge_1', email_hash: hash, arm: 'send', variant: 'a', wave: 1, state: 'sent', provider_message_id: 'msg_1', sent_at: NOW.toISOString() }],
        update_nudge_campaigns: [{ campaign_id: 'update_nudge_1', state: 'active', text_fingerprint: 'x' }],
        update_nudge_suppressions: [],
    }, { pk: PK });
    const reports = [];
    return { db, reports, h: createHandlers({ db, keys, config, now: () => NOW, report: (...a) => reports.push(a) }) };
}
function fakeRes() {
    const r = { code: 200, headers: {}, body: undefined, location: null };
    r.status = (c) => { r.code = c; return r; };
    r.set = (k, v) => { r.headers[k] = v; return r; };
    r.type = (t) => { r.headers['content-type'] = t; return r; };
    r.send = (b) => { r.body = b; return r; };
    r.redirect = (c, l) => { r.code = typeof c === 'number' ? c : 302; r.location = typeof c === 'number' ? l : c; return r; };
    return r;
}
const tok = (purpose, extra = {}) => signToken(keys, { purpose, campaign: 'update_nudge_1', variant: 'a', hash, ...extra });

test('GET on the unsubscribe link only shows a confirm page (mail scanners must not unsubscribe anyone)', async () => {
    const { db, h } = setup();
    const res = fakeRes();
    await h.unsubscribePage({ params: { token: tok('u') } }, res);
    assert.equal(res.code, 200);
    assert.match(res.body, /<form method="post"/);
    assert.equal(db.store.update_nudge_suppressions.length, 0);
});

test('POST (the one-click request or the confirm button) suppresses by hash and records it on the ledger', async () => {
    const { db, h } = setup();
    const res = fakeRes();
    await h.unsubscribeAction({ params: { token: tok('u') }, body: { 'List-Unsubscribe': 'One-Click' } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(db.store.update_nudge_suppressions.map((s) => [s.email_hash, s.reason]), [[hash, 'unsubscribe']]);
    assert.ok(db.store.update_nudge_ledger[0].unsubscribed_at);
    // repeating is fine
    const again = fakeRes();
    await h.unsubscribeAction({ params: { token: tok('u') }, body: {} }, again);
    assert.equal(again.code, 200);
    assert.equal(db.store.update_nudge_suppressions.length, 1);
});

test('a forged, wrong-purpose or garbled unsubscribe token changes nothing', async () => {
    const { db, h } = setup();
    for (const token of [tok('c'), 'nonsense', tok('u').slice(0, -2) + 'zz']) {
        const res = fakeRes();
        await h.unsubscribeAction({ params: { token }, body: {} }, res);
        assert.equal(res.code, 400);
    }
    assert.equal(db.store.update_nudge_suppressions.length, 0);
});

test('unsubscribing still works while the kill switch is on', async () => {
    const killedConfig = nudgeConfig({ UPDATE_NUDGE_ENABLED: 'true', UPDATE_NUDGE_KILL: 'true', UPDATE_NUDGE_SECRET: SECRET });
    const db = fakeSupabase({ update_nudge_ledger: [], update_nudge_campaigns: [], update_nudge_suppressions: [] }, { pk: PK });
    const h = createHandlers({ db, keys, config: killedConfig, now: () => NOW });
    const res = fakeRes();
    await h.unsubscribeAction({ params: { token: tok('u') }, body: {} }, res);
    assert.equal(res.code, 200);
    assert.equal(db.store.update_nudge_suppressions.length, 1);
});

test('the tracked link records the first click and redirects to Google Play with the referrer', async () => {
    const { db, h } = setup();
    const res = fakeRes();
    await h.click({ params: { token: tok('c') }, headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14)' } }, res);
    assert.equal(res.code, 302);
    assert.equal(res.location, playLink('update_nudge_1', 'a'));
    assert.equal(db.store.update_nudge_ledger[0].clicked_at, NOW.toISOString());
});

test('a bad click token still lands on the Play page, and records nothing', async () => {
    const { db, h } = setup();
    const res = fakeRes();
    await h.click({ params: { token: 'nonsense' }, headers: {} }, res);
    assert.equal(res.code, 302);
    assert.ok(res.location.startsWith('https://play.google.com/store/apps/details?id=com.kreativekoala.riddleverse'));
    assert.equal(db.store.update_nudge_ledger[0].clicked_at, undefined);
});

// ---------- webhook ----------

const WH_SECRET = `whsec_${Buffer.from('w'.repeat(24)).toString('base64')}`;
function signed(payload, { secret = WH_SECRET, at = Math.floor(NOW.getTime() / 1000), id = 'msg_abc' } = {}) {
    const raw = Buffer.from(JSON.stringify(payload));
    const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
    const sig = crypto.createHmac('sha256', key).update(`${id}.${at}.${raw.toString()}`).digest('base64');
    return { raw, headers: { 'svix-id': id, 'svix-timestamp': String(at), 'svix-signature': `v1,${sig}` } };
}
const whConfig = nudgeConfig({ UPDATE_NUDGE_ENABLED: 'true', UPDATE_NUDGE_SECRET: SECRET, UPDATE_NUDGE_WEBHOOK_SECRET: WH_SECRET, UPDATE_NUDGE_CAMPAIGN: 'update_nudge_1' });

test('svix signatures: valid, forged, stale', () => {
    const s = signed({ type: 'email.delivered' });
    assert.equal(verifySvix({ secret: WH_SECRET, headers: s.headers, rawBody: s.raw, now: NOW }), true);
    assert.equal(verifySvix({ secret: WH_SECRET, headers: { ...s.headers, 'svix-signature': 'v1,AAAA' }, rawBody: s.raw, now: NOW }), false);
    assert.equal(verifySvix({ secret: WH_SECRET, headers: s.headers, rawBody: Buffer.from('{"type":"x"}'), now: NOW }), false);
    assert.equal(verifySvix({ secret: WH_SECRET, headers: s.headers, rawBody: s.raw, now: new Date(NOW.getTime() + 3600e3) }), false);
    assert.equal(verifySvix({ secret: '', headers: s.headers, rawBody: s.raw, now: NOW }), false);
});

async function hook(type, extra = {}) {
    const { db, reports } = setup();
    const h = createHandlers({ db, keys, config: whConfig, now: () => NOW, report: (...a) => reports.push(a) });
    const s = signed({ type, data: { email_id: 'msg_1', ...extra } });
    const res = fakeRes();
    await h.webhook({ body: s.raw, headers: s.headers }, res);
    return { db, res, reports };
}

test('a bounce is recorded and a permanent one suppresses the address hash', async () => {
    const { db, res } = await hook('email.bounced', { bounce: { type: 'Permanent' } });
    assert.equal(res.code, 200);
    assert.equal(db.store.update_nudge_ledger[0].state, 'bounced');
    assert.ok(db.store.update_nudge_ledger[0].bounced_at);
    assert.deepEqual(db.store.update_nudge_suppressions.map((s) => [s.email_hash, s.reason]), [[hash, 'bounce']]);
});

test('a complaint suppresses, halts the campaign and raises an alert', async () => {
    const { db, res, reports } = await hook('email.complained');
    assert.equal(res.code, 200);
    assert.equal(db.store.update_nudge_ledger[0].state, 'complained');
    assert.equal(db.store.update_nudge_campaigns[0].state, 'halted');
    assert.equal(db.store.update_nudge_suppressions[0].reason, 'complaint');
    assert.equal(reports.length, 1);
});

test('a delivery is recorded; an unknown message is accepted quietly; a bad signature is refused', async () => {
    const d = await hook('email.delivered');
    assert.ok(d.db.store.update_nudge_ledger[0].delivered_at);
    const { db } = setup();
    const h = createHandlers({ db, keys, config: whConfig, now: () => NOW });
    const unknown = signed({ type: 'email.bounced', data: { email_id: 'nope' } });
    const r1 = fakeRes();
    await h.webhook({ body: unknown.raw, headers: unknown.headers }, r1);
    assert.equal(r1.code, 200);
    const r2 = fakeRes();
    await h.webhook({ body: unknown.raw, headers: { ...unknown.headers, 'svix-signature': 'v1,AAAA' } }, r2);
    assert.equal(r2.code, 401);
    assert.equal(db.store.update_nudge_suppressions.length, 0);
});

test('without a webhook secret the endpoint refuses everything', async () => {
    const { db } = setup();
    const h = createHandlers({ db, keys, config, now: () => NOW });
    const s = signed({ type: 'email.complained', data: { email_id: 'msg_1' } });
    const res = fakeRes();
    await h.webhook({ body: s.raw, headers: s.headers }, res);
    assert.equal(res.code, 401);
});

// ---------- transport ----------

test('the Resend transport posts one mail with the headers, never logging the address', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({ id: 'r_1' }) }; };
    const mailer = createResendMailer({ apiKey: 'test_key_value', fetchImpl });
    const res = await mailer.send({ to: 'person@mail.test', from: 'A <a@mail.test>', subject: 's', text: 't', html: '<p>h</p>', headers: { 'List-Unsubscribe': '<https://x>' } });
    assert.equal(res.id, 'r_1');
    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    const body = JSON.parse(calls[0].init.body);
    assert.deepEqual(body.to, ['person@mail.test']);
    assert.equal(body.headers['List-Unsubscribe'], '<https://x>');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer test_key_value');
});

test('provider answers: 4xx is a hard failure, 429 and 5xx are soft, and error text carries no address', async () => {
    const reply = (status) => createResendMailer({ apiKey: 'k', fetchImpl: async () => ({ ok: false, status, json: async () => ({ message: 'The to address person@mail.test is invalid' }) }) });
    for (const [status, hard] of [[422, true], [400, true], [429, false], [500, false]]) {
        await assert.rejects(reply(status).send({ to: 'person@mail.test', from: 'f', subject: 's', text: 't', html: 'h', headers: {} }), (err) => {
            assert.equal(err.hard, hard, String(status));
            assert.ok(!err.message.includes('@'));
            return true;
        });
    }
    const network = createResendMailer({ apiKey: 'k', fetchImpl: async () => { throw new Error('socket hang up'); } });
    await assert.rejects(network.send({ to: 'a@b.test', from: 'f', subject: 's', text: 't', html: 'h', headers: {} }), (err) => err.hard === false);
});
