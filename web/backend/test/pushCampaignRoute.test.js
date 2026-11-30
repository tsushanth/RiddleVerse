// The tick endpoint an external scheduler calls: closed without the secret, idempotent, dry run writes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createPushCampaignRouter, TICK_SECRET_HEADER } from '../routes/pushCampaign.routes.js';
import { tokenHash } from '../services/pushCampaign.js';
import { fakeSupabase, fakeMessaging } from './helpers/fakeSupabase.js';

const SECRET = 'unit-test-tick-secret-0123456789';
const NOW = new Date('2026-12-02T15:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400e3).toISOString();

function boot({ env = {}, rows = 30 } = {}) {
    const db = fakeSupabase({
        user_notification_tokens: Array.from({ length: rows }, (_, i) => ({ id: `i${i}`, user_email: `p${i}@mail.test`, fcm_token: `RAW-${i}-${'x'.repeat(30)}`, platform: 'android', is_active: true, last_used: daysAgo(i / 10), install_id: `inst${i}` })),
        user_notification_preferences: [],
        push_campaigns: [{ id: 'c_test', status: 'approved', deep_link: 'daily', texts: { en: { title: 'T', body: 'B' } } }],
        push_campaign_sends: [], push_campaign_outcomes: [],
    }, { uniqueKeys: { push_campaign_sends: ['campaign_id', 'token_hash'], push_campaigns: ['id'], push_campaign_outcomes: ['campaign_id', 'arm'] } });
    const dead = new Set();
    const fm = fakeMessaging({ failToken: (t) => (dead.has(t) ? 'messaging/registration-token-not-registered' : null) });
    fm.setDead = (t) => dead.add(t);
    const app = express();
    app.use(express.json());
    app.use('/api/push-campaign', createPushCampaignRouter({ db, messaging: fm.messaging, env: { PUSH_CAMPAIGN_TICK_SECRET: SECRET, PUSH_CAMPAIGN_ID: 'c_test', ...env }, now: () => NOW, report: () => {}, log: () => {} }));
    const server = http.createServer(app);
    return new Promise((resolve) => server.listen(0, () => resolve({
        db, fm, close: () => server.close(),
        call: async (method, path, body, headers = {}) => {
            const r = await fetch(`http://127.0.0.1:${server.address().port}/api/push-campaign${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
            let json = null; try { json = await r.json(); } catch { /* empty */ }
            return { status: r.status, body: json };
        },
    })));
}

test('closed without the secret: missing, wrong, empty; nothing is read or sent', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true' } });
    for (const h of [{}, { [TICK_SECRET_HEADER]: 'wrong' }, { [TICK_SECRET_HEADER]: '' }, { [TICK_SECRET_HEADER]: SECRET.slice(0, -1) }]) {
        assert.equal((await s.call('POST', '/tick', {}, h)).status, 401);
    }
    assert.equal(s.fm.batches.length, 0);
    assert.equal(s.db.calls.length, 0);
    s.close();
});

test('closed when the secret is not configured at all', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_TICK_SECRET: '', PUSH_CAMPAIGN_ENABLED: 'true' } });
    assert.equal((await s.call('POST', '/tick', {}, { [TICK_SECRET_HEADER]: '' })).status, 401);
    assert.equal((await s.call('POST', '/tick', {}, { [TICK_SECRET_HEADER]: 'undefined' })).status, 401);
    assert.equal(s.fm.batches.length, 0);
    s.close();
});

test('only POST ticks: a GET never sends', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true' } });
    assert.equal((await s.call('GET', '/tick', null, { [TICK_SECRET_HEADER]: SECRET })).status, 404);
    assert.equal(s.fm.batches.length, 0);
    s.close();
});

test('with the secret but the flag off, the tick does nothing', async () => {
    const s = await boot();
    const r = await s.call('POST', '/tick', {}, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.status, 200);
    assert.equal(r.body.skipped, 'disabled');
    assert.equal(s.fm.batches.length, 0);
    assert.deepEqual(s.db.writes(), []);
    s.close();
});

test('the kill switch wins over the enable flag', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true', PUSH_CAMPAIGN_KILL: 'true' } });
    const r = await s.call('POST', '/tick', {}, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.body.skipped, 'killed');
    assert.equal(s.fm.batches.length, 0);
    s.close();
});

test('dry run answers with the exact audience, even while off, and writes nothing', async () => {
    const s = await boot();
    const r = await s.call('POST', '/tick', { dryRun: true }, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.status, 200);
    assert.equal(r.body.audience, 30);
    assert.equal(r.body.willSend, false);
    assert.deepEqual(s.db.writes(), []);
    assert.equal(s.fm.batches.length, 0);
    assert.ok(!JSON.stringify(r.body).includes('RAW-') && !JSON.stringify(r.body).includes('mail.test'));
    s.close();
});

test('an enabled tick sends once; repeating it sends nothing more (idempotent), the response has no token or address', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true', PUSH_CAMPAIGN_WAVE1_SIZE: '20' } });
    const h = { [TICK_SECRET_HEADER]: SECRET };
    const a = await s.call('POST', '/tick', {}, h);
    assert.equal(a.status, 200);
    assert.equal(a.body.wave, 1);
    assert.equal(a.body.sent + a.body.holdout, 20);
    const sentBefore = s.fm.batches.flatMap((b) => b.tokens).length;
    const b = await s.call('POST', '/tick', {}, h);
    assert.ok(b.body.skipped);
    assert.equal(s.fm.batches.flatMap((x) => x.tokens).length, sentBefore);
    assert.ok(!JSON.stringify([a.body, b.body]).includes('RAW-'));
    assert.ok(s.db.store.push_campaign_sends.every((r) => r.token_hash === tokenHash(s.db.store.user_notification_tokens.find((t) => tokenHash(t.fcm_token) === r.token_hash).fcm_token)));
    s.close();
});

test('validate task: FCM validate-only; needs the secret; writes only with PUSH_TOKEN_VALIDATE_ENABLED', async () => {
    const s = await boot();
    s.db.store.user_notification_tokens.push({ id: 'dead', user_email: 'd@mail.test', fcm_token: 'DEAD', platform: 'android', is_active: true, last_used: daysAgo(400) });
    s.fm.setDead('DEAD');
    assert.equal((await s.call('POST', '/tick', { task: 'validate', deactivate: true })).status, 401);
    const r = await s.call('POST', '/tick', { task: 'validate', deactivate: true }, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.body.deactivate, false, 'writes need the flag');
    assert.equal(r.body.dead, 1);
    assert.equal(s.db.store.user_notification_tokens.find((t) => t.id === 'dead').is_active, true);
    assert.equal(s.fm.batches.length, 0, 'nothing is delivered');
    s.close();
    const s2 = await boot({ env: { PUSH_TOKEN_VALIDATE_ENABLED: 'true' } });
    s2.db.store.user_notification_tokens.push({ id: 'dead', user_email: 'd@mail.test', fcm_token: 'DEAD', platform: 'android', is_active: true, last_used: daysAgo(400) });
    s2.fm.setDead('DEAD');
    const w = await s2.call('POST', '/tick', { task: 'validate', deactivate: true }, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(w.body.deactivated, 1);
    assert.equal(s2.fm.batches.length, 0);
    s2.close();
});

test('outcomes endpoint returns the per-arm table for a campaign (secret required)', async () => {
    const s = await boot();
    s.db.store.push_campaign_outcomes.push({ campaign_id: 'c_test', arm: 'campaign', assigned: 9, sent: 8, failed: 1, stale: 0, joinable: 4, opened: 1, session_24h: 2, computed_at: NOW.toISOString() });
    assert.equal((await s.call('GET', '/outcomes?campaign=c_test')).status, 401);
    const r = await s.call('GET', '/outcomes?campaign=c_test', null, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.status, 200);
    assert.equal(r.body.outcomes.length, 1);
    assert.equal(r.body.outcomes[0].opened, 1);
    s.close();
});

// ------------------------------------------------------------------ review 125: should-fix 8 and 2
test('S8 callers without the secret cannot use up the scheduler\'s allowance, but are still throttled themselves', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true' } });
    const statuses = [];
    for (let i = 0; i < 60; i++) statuses.push((await s.call('POST', '/tick', {}, { [TICK_SECRET_HEADER]: 'wrong' })).status);
    assert.equal(statuses[0], 401);
    assert.ok(statuses.includes(429), 'guessing the secret is rate limited');
    assert.ok(statuses.every((x) => x === 401 || x === 429));
    const r = await s.call('POST', '/tick', { dryRun: true }, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.status, 200, 'the scheduler was locked out by other callers');
    s.close();
});

test('S2 outcomes lists devices still pending from an old tick (a crashed tick or a failed result write)', async () => {
    const s = await boot();
    const row = (i, st, ago) => ({ campaign_id: 'c_test', token_hash: String(i).padStart(64, '0'), arm: 'campaign', status: st, wave: 1, created_at: new Date(NOW.getTime() - ago * 3600e3).toISOString() });
    s.db.store.push_campaign_sends.push(row(1, 'pending', 5), row(2, 'pending', 3), row(3, 'pending', 0.1), row(4, 'sent', 5), { ...row(5, 'holdout', 9), arm: 'holdout' }, row(6, 'unconfirmed', 9), row(7, 'unconfirmed', 9));
    const r = await s.call('GET', '/outcomes?campaign=c_test', null, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.status, 200);
    assert.equal(r.body.stalePending, 2, 'pending for more than 2 hours');
    assert.equal(r.body.staleAfterHours, 2);
    assert.equal(r.body.unconfirmed, 2, 'rows a person resolved are counted and reported');
    s.close();
});

// ------------------------------------------------------------------ N1: the way out of rows left pending
const pendingRow = (i, ago, st = 'pending') => ({ campaign_id: 'c_test', token_hash: String(i).padStart(64, '0'), arm: 'campaign', status: st, wave: 1, created_at: new Date(NOW.getTime() - ago * 3600e3).toISOString() });

test('N1 resolve_stale: closed without the secret; without confirm it only counts and writes nothing', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true' } });
    s.db.store.push_campaign_sends.push(pendingRow(1, 5), pendingRow(2, 3), pendingRow(3, 0.1));
    assert.equal((await s.call('POST', '/tick', { task: 'resolve_stale', confirm: true })).status, 401);
    assert.ok(s.db.store.push_campaign_sends.every((r) => r.status === 'pending'));
    const r = await s.call('POST', '/tick', { task: 'resolve_stale' }, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.status, 200);
    assert.equal(r.body.stalePending, 2);
    assert.equal(r.body.recentPending, 1);
    assert.equal(r.body.resolved, 0);
    assert.deepEqual(s.db.writes(), []);
    s.close();
});

test('N1 resolve_stale with confirm: moves exactly the stale pending rows, reports the count, sends nothing, is repeatable', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true' } });
    s.db.store.push_campaign_sends.push(pendingRow(1, 5), pendingRow(2, 3), pendingRow(3, 0.1), pendingRow(4, 9, 'sent'));
    const h = { [TICK_SECRET_HEADER]: SECRET };
    const r = await s.call('POST', '/tick', { task: 'resolve_stale', confirm: true }, h);
    assert.equal(r.body.resolved, 2);
    assert.equal(r.body.unconfirmed, 2);
    assert.deepEqual(s.db.store.push_campaign_sends.map((x) => x.status), ['unconfirmed', 'unconfirmed', 'pending', 'sent']);
    assert.equal(s.fm.batches.length, 0);
    const again = await s.call('POST', '/tick', { task: 'resolve_stale', confirm: true }, h);
    assert.equal(again.body.resolved, 0);
    assert.equal(again.body.unconfirmed, 2);
    s.close();
});

test('N1 resolve_stale needs the campaign switch to write: with it off, confirm only counts', async () => {
    const s = await boot();
    s.db.store.push_campaign_sends.push(pendingRow(1, 5));
    const r = await s.call('POST', '/tick', { task: 'resolve_stale', confirm: true }, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.body.skipped, 'disabled');
    assert.equal(r.body.resolved, 0);
    assert.equal(s.db.store.push_campaign_sends[0].status, 'pending');
    assert.deepEqual(s.db.writes(), []);
    s.close();
});

test('N1 resolve_stale: a window shorter than 2 hours is raised to 2 hours', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true' } });
    s.db.store.push_campaign_sends.push(pendingRow(1, 1.5), pendingRow(2, 2.5));
    const r = await s.call('POST', '/tick', { task: 'resolve_stale', confirm: true, olderThanHours: 0.01 }, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.body.olderThanHours, 2);
    assert.deepEqual(s.db.store.push_campaign_sends.map((x) => x.status), ['pending', 'unconfirmed']);
    s.close();
});

test('B1 through the route: PUSH_CAMPAIGN_KILL=yes sends nothing', async () => {
    const s = await boot({ env: { PUSH_CAMPAIGN_ENABLED: 'true', PUSH_CAMPAIGN_KILL: 'yes' } });
    const r = await s.call('POST', '/tick', {}, { [TICK_SECRET_HEADER]: SECRET });
    assert.equal(r.body.skipped, 'killed');
    assert.equal(s.fm.batches.length, 0);
    s.close();
});
