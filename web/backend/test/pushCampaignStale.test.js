// N1 of the second independent review of PR #125: rows left `pending` (a crash, or a result write that failed) held every later
// tick shut with canary_delivery_low and re-approving did not help. The fail-safe stays (unresolved pending rows still stop the
// next wave); a person can resolve rows that have been pending for hours to `unconfirmed`, which is terminal, never re-selected
// or re-sent, left out of the delivery rate, and always counted. Everything is faked: no database, no FCM, nothing is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as PC from '../services/pushCampaign.js';
import { fakeSupabase, fakeMessaging } from './helpers/fakeSupabase.js';

const { campaignConfig, tokenHash, runTick, waveGate, loadSendRows, selectAudience } = PC;

const NOW = new Date('2026-12-02T15:00:00Z');
const daysAgo = (n, base = NOW) => new Date(base.getTime() - n * 86400e3).toISOString();
const hoursLater = (h, base = NOW) => new Date(base.getTime() + h * 3600e3);
const hoursAgo = (h) => new Date(NOW.getTime() - h * 3600e3).toISOString();

const campaignRow = (over = {}) => ({
    id: 'c_test', status: 'approved', deep_link: 'daily',
    texts: { en: { title: 'Title en', body: 'Body en' } }, ...over,
});
const dense = (n) => Array.from({ length: n }, (_, i) => ({
    id: `id${String(i).padStart(5, '0')}`, user_email: `player${i}@mail.test`, fcm_token: `RAWTOKEN-${i}-${'x'.repeat(40)}`, platform: 'android',
    is_active: true, language: null, install_id: `inst${i}`, last_used: daysAgo(i / 1000),
}));
const UNIQUE = { push_campaign_sends: ['campaign_id', 'token_hash'], push_campaigns: ['id'], push_campaign_outcomes: ['campaign_id', 'arm'] };
function world({ tokenRows = dense(600), sends = [], opts = {} } = {}) {
    return fakeSupabase({
        user_notification_tokens: tokenRows, user_notification_preferences: [],
        push_campaigns: [campaignRow()], push_campaign_sends: sends, push_campaign_outcomes: [],
    }, { uniqueKeys: UNIQUE, ...opts });
}
const on = (over = {}) => campaignConfig({
    PUSH_CAMPAIGN_ENABLED: 'true', PUSH_CAMPAIGN_ID: 'c_test', PUSH_CAMPAIGN_WAVE1_SIZE: '50', PUSH_CAMPAIGN_WAVE2_SIZE: '200', PUSH_CAMPAIGN_DAILY_CAP: '5000', ...over,
});
const quiet = { report: () => {}, log: () => {} };
const status = (db) => db.store.push_campaigns[0].status;
const reapprove = (db) => { db.store.push_campaigns[0].status = 'approved'; };
const count = (db, st) => db.store.push_campaign_sends.filter((r) => r.status === st).length;
const allSent = (messaging) => messaging.batches.flatMap((b) => b.tokens);

/** Wave 1 goes out, but its result write fails (the same state a crash or a Fly restart between claim and result leaves). */
async function lostCanary(opts = {}) {
    const db = world({ opts: { failOn: { 'upsert push_campaign_sends': (n) => (n === 2 ? { code: '57014', message: 'timeout' } : null) }, ...opts } });
    const fm = fakeMessaging();
    const cfg = on();
    const w1 = await runTick({ db, messaging: fm.messaging, config: cfg, now: NOW, ...quiet });
    return { db, fm, cfg, w1 };
}

test('N1 the original block: a failed result write leaves pending rows, every later tick stops canary_delivery_low and re-approving does not help (fail-safe kept)', async () => {
    const { db, fm, cfg, w1 } = await lostCanary();
    assert.equal(w1.resultWriteFailed, true);
    const pending = count(db, 'pending');
    assert.ok(pending >= 40, `pending ${pending}`);
    const sentBefore = allSent(fm).length;
    for (let k = 1; k <= 3; k++) {
        const r = await runTick({ db, messaging: fm.messaging, config: cfg, now: hoursLater(24 * k + 1), ...quiet });
        assert.equal(r.stopped, 'canary_delivery_low', `tick ${k}`);
        assert.equal(status(db), 'stopped');
        reapprove(db);
    }
    assert.equal(allSent(fm).length, sentBefore, 'nothing went out while the canary could not be judged');
    assert.equal(count(db, 'pending'), pending, 'and nothing was resolved by itself');
});

test('N1 after the rows are resolved and the campaign is approved again, it goes on: the lost canary is replaced, nothing is re-sent', async () => {
    const { db, fm, cfg } = await lostCanary();
    assert.equal((await runTick({ db, messaging: fm.messaging, config: cfg, now: hoursLater(25), ...quiet })).stopped, 'canary_delivery_low');
    const lost = db.store.push_campaign_sends.filter((r) => r.status === 'pending').map((r) => r.token_hash);
    const sentBefore = allSent(fm);

    const r = await PC.resolveStalePending({ db, campaignId: 'c_test', now: hoursLater(26), confirm: true, log: () => {} });
    assert.equal(r.resolved, lost.length);
    assert.equal(count(db, 'pending'), 0);
    assert.equal(count(db, 'unconfirmed'), lost.length);

    reapprove(db);
    const w1b = await runTick({ db, messaging: fm.messaging, config: cfg, now: hoursLater(26), ...quiet });
    assert.equal(w1b.wave, 1, 'a fresh canary in wave 1');
    assert.ok(w1b.sent > 20, JSON.stringify(w1b));
    assert.equal(w1b.stopped, null);

    const w2 = await runTick({ db, messaging: fm.messaging, config: cfg, now: hoursLater(52), ...quiet });
    assert.equal(w2.wave, 2, 'the new canary was judged and wave 2 started');
    assert.equal(w2.stopped, null);

    const everything = allSent(fm);
    assert.equal(new Set(everything).size, everything.length, 'no device was sent twice, ever');
    const lostTokens = new Set(sentBefore);
    assert.ok(everything.slice(sentBefore.length).every((t) => !lostTokens.has(t)), 'no device of the lost canary was sent again');
    assert.equal(count(db, 'unconfirmed'), lost.length, 'still counted');
});

test('N1 resolve moves only rows older than the window and only pending ones; the rest are untouched', async () => {
    const row = (i, st, ago, over = {}) => ({ campaign_id: 'c_test', token_hash: String(i).padStart(64, '0'), arm: 'campaign', status: st, wave: 1, freshness: 'd7', error_code: null, created_at: hoursAgo(ago), updated_at: hoursAgo(ago), ...over });
    const sends = [
        row(1, 'pending', 5), row(2, 'pending', 2.5), row(3, 'pending', 1.9), row(4, 'pending', 0.2),
        row(5, 'sent', 9), row(6, 'failed', 9, { error_code: 'messaging/internal-error' }), row(7, 'holdout', 9, { arm: 'holdout' }), row(8, 'unconfirmed', 9),
    ];
    const db = world({ sends });
    const before = JSON.parse(JSON.stringify(db.store.push_campaign_sends));
    const preview = await PC.resolveStalePending({ db, campaignId: 'c_test', now: NOW, confirm: false });
    assert.equal(preview.stalePending, 2);
    assert.equal(preview.recentPending, 2);
    assert.equal(preview.resolved, 0);
    assert.deepEqual(db.writes(), [], 'without confirm nothing is written');

    const r = await PC.resolveStalePending({ db, campaignId: 'c_test', now: NOW, confirm: true, log: () => {} });
    assert.equal(r.resolved, 2);
    assert.equal(r.unconfirmed, 3);
    const after = db.store.push_campaign_sends;
    assert.deepEqual(after.map((x) => x.status), ['unconfirmed', 'unconfirmed', 'pending', 'pending', 'sent', 'failed', 'holdout', 'unconfirmed']);
    for (const i of [2, 3, 4, 5, 6, 7]) assert.deepEqual(after[i], before[i], `row ${i + 1} untouched`);
    assert.equal(after.length, before.length, 'nothing deleted');
    for (const i of [0, 1]) assert.equal(after[i].wave, 1);
    assert.equal(after[0].arm, 'campaign');
});

test('N1 the window can be made longer, never shorter than STALE_PENDING_HOURS', async () => {
    const row = (i, ago) => ({ campaign_id: 'c_test', token_hash: String(i).padStart(64, '0'), arm: 'campaign', status: 'pending', wave: 1, created_at: hoursAgo(ago) });
    const db = world({ sends: [row(1, 1.5), row(2, 2.5), row(3, 30)] });
    assert.equal(PC.STALE_PENDING_HOURS, 2);
    const r = await PC.resolveStalePending({ db, campaignId: 'c_test', now: NOW, hours: 0.001, confirm: true, log: () => {} });
    assert.equal(r.olderThanHours, 2);
    assert.deepEqual(db.store.push_campaign_sends.map((x) => x.status), ['pending', 'unconfirmed', 'unconfirmed']);
    const db2 = world({ sends: [row(1, 1.5), row(2, 2.5), row(3, 30)] });
    await PC.resolveStalePending({ db: db2, campaignId: 'c_test', now: NOW, hours: 24, confirm: true, log: () => {} });
    assert.deepEqual(db2.store.push_campaign_sends.map((x) => x.status), ['pending', 'pending', 'unconfirmed']);
});

test('N1 resolve is idempotent: a second run changes nothing', async () => {
    const { db } = await lostCanary();
    const a = await PC.resolveStalePending({ db, campaignId: 'c_test', now: hoursLater(3), confirm: true, log: () => {} });
    assert.ok(a.resolved > 40);
    const snapshot = JSON.stringify(db.store.push_campaign_sends);
    const b = await PC.resolveStalePending({ db, campaignId: 'c_test', now: hoursLater(30), confirm: true, log: () => {} });
    assert.equal(b.resolved, 0);
    assert.equal(b.unconfirmed, a.resolved);
    assert.equal(JSON.stringify(db.store.push_campaign_sends), snapshot, 'rows, including their update time, are unchanged');
});

test('N1 resolve never overwrites a result that arrived late, and a late result may still replace unconfirmed with the truth', async () => {
    const { db } = await lostCanary();
    const [first, second] = db.store.push_campaign_sends.filter((r) => r.status === 'pending');
    first.status = 'sent'; // a slow tick finally wrote its result
    const r = await PC.resolveStalePending({ db, campaignId: 'c_test', now: hoursLater(3), confirm: true, log: () => {} });
    assert.equal(first.status, 'sent');
    assert.equal(second.status, 'unconfirmed');
    assert.ok(r.resolved >= 1);
});

test('N1 a wave with a mostly-stale canary still stops: unresolved pending rows (waveGate and a real tick)', async () => {
    const cfg = on();
    const mk = (n, over = () => ({})) => Array.from({ length: n }, (_, i) => ({ arm: 'campaign', status: 'sent', wave: 1, freshness: 'd30', error_code: null, token_hash: `h${i}`, ...over(i) }));
    assert.equal(waveGate(mk(50, (i) => (i < 40 ? { status: 'pending' } : {})), cfg, 2).stop.reason, 'canary_delivery_low');
    assert.equal(waveGate(mk(50, (i) => (i < 20 ? { status: 'pending' } : {})), cfg, 2).ok, true, 'a minority still pending is within the half-delivered rule');
    const { db, fm, cfg: c2 } = await lostCanary();
    const r = await runTick({ db, messaging: fm.messaging, config: c2, now: hoursLater(30), ...quiet });
    assert.equal(r.stopped, 'canary_delivery_low');
});

test('N1 a campaign whose claimed devices are mostly unconfirmed still stops, even after resolution (waveGate)', () => {
    const cfg = on();
    const mk = (n, over = () => ({})) => Array.from({ length: n }, (_, i) => ({ arm: 'campaign', status: 'sent', wave: 1, freshness: 'd30', error_code: null, token_hash: `h${i}`, ...over(i) }));
    // 60 percent or more unconfirmed: no evidence left to judge the next wave by
    const heavy = waveGate(mk(50, (i) => (i < 30 ? { status: 'unconfirmed' } : {})), cfg, 2);
    assert.equal(heavy.stop.reason, 'canary_unconfirmed_high');
    assert.match(heavy.stop.detail, /30 of 50/);
    assert.equal(waveGate(mk(50, () => ({ status: 'unconfirmed' })), cfg, 2).stop.reason, 'canary_unconfirmed_high');
    // one lost canary replaced by a fresh one of the same size (about half) may go on
    assert.deepEqual(waveGate(mk(90, (i) => (i < 45 ? { status: 'unconfirmed' } : {})), cfg, 2), { ok: true });
    // 59 percent is under the line
    assert.deepEqual(waveGate(mk(100, (i) => (i < 59 ? { status: 'unconfirmed' } : {})), cfg, 2), { ok: true });
    // unconfirmed rows are left out of the delivery rate: 10 delivered of 12 judged passes, 12 unconfirmed beside them do not count as failures
    assert.deepEqual(waveGate([...mk(10), ...mk(2, () => ({ status: 'pending' })).map((r, i) => ({ ...r, token_hash: `p${i}` })), ...mk(8, () => ({ status: 'unconfirmed' })).map((r, i) => ({ ...r, token_hash: `u${i}` }))], cfg, 2), { ok: true });
    // and a judged part that is itself unhealthy still stops
    assert.equal(waveGate([...mk(30, () => ({ status: 'failed', error_code: 'messaging/internal-error' })), ...mk(5, () => ({ status: 'unconfirmed' })).map((r, i) => ({ ...r, token_hash: `u${i}` }))], cfg, 2).stop.reason, 'send_error_rate');
});

test('N1 a pattern of lost canaries (three lost, one that worked) stops at wave 2: resolving does not hide a systemic write failure', async () => {
    const lost = new Set([2, 4, 6]); // the result write of the first three attempts fails
    const db = world({ opts: { failOn: { 'upsert push_campaign_sends': (n) => (lost.has(n) ? { code: '57014', message: 'timeout' } : null) } } });
    const fm = fakeMessaging();
    const cfg = on();
    let at = 0;
    for (let attempt = 1; attempt <= 4; attempt++) {
        const r = await runTick({ db, messaging: fm.messaging, config: cfg, now: hoursLater(at), ...quiet });
        assert.equal(r.wave, 1, `attempt ${attempt}`);
        assert.equal(r.resultWriteFailed, attempt <= 3);
        at += 3;
        await PC.resolveStalePending({ db, campaignId: 'c_test', now: hoursLater(at), confirm: true, log: () => {} });
        reapprove(db);
    }
    assert.ok(count(db, 'unconfirmed') > 100);
    const sent = allSent(fm).length;
    const w2 = await runTick({ db, messaging: fm.messaging, config: cfg, now: hoursLater(at + 26), ...quiet });
    assert.equal(w2.stopped, 'canary_unconfirmed_high');
    assert.equal(allSent(fm).length, sent, 'nothing more went out');
    assert.equal(allSent(fm).length, new Set(allSent(fm)).size, 'and no device was ever sent twice');
});

test('N1 resolved devices are never selected or sent again', async () => {
    const { db, fm, cfg } = await lostCanary();
    const lostHashes = new Set(db.store.push_campaign_sends.filter((r) => r.status === 'pending').map((r) => r.token_hash));
    await PC.resolveStalePending({ db, campaignId: 'c_test', now: hoursLater(3), confirm: true, log: () => {} });
    const log = await loadSendRows(db, 'c_test');
    const audience = await selectAudience({ db, config: cfg, wave: 1, now: hoursLater(3) });
    assert.ok(audience.candidates.length > 0);
    assert.ok(audience.candidates.every((c) => !lostHashes.has(c.hash)), 'selectAudience skips them');
    assert.ok(audience.counts.alreadyAssigned >= lostHashes.size);
    assert.ok(log.filter((r) => r.status === 'unconfirmed').length === lostHashes.size);
    // run the whole campaign to the end: not one of them is ever sent
    const lostTokens = new Set(db.store.user_notification_tokens.filter((t) => lostHashes.has(tokenHash(t.fcm_token))).map((t) => t.fcm_token));
    reapprove(db);
    const finish = on({ PUSH_CAMPAIGN_WAVE3_MAX_AGE_DAYS: '60' });
    for (let k = 0; k < 8; k++) {
        await runTick({ db, messaging: fm.messaging, config: finish, now: hoursLater(3 + 26 * k), ...quiet });
        reapprove(db);
    }
    const afterResolve = fm.batches.flatMap((b) => b.tokens);
    assert.ok(afterResolve.some((t) => !lostTokens.has(t)), 'the campaign did go on');
    const sentToLost = fm.batches.slice(1).flatMap((b) => b.tokens).filter((t) => lostTokens.has(t));
    assert.deepEqual(sentToLost, [], 'no lost-canary device was sent again');
    assert.equal(count(db, 'unconfirmed'), lostHashes.size);
});

test('N1 the unconfirmed count is part of what the gate reports', async () => {
    const cfg = on();
    const rows = Array.from({ length: 50 }, (_, i) => ({ arm: 'campaign', status: i < 30 ? 'pending' : i < 40 ? 'unconfirmed' : 'sent', wave: 1, freshness: 'd30', error_code: null, token_hash: `h${i}` }));
    const g = waveGate(rows, cfg, 2);
    assert.equal(g.stop.reason, 'canary_delivery_low');
    assert.match(g.stop.detail, /10 of 40 delivered/);
    assert.match(g.stop.detail, /10 unconfirmed/);
});
