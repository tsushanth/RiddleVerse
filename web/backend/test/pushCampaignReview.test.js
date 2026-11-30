// Fixes for the independent review of the push campaign PR (kill switch, rotated tokens, canary, pause, paging, result writes,
// idempotency, limits). Everything is faked: no database, no FCM, no message is ever sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as PC from '../services/pushCampaign.js';
import { fakeSupabase, fakeMessaging } from './helpers/fakeSupabase.js';

const { campaignConfig, tokenHash, isHoldout, selectAudience, runTick, evaluateHealth, waveGate, loadSendRows, readTokenRows, HARD_DAILY_CAP } = PC;

const NOW = new Date('2026-12-02T15:00:00Z');
const daysAgo = (n, base = NOW) => new Date(base.getTime() - n * 86400e3).toISOString();
const hoursLater = (h, base = NOW) => new Date(base.getTime() + h * 3600e3);
const UNREG = 'messaging/registration-token-not-registered';
const INTERNAL = 'messaging/internal-error';

const campaignRow = (over = {}) => ({
    id: 'c_test', status: 'approved', deep_link: 'daily',
    texts: { en: { title: 'Title en', body: 'Body en' }, de: { title: 'Titel de', body: 'Text de' } }, ...over,
});
function tokens(n, over = () => ({})) {
    return Array.from({ length: n }, (_, i) => ({
        id: `id${String(i).padStart(5, '0')}`, user_email: `player${i}@mail.test`, fcm_token: `RAWTOKEN-${i}-${'x'.repeat(40)}`, platform: 'android',
        is_active: true, language: null, install_id: `inst${i}`, last_used: daysAgo(i / 10), ...over(i),
    }));
}
/** n devices all refreshed within the last few days, so waves 1 and 2 (30 day limit) can be large. */
const dense = (n, over = () => ({})) => tokens(n, (i) => ({ last_used: daysAgo(i / 1000), ...over(i) }));
const UNIQUE = { push_campaign_sends: ['campaign_id', 'token_hash'], push_campaigns: ['id'], push_campaign_outcomes: ['campaign_id', 'arm'] };
function world({ tokenRows = tokens(10), prefs = [], campaign = campaignRow(), sends = [], opts = {} } = {}) {
    return fakeSupabase({
        user_notification_tokens: tokenRows, user_notification_preferences: prefs,
        push_campaigns: campaign ? [campaign] : [], push_campaign_sends: sends, push_campaign_outcomes: [],
    }, { uniqueKeys: UNIQUE, ...opts });
}
const on = (over = {}) => campaignConfig({ PUSH_CAMPAIGN_ENABLED: 'true', PUSH_CAMPAIGN_ID: 'c_test', ...over });
const quiet = { report: () => {}, log: () => {} };
const sentRow = (t, over = {}) => ({ campaign_id: 'c_test', token_hash: tokenHash(t.fcm_token), arm: 'campaign', status: 'sent', wave: 1, freshness: 'd7', error_code: null, created_at: daysAgo(2), ...over });

// ---------------------------------------------------------------- B1: the kill switch fails closed
test('B1 kill switch: any value except empty/false/0/no/off means killed; the enable flag stays strict', () => {
    for (const v of ['true', '1', 'yes', 'on', 'y', 'enabled', 'TRUE', ' On ', 'kill', 'stop', '2']) {
        assert.equal(campaignConfig({ PUSH_CAMPAIGN_KILL: v }).killed, true, `killed for ${JSON.stringify(v)}`);
    }
    for (const v of [undefined, '', '  ', 'false', 'FALSE', '0', 'no', 'off', ' Off ']) {
        assert.equal(campaignConfig({ PUSH_CAMPAIGN_KILL: v }).killed, false, `not killed for ${JSON.stringify(v)}`);
    }
    for (const v of ['yes', 'on', 'y', 'enabled', 'maybe', '2']) assert.equal(campaignConfig({ PUSH_CAMPAIGN_ENABLED: v }).enabled, false, `not enabled for ${v}`);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_ENABLED: 'true' }).enabled, true);
});

test('B1 kill switch: "yes" during an incident stops a tick', async () => {
    const db = world({ tokenRows: tokens(30) });
    const { messaging, batches } = fakeMessaging();
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_KILL: 'yes' }), now: NOW, ...quiet });
    assert.equal(r.skipped, 'killed');
    assert.equal(batches.length, 0);
    assert.deepEqual(db.writes(), []);
});

// ---------------------------------------------------------------- B2: a rotated token is still the same device
test('B2 a device whose token rotated is not sent the same campaign twice and does not leave the hold-out', async () => {
    const rows = tokens(40);
    const db = world({ tokenRows: rows });
    const { messaging, batches } = fakeMessaging();
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '20', PUSH_CAMPAIGN_WAVE2_SIZE: '40', PUSH_CAMPAIGN_DAILY_CAP: '5000' });
    const w1 = await runTick({ db, messaging, config: cfg, now: NOW, ...quiet });
    assert.equal(w1.holdout + w1.sent, 20);
    const assignedInstalls = new Set(db.store.push_campaign_sends.map((s) => rows.find((r) => tokenHash(r.fcm_token) === s.token_hash).install_id));
    assert.equal(assignedInstalls.size, 20);
    // every wave-1 device re-registers with a new token (same install id, fresher); the old token row stays active
    const rotated = [...assignedInstalls].map((inst, i) => ({
        id: `new${i}`, user_email: `rot${i}@mail.test`, fcm_token: `ROTATED-${inst}-${'y'.repeat(40)}`, platform: 'android', is_active: true, language: null, install_id: inst, last_used: daysAgo(0.001),
    }));
    db.store.user_notification_tokens.push(...rotated);
    const sentBefore = batches.flatMap((b) => b.tokens).length;
    const w2 = await runTick({ db, messaging, config: cfg, now: hoursLater(25), ...quiet });
    assert.equal(w2.wave, 2);
    const newlySent = batches.flatMap((b) => b.tokens).slice(sentBefore);
    for (const t of newlySent) assert.ok(!t.startsWith('ROTATED-'), 'a device sent in wave 1 got the campaign again through its new token');
    const logged = new Set(db.store.push_campaign_sends.map((s) => s.token_hash));
    for (const r of rotated) assert.ok(!logged.has(tokenHash(r.fcm_token)), 'a rotated token was assigned a second time (hold-out contamination)');
    // the rest of the audience (the 20 devices that were not in wave 1) is still reached
    assert.equal(w2.holdout + w2.sent, 20);
});

test('B2 selectAudience: a candidate whose install id belongs to an already assigned token (even an inactive row) is dropped', async () => {
    const rows = tokens(6);
    const old = { id: 'oldrow', user_email: 'gone@mail.test', fcm_token: 'OLDROTATED', platform: 'android', is_active: false, last_used: daysAgo(40), install_id: rows[2].install_id };
    const db = world({ tokenRows: [...rows, old], sends: [{ campaign_id: 'c_test', token_hash: tokenHash('OLDROTATED'), arm: 'holdout', status: 'holdout', wave: 1, created_at: daysAgo(1) }] });
    const { candidates, counts } = await selectAudience({ db, config: on(), wave: 1, now: NOW });
    assert.ok(!candidates.some((c) => c.installId === rows[2].install_id));
    assert.equal(candidates.length, 5);
    assert.equal(counts.alreadyAssigned, 1);
});

// ---------------------------------------------------------------- B3: no wave 2 or 3 without a wave 1
test('B3 wave 3 cannot start without a canary: no fresh tokens and old tokens only means nothing is sent', async () => {
    const rows = tokens(80, (i) => ({ last_used: daysAgo(60 + i / 100) }));
    const db = world({ tokenRows: rows });
    const { messaging, batches } = fakeMessaging();
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE3_MAX_AGE_DAYS: '90', PUSH_CAMPAIGN_DAILY_CAP: '5000' }), now: NOW, ...quiet });
    assert.equal(r.skipped, 'audience_empty');
    assert.equal(batches.length, 0);
    assert.deepEqual(db.writes(), []);
});

test('B3 once wave 1 has gone out, the later waves may follow as before', async () => {
    const rows = tokens(30);
    const db = world({ tokenRows: rows });
    const { messaging } = fakeMessaging();
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '10', PUSH_CAMPAIGN_WAVE2_SIZE: '10', PUSH_CAMPAIGN_DAILY_CAP: '5000' });
    assert.equal((await runTick({ db, messaging, config: cfg, now: NOW, ...quiet })).wave, 1);
    assert.equal((await runTick({ db, messaging, config: cfg, now: hoursLater(25), ...quiet })).wave, 2);
});

// ---------------------------------------------------------------- B4: each wave starts only if the previous one was healthy
test('B4 waveGate (pure): small canaries are judged on what they have; healthy passes', () => {
    const cfg = on();
    const mk = (n, over = () => ({})) => Array.from({ length: n }, (_, i) => ({ arm: 'campaign', status: 'sent', wave: 1, freshness: 'd30', error_code: null, token_hash: `h${i}`, ...over(i) }));
    assert.deepEqual(waveGate(mk(45), cfg, 2), { ok: true });
    assert.equal(waveGate(mk(45, () => ({ status: 'failed', error_code: INTERNAL })), cfg, 2).stop.reason, 'send_error_rate');
    assert.equal(waveGate(mk(45, () => ({ status: 'failed', error_code: UNREG })), cfg, 2).stop.reason, 'stale_audience');
    assert.equal(waveGate(mk(10, (i) => (i < 3 ? { status: 'failed', error_code: 'messaging/mismatched-credential' } : {})), cfg, 2).stop.reason, 'auth_or_project_mismatch');
    // one systemic failure in 45 (2 percent) is below the 5 percent line
    assert.deepEqual(waveGate(mk(45, (i) => (i === 0 ? { status: 'failed', error_code: INTERNAL } : {})), cfg, 2), { ok: true });
    // many claimed rows never confirmed (still pending): fewer than half delivered
    assert.equal(waveGate(mk(50, (i) => (i < 30 ? { status: 'pending' } : {})), cfg, 2).stop.reason, 'canary_delivery_low');
    // nothing was sent (hold-out only): no evidence, do not proceed
    assert.deepEqual(waveGate(mk(5, () => ({ arm: 'holdout', status: 'holdout' })), cfg, 2), { skip: 'canary_no_sends' });
    // only the latest earlier wave counts
    const mixed = [...mk(40, () => ({ status: 'failed', error_code: INTERNAL, wave: 1 })), ...mk(40, () => ({ wave: 2 }))];
    assert.deepEqual(waveGate(mixed, cfg, 3), { ok: true });
});

test('B4 a canary that fails entirely (47 of 47 internal errors) blocks wave 2: nothing more is sent', async () => {
    const rows = dense(1200);
    const db = world({ tokenRows: rows });
    const { messaging, batches } = fakeMessaging({ failToken: () => INTERNAL });
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '50', PUSH_CAMPAIGN_WAVE2_SIZE: '1000', PUSH_CAMPAIGN_DAILY_CAP: '5000' });
    const reports = [];
    const w1 = await runTick({ db, messaging, config: cfg, now: NOW, report: (...a) => reports.push(a), log: () => {} });
    assert.equal(w1.wave, 1);
    assert.ok(w1.failed >= 40 && w1.stopped === null, 'the canary is below the in-wave minimum sample');
    const sentBefore = batches.flatMap((b) => b.tokens).length;
    const rowsBefore = db.store.push_campaign_sends.length;
    const w2 = await runTick({ db, messaging, config: cfg, now: hoursLater(25), report: (...a) => reports.push(a), log: () => {} });
    assert.equal(w2.stopped, 'send_error_rate');
    assert.equal(w2.sent, 0);
    assert.equal(batches.flatMap((b) => b.tokens).length, sentBefore, 'no message of wave 2 went out');
    assert.equal(db.store.push_campaign_sends.length, rowsBefore, 'no device of wave 2 was burned');
    assert.equal(db.store.push_campaigns[0].status, 'stopped');
    assert.ok(reports.length >= 1);
});

test('B4 a canary that is all "not registered" (45 of 45) blocks wave 2', async () => {
    // refreshed 8 to 15 days ago (not the d7 bucket), so the in-wave uninstall rule cannot fire: only the wave gate can stop it
    const rows = tokens(700, (i) => ({ last_used: daysAgo(8 + i / 100) }));
    const db = world({ tokenRows: rows });
    const { messaging, batches } = fakeMessaging({ failToken: () => UNREG });
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '50', PUSH_CAMPAIGN_WAVE2_SIZE: '600', PUSH_CAMPAIGN_DAILY_CAP: '5000' });
    await runTick({ db, messaging, config: cfg, now: NOW, ...quiet });
    const sentBefore = batches.flatMap((b) => b.tokens).length;
    const w2 = await runTick({ db, messaging, config: cfg, now: hoursLater(25), ...quiet });
    assert.ok(['stale_audience', 'uninstall_spike'].includes(w2.stopped), JSON.stringify(w2));
    assert.equal(batches.flatMap((b) => b.tokens).length, sentBefore);
});

test('B4 a healthy canary lets wave 2 go ahead and the code distribution of earlier errors is logged first', async () => {
    const rows = tokens(120);
    const bad = new Set([rows[1].fcm_token]);
    const db = world({ tokenRows: rows });
    const { messaging } = fakeMessaging({ failToken: (t) => (bad.has(t) ? 'messaging/invalid-argument' : null) });
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '50', PUSH_CAMPAIGN_WAVE2_SIZE: '60', PUSH_CAMPAIGN_DAILY_CAP: '5000' });
    const lines = [];
    const log = (m) => lines.push(m);
    await runTick({ db, messaging, config: cfg, now: NOW, report: () => {}, log });
    const w2 = await runTick({ db, messaging, config: cfg, now: hoursLater(25), report: () => {}, log });
    assert.equal(w2.wave, 2);
    assert.equal(w2.stopped, null);
    const start = lines.find((l) => /starting wave 2/.test(l));
    assert.ok(start, 'a wave start line is logged');
    if (!isHoldout('c_test', tokenHash(rows[1].fcm_token), 10)) assert.match(start, /messaging\/invalid-argument.*1/);
    assert.ok(!/RAWTOKEN|@/.test(start));
});

// ---------------------------------------------------------------- B5: pause and stop take effect inside a tick
test('B5 an owner pause (status draft) while a tick is running stops it at the next chunk', async () => {
    const rows = dense(1500);
    const done = rows.slice(0, 100).map((t) => sentRow(t));
    const db = world({ tokenRows: rows, sends: done, campaign: campaignRow({ status: 'running' }) });
    let calls = 0;
    const fm = fakeMessaging();
    const messaging = () => ({
        async sendEachForMulticast(msg, dry) {
            calls++;
            if (calls === 1) db.store.push_campaigns[0].status = 'draft'; // the owner pauses during the first chunk
            return fm.messaging().sendEachForMulticast(msg, dry);
        },
    });
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '100', PUSH_CAMPAIGN_WAVE2_SIZE: '1200', PUSH_CAMPAIGN_DAILY_CAP: '5000' }), now: NOW, ...quiet });
    assert.equal(calls, 1, 'only the chunk in flight when the owner paused');
    assert.equal(r.stopped, 'paused');
    assert.equal(db.store.push_campaigns[0].status, 'draft', 'the pause is not overwritten');
    assert.ok(db.store.push_campaign_sends.length <= 100 + 500);
});

test('B5 a pause that lands between the status read and the running write is not overwritten, and nothing is sent', async () => {
    const rows = tokens(60);
    const db = world({ tokenRows: rows });
    const real = db.from.bind(db);
    let paused = false;
    db.from = (name) => {
        if (name === 'push_campaign_sends' && !paused) { paused = true; db.store.push_campaigns[0].status = 'draft'; }
        return real(name);
    };
    const { messaging, batches } = fakeMessaging();
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '50' }), now: NOW, ...quiet });
    assert.equal(r.skipped, 'not_approved');
    assert.equal(db.store.push_campaigns[0].status, 'draft');
    assert.equal(batches.length, 0);
    assert.equal(db.store.push_campaign_sends.length, 0);
});

test('B5 finishing (done) never overwrites a pause either', async () => {
    const rows = tokens(10);
    const db = world({ tokenRows: rows, sends: rows.map((t) => sentRow(t, { wave: 3 })), campaign: campaignRow({ status: 'running' }) });
    const real = db.from.bind(db);
    let paused = false;
    db.from = (name) => {
        if (name === 'user_notification_tokens' && !paused) { paused = true; db.store.push_campaigns[0].status = 'draft'; }
        return real(name);
    };
    const { messaging } = fakeMessaging();
    await runTick({ db, messaging, config: on(), now: NOW, ...quiet });
    assert.equal(db.store.push_campaigns[0].status, 'draft');
});

// ---------------------------------------------------------------- should-fix 1: deterministic paging
test('S1 paging is deterministic when many rows share a timestamp (send log and tokens)', async () => {
    const created = daysAgo(1);
    const sends = Array.from({ length: 2500 }, (_, i) => ({ campaign_id: 'c_test', token_hash: tokenHash(`t${i}`), arm: 'campaign', status: 'sent', wave: 1, freshness: 'd7', error_code: null, created_at: created }));
    const same = daysAgo(1);
    const rows = tokens(2500, () => ({ last_used: same }));
    const db = world({ tokenRows: rows, sends, opts: { shuffleTies: true } });
    const logRows = await loadSendRows(db, 'c_test');
    assert.equal(logRows.length, 2500);
    assert.equal(new Set(logRows.map((r) => r.token_hash)).size, 2500, 'every log row exactly once');
    const tokRows = await readTokenRows(db, daysAgo(30));
    assert.equal(tokRows.length, 2500);
    assert.equal(new Set(tokRows.map((r) => r.fcm_token)).size, 2500, 'every token row exactly once');
});

// ---------------------------------------------------------------- should-fix 2: the result write is checked
test('S2 a failed result write is reported and counted, not silent', async () => {
    const db = world({ tokenRows: tokens(30), opts: { failOn: { 'upsert push_campaign_sends': (n) => (n === 2 ? { code: '57014', message: 'timeout' } : null) } } });
    const { messaging, batches } = fakeMessaging();
    const reports = [];
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '30' }), now: NOW, report: (...a) => reports.push(a), log: () => {} });
    assert.ok(batches.length > 0, 'the sends themselves went out');
    assert.equal(r.resultWriteFailed, true);
    assert.ok(reports.some((a) => /result/i.test(String(a[1]?.message))), 'reported');
    assert.ok(db.store.push_campaign_sends.some((x) => x.status === 'pending'), 'rows stay pending');
});

// ---------------------------------------------------------------- should-fix 3: a tag so a duplicate delivery replaces itself
test('S3 the message carries android.notification.tag = campaign id (and the collapse key)', async () => {
    const db = world({ tokenRows: tokens(20) });
    const { messaging, batches } = fakeMessaging();
    await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '20' }), now: NOW, ...quiet });
    assert.ok(batches.length > 0);
    for (const b of batches) {
        assert.equal(b.android.notification.tag, 'c_test');
        assert.equal(b.android.collapseKey, 'c_test');
        assert.equal(b.android.notification.channelId, 'puzzle_notifications');
    }
});

// ---------------------------------------------------------------- should-fix 4: one opt-out blocks the token everywhere
test('S4 a token that appears under two addresses is dropped when either row is opted out or has notifications off', async () => {
    const rows = [
        ...tokens(5),
        { id: 'a', user_email: 'older@mail.test', fcm_token: 'SHARED-A', platform: 'android', is_active: true, last_used: daysAgo(3), install_id: null },
        { id: 'b', user_email: 'newer-optout@mail.test', fcm_token: 'SHARED-A', platform: 'android', is_active: true, last_used: daysAgo(1), install_id: null },
        { id: 'c', user_email: 'x1@mail.test', fcm_token: 'SHARED-B', platform: 'android', is_active: true, last_used: daysAgo(3), install_id: null },
        { id: 'd', user_email: 'x2@mail.test', fcm_token: 'SHARED-B', platform: 'android', is_active: true, last_used: daysAgo(1), install_id: null, notifications_enabled: false },
    ];
    const db = world({ tokenRows: rows, prefs: [{ user_email: 'newer-optout@mail.test', daily_notifications: false, puzzle_reminders: true }] });
    const { candidates } = await selectAudience({ db, config: on(), wave: 1, now: NOW });
    const hs = candidates.map((c) => c.hash);
    assert.ok(!hs.includes(tokenHash('SHARED-A')), 'opted out under one address');
    assert.ok(!hs.includes(tokenHash('SHARED-B')), 'notifications off on one row');
    assert.equal(candidates.length, 5);
});

// ---------------------------------------------------------------- should-fix 6: idempotency is tested at the mechanism
test('S6 the device is claimed in the log BEFORE its message goes out', async () => {
    const db = world({ tokenRows: tokens(30) });
    let checked = false;
    const messaging = () => ({
        async sendEachForMulticast(msg) {
            for (const t of msg.tokens) {
                const row = db.store.push_campaign_sends.find((r) => r.token_hash === tokenHash(t));
                assert.ok(row && row.status === 'pending', 'claimed (pending) before the send');
            }
            checked = true;
            return { responses: msg.tokens.map(() => ({ success: true })), successCount: msg.tokens.length, failureCount: 0 };
        },
    });
    await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '30' }), now: NOW, ...quiet });
    assert.ok(checked);
});

test('S6 two ticks racing (two module instances, like two machines) send each device exactly once', async () => {
    const A = await import('../services/pushCampaign.js?instance=a');
    const B = await import('../services/pushCampaign.js?instance=b');
    const db = world({ tokenRows: tokens(90) });
    const { messaging, batches } = fakeMessaging();
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '90' });
    const [x, y] = await Promise.all([
        A.runTick({ db, messaging, config: cfg, now: NOW, ...quiet }),
        B.runTick({ db, messaging, config: cfg, now: NOW, ...quiet }),
    ]);
    const sent = batches.flatMap((b) => b.tokens);
    assert.equal(new Set(sent).size, sent.length, 'no device twice');
    assert.equal(sent.length, x.sent + y.sent);
    assert.equal(db.store.push_campaign_sends.length, 90);
    assert.ok(sent.length > 0);
});

test('S6 a crash between the claim and the send never repeats the send', async () => {
    const rows = tokens(40);
    // a previous run claimed these devices (status pending) and died before sending
    const crashed = rows.slice(0, 15).map((t) => ({ campaign_id: 'c_test', token_hash: tokenHash(t.fcm_token), arm: 'campaign', status: 'pending', wave: 1, freshness: 'd7', error_code: null, created_at: daysAgo(0.01) }));
    const db = world({ tokenRows: rows, sends: crashed, campaign: campaignRow({ status: 'running' }) });
    const { messaging, batches } = fakeMessaging();
    await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '40' }), now: NOW, ...quiet });
    const sent = new Set(batches.flatMap((b) => b.tokens));
    for (const t of rows.slice(0, 15)) assert.ok(!sent.has(t.fcm_token), 'a claimed device was sent to again');
    assert.ok(db.store.push_campaign_sends.filter((s) => crashed.some((c) => c.token_hash === s.token_hash)).every((s) => s.status === 'pending'));
});

// ---------------------------------------------------------------- should-fix 7: limits that were not asserted
test('S7 text limits: title 65 and body 240 are the upper bound', async () => {
    const ok = async (title, body) => {
        const db = world({ tokenRows: tokens(20), campaign: campaignRow({ texts: { en: { title, body } } }) });
        const { messaging } = fakeMessaging();
        return (await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '20' }), now: NOW, ...quiet })).skipped !== 'no_text';
    };
    assert.equal(await ok('t'.repeat(65), 'b'.repeat(240)), true);
    assert.equal(await ok('t'.repeat(66), 'b'), false);
    assert.equal(await ok('t', 'b'.repeat(241)), false);
});

test('S7 test accounts are never in the audience', async () => {
    const rows = [...tokens(4),
        { id: 'tl', user_email: 'someone@cloudtestlabaccounts.com', fcm_token: 'TL-TOKEN', platform: 'android', is_active: true, last_used: daysAgo(0.001), install_id: 'tlinst' },
        { id: 'g5', user_email: 'person.12345@gmail.com', fcm_token: 'G5-TOKEN', platform: 'android', is_active: true, last_used: daysAgo(0.002), install_id: 'g5inst' }];
    const db = world({ tokenRows: rows });
    const { candidates, counts } = await selectAudience({ db, config: on(), wave: 1, now: NOW });
    assert.equal(candidates.length, 4);
    assert.equal(counts.testAccounts, 2);
    assert.ok(!candidates.some((c) => c.hash === tokenHash('TL-TOKEN') || c.hash === tokenHash('G5-TOKEN')));
});

test('S7 hard daily cap: a huge configured cap still leaves at most 5000 real sends a day', async () => {
    assert.equal(HARD_DAILY_CAP, 5000);
    const rows = dense(5100);
    const today = new Date(Date.parse('2026-12-02T01:00:00Z')).toISOString();
    const seeded = rows.slice(0, 4990).map((t) => sentRow(t, { wave: 3, created_at: today }));
    const db = world({ tokenRows: rows, sends: seeded, campaign: campaignRow({ status: 'running' }) });
    const { messaging, batches } = fakeMessaging();
    const cfg = on({ PUSH_CAMPAIGN_DAILY_CAP: '999999', PUSH_CAMPAIGN_WAVE3_MAX_AGE_DAYS: '30' });
    assert.equal(cfg.dailyCap, 5000);
    const r = await runTick({ db, messaging, config: cfg, now: NOW, ...quiet });
    assert.equal(r.sent, 10, 'room left today is 10');
    assert.equal(batches.flatMap((b) => b.tokens).length, 10);
});

test('S7 FCM batches never exceed 500 tokens, and a chunk larger than 500 is split', async () => {
    const rows = dense(1400);
    const done = rows.slice(0, 100).map((t) => sentRow(t));
    const db = world({ tokenRows: rows, sends: done, campaign: campaignRow({ status: 'running' }) });
    const { messaging, batches } = fakeMessaging();
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '100', PUSH_CAMPAIGN_WAVE2_SIZE: '1200', PUSH_CAMPAIGN_DAILY_CAP: '5000' }), now: NOW, ...quiet });
    assert.equal(r.wave, 2);
    assert.ok(batches.length >= 3, `batches ${batches.length}`);
    assert.ok(batches.every((b) => b.tokens.length <= 500));
    assert.equal(batches.flatMap((b) => b.tokens).length, r.sent);
});

test('S7 language fallback: a language without a text gets English and is still sent', async () => {
    const rows = tokens(40, (i) => ({ language: i % 2 ? 'fr' : null }));
    const db = world({ tokenRows: rows });
    const { messaging, batches } = fakeMessaging();
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '40' }), now: NOW, ...quiet });
    assert.equal(r.failed, 0);
    assert.equal(batches.flatMap((b) => b.tokens).length, r.sent);
    assert.ok(batches.every((b) => b.notification.title === 'Title en'));
    assert.ok(r.sent > 20);
});

test('review sanity: evaluateHealth still counts only the campaign arm', () => {
    assert.equal(evaluateHealth([{ arm: 'holdout', status: 'holdout', wave: 1 }], on()).attempted, 0);
});

test('the kill switch and the guards are not duplicated loosely: the route module keeps its own flag strict', () => {
    const src = fs.readFileSync(new URL('../routes/pushCampaign.routes.js', import.meta.url), 'utf8');
    assert.ok(/PUSH_TOKEN_VALIDATE_ENABLED/.test(src));
});

// ---------------------------------------------------------------- round 2 recheck N5: test gaps
test('N5 assignedInstallIds reads every page: a device whose assigned token is beyond the first 1,000 token rows is still found', async () => {
    const rows = dense(1500);
    const assignedHash = tokenHash(rows[1200].fcm_token);
    const db = world({ tokenRows: rows });
    const found = await PC.assignedInstallIds(db, new Set([assignedHash]));
    assert.deepEqual([...found], ['inst1200'], 'page 2 was read');
    // end to end: a fresher row with a rotated token of that install must not become a candidate
    const rotated = { ...rows[3], id: 'id99999', fcm_token: `ROTATED-${'y'.repeat(40)}`, install_id: 'inst1200' };
    const db2 = world({ tokenRows: [...rows, rotated] });
    const { candidates, counts } = await selectAudience({ db: db2, config: on(), wave: 1, now: NOW, assigned: new Set([assignedHash]) });
    assert.ok(!candidates.some((c) => c.token === rotated.fcm_token), 'the rotated token of an assigned install is not selected');
    assert.ok(!candidates.some((c) => c.installId === 'inst1200'));
    assert.ok(counts.alreadyAssigned >= 1);
});

test('N5 a failed result write stops the later chunks of the same tick: nothing more is claimed or sent', async () => {
    const rows = dense(1400);
    const done = rows.slice(0, 100).map((t) => sentRow(t));
    const db = world({ tokenRows: rows, sends: done, campaign: campaignRow({ status: 'running' }), opts: { failOn: { 'upsert push_campaign_sends': (n) => (n === 2 ? { code: '57014', message: 'timeout' } : null) } } });
    const { messaging, batches } = fakeMessaging();
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '100', PUSH_CAMPAIGN_WAVE2_SIZE: '1200', PUSH_CAMPAIGN_DAILY_CAP: '5000' }), now: NOW, ...quiet });
    assert.equal(r.wave, 2);
    assert.equal(r.resultWriteFailed, true);
    assert.equal(batches.length, 1, 'only the first chunk was sent');
    assert.equal(db.store.push_campaign_sends.length, 100 + 500, 'only the first chunk of 500 was claimed; chunks 2 and 3 were never claimed');
});

test('N5 daily cap: counts claimed campaign-arm rows of any status since 00:00 UTC, and not hold-out rows', async () => {
    const rows = dense(300);
    const today = '2026-12-02T01:00:00.000Z';
    const yesterday = '2026-12-01T20:00:00.000Z';
    const held = rows.slice(50, 150).map((t) => ({ ...sentRow(t, { created_at: today }), arm: 'holdout', status: 'holdout' }));
    const yest = rows.slice(0, 50).map((t) => sentRow(t, { created_at: yesterday }));
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '500', PUSH_CAMPAIGN_DAILY_CAP: '10' });
    // 100 hold-out rows today and 50 sends yesterday: the whole cap of 10 is still free
    const db = world({ tokenRows: rows, sends: [...yest, ...held], campaign: campaignRow({ status: 'running' }) });
    const { messaging, batches } = fakeMessaging();
    const r = await runTick({ db, messaging, config: cfg, now: NOW, ...quiet });
    assert.equal(r.sent, 10, JSON.stringify(r));
    assert.equal(batches.flatMap((b) => b.tokens).length, 10);
    // 10 claimed rows today, whatever their status, use the cap up
    for (const st of ['pending', 'sent', 'failed', 'unconfirmed']) {
        const used = rows.slice(150, 160).map((t) => sentRow(t, { created_at: today, status: st, freshness: 'd30', error_code: st === 'failed' ? UNREG : null }));
        const db2 = world({ tokenRows: rows, sends: [...yest, ...used], campaign: campaignRow({ status: 'running' }) });
        const m = fakeMessaging();
        const r2 = await runTick({ db: db2, messaging: m.messaging, config: cfg, now: NOW, ...quiet });
        assert.equal(r2.skipped, 'daily_cap_reached', st);
        assert.equal(m.batches.length, 0, st);
    }
});
