// Staged push campaign: OFF by default, Supabase only, hold-out never sent, waves, daily cap, automatic stop,
// token-hash-only logging, stale-token cleanup, dry run that writes nothing. Everything is faked: no database, no FCM,
// no message is ever sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    campaignConfig, tokenHash, holdoutBucket, isHoldout, classifyError, freshnessBucket,
    selectAudience, dryRun, runTick, evaluateHealth, refreshOutcomes, validateTokens, HARD_DAILY_CAP,
} from '../services/pushCampaign.js';
import { fakeSupabase, fakeMessaging } from './helpers/fakeSupabase.js';

const NOW = new Date('2026-12-02T15:00:00Z');
const daysAgo = (n, base = NOW) => new Date(base.getTime() - n * 86400e3).toISOString();
const hoursLater = (h, base = NOW) => new Date(base.getTime() + h * 3600e3);
const UNREG = 'messaging/registration-token-not-registered';

const campaignRow = (over = {}) => ({
    id: 'c_test', status: 'approved', deep_link: 'daily',
    texts: { en: { title: 'Title en', body: 'Body en' }, de: { title: 'Titel de', body: 'Text de' } }, ...over,
});

/** n Android tokens, freshest first by index (token i was last used i/10 days ago). */
function tokens(n, over = () => ({})) {
    return Array.from({ length: n }, (_, i) => ({
        id: `id${i}`, user_email: `player${i}@mail.test`, fcm_token: `RAWTOKEN-${i}-${'x'.repeat(40)}`, platform: 'android',
        is_active: true, language: null, install_id: `inst${i}`, last_used: daysAgo(i / 10), ...over(i),
    }));
}

function world({ tokenRows = tokens(10), prefs = [], campaign = campaignRow(), sends = [], rpc } = {}) {
    return fakeSupabase({
        user_notification_tokens: tokenRows, user_notification_preferences: prefs,
        push_campaigns: campaign ? [campaign] : [], push_campaign_sends: sends, push_campaign_outcomes: [],
    }, {
        uniqueKeys: { push_campaign_sends: ['campaign_id', 'token_hash'], push_campaigns: ['id'], push_campaign_outcomes: ['campaign_id', 'arm'] },
        rpc,
    });
}
const on = (over = {}) => campaignConfig({ PUSH_CAMPAIGN_ENABLED: 'true', PUSH_CAMPAIGN_ID: 'c_test', ...over });
const quiet = { report: () => {}, log: () => {} };

test('config: everything is OFF by default; kill switch and bounds', () => {
    const c = campaignConfig({});
    assert.equal(c.enabled, false);
    assert.equal(c.killed, false);
    assert.equal(c.campaignId, null);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_ENABLED: 'TRUE' }).enabled, true);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_ENABLED: 'yes' }).enabled, false);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_KILL: '1' }).killed, true);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_ID: 'Bad Id!' }).campaignId, null);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_ID: 'c_test' }).campaignId, 'c_test');
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_DAILY_CAP: '999999' }).dailyCap, HARD_DAILY_CAP);
    assert.equal(campaignConfig({}).dailyCap, 500);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_HOLDOUT_PCT: '0' }).holdoutPct, 10, 'the hold-out can never be switched off');
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_WAVE1_SIZE: '9999' }).wave1, 500);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_WAVE1_SIZE: '100' }).wave1, 100);
    assert.equal(campaignConfig({}).wave2, 2000);
    assert.ok(campaignConfig({ PUSH_CAMPAIGN_FRESH_DAYS: '500' }).freshDays <= 60);
    assert.equal(campaignConfig({}).wave3MaxAgeDays, 90);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_WAVE3_MAX_AGE_DAYS: '9999' }).wave3MaxAgeDays, 730);
    assert.equal(campaignConfig({ PUSH_CAMPAIGN_WAVE3_MAX_AGE_DAYS: '5' }).wave3MaxAgeDays, 30, 'never below the fresh limit');
});

test('hold-out: deterministic, about 10 percent, different per campaign, independent of order', () => {
    const hashes = Array.from({ length: 10000 }, (_, i) => tokenHash(`t${i}`));
    const held = hashes.filter((h) => isHoldout('c_test', h, 10));
    assert.ok(held.length > 900 && held.length < 1100, `held ${held.length}`);
    assert.deepEqual(hashes.filter((h) => isHoldout('c_test', h, 10)), held);
    assert.equal(holdoutBucket('c_test', hashes[0]), holdoutBucket('c_test', hashes[0]));
    const other = hashes.filter((h) => isHoldout('c_other', h, 10));
    assert.notDeepEqual(other, held);
    assert.equal(tokenHash('abc').length, 64);
    assert.notEqual(tokenHash('abc'), 'abc');
});

test('classifyError and freshnessBucket', () => {
    assert.equal(classifyError(UNREG), 'stale');
    assert.equal(classifyError('messaging/invalid-registration-token'), 'stale');
    assert.equal(classifyError('messaging/mismatched-credential'), 'auth');
    assert.equal(classifyError('messaging/third-party-auth-error'), 'auth');
    assert.equal(classifyError('messaging/internal-error'), 'systemic');
    assert.equal(classifyError('messaging/invalid-argument'), 'systemic');
    assert.equal(classifyError('send_threw'), 'systemic');
    assert.equal(freshnessBucket(daysAgo(3), NOW), 'd7');
    assert.equal(freshnessBucket(daysAgo(20), NOW), 'd30');
    assert.equal(freshnessBucket(daysAgo(60), NOW), 'd90');
    assert.equal(freshnessBucket(daysAgo(200), NOW), 'old');
});

test('audience: Android only, active only, fresh only, freshest first, opt-outs and duplicates removed', async () => {
    const rows = [
        ...tokens(5),
        { id: 'ios', user_email: 'ios@mail.test', fcm_token: 'IOSTOKEN', platform: 'ios', is_active: true, last_used: daysAgo(0), install_id: 'iosinst' },
        { id: 'off', user_email: 'off@mail.test', fcm_token: 'OFFTOKEN', platform: 'android', is_active: false, last_used: daysAgo(0), install_id: 'offinst' },
        { id: 'old', user_email: 'old@mail.test', fcm_token: 'OLDTOKEN', platform: 'android', is_active: true, last_used: daysAgo(100), install_id: 'oldinst' },
        { id: 'oo1', user_email: 'optout@mail.test', fcm_token: 'OPTOUT1', platform: 'android', is_active: true, last_used: daysAgo(0.05), install_id: 'oo1' },
        { id: 'oo2', user_email: 'OptOut2@mail.test', fcm_token: 'OPTOUT2', platform: 'android', is_active: true, last_used: daysAgo(0.05), install_id: 'oo2' },
        { id: 'dupTok', user_email: 'other@mail.test', fcm_token: tokens(1)[0].fcm_token, platform: 'android', is_active: true, last_used: daysAgo(0.01), install_id: 'instX' },
        { id: 'dupInst', user_email: 'player0@mail.test', fcm_token: 'NEWERTOKEN-SAME-INSTALL', platform: 'android', is_active: true, last_used: daysAgo(0.02), install_id: 'inst3' },
    ];
    const db = world({ tokenRows: rows, prefs: [
        { user_email: 'optout@mail.test', daily_notifications: false, puzzle_reminders: true },
        { user_email: 'optout2@mail.test', daily_notifications: true, puzzle_reminders: false },
    ] });
    const { candidates, counts } = await selectAudience({ db, config: on(), wave: 1, now: NOW });
    const ids = candidates.map((c) => c.hash);
    assert.ok(!ids.includes(tokenHash('IOSTOKEN')) && !ids.includes(tokenHash('OFFTOKEN')) && !ids.includes(tokenHash('OLDTOKEN')));
    assert.ok(!ids.includes(tokenHash('OPTOUT1')) && !ids.includes(tokenHash('OPTOUT2')));
    assert.equal(new Set(ids).size, ids.length, 'one entry per token');
    const installs = candidates.map((c) => c.installId);
    assert.equal(new Set(installs).size, installs.length, 'one entry per install');
    // inst3 keeps its freshest token only
    assert.ok(ids.includes(tokenHash('NEWERTOKEN-SAME-INSTALL')));
    assert.ok(!ids.includes(tokenHash(tokens(4)[3].fcm_token)));
    // ordered freshest first
    const used = candidates.map((c) => c.lastUsed);
    assert.deepEqual([...used].sort().reverse(), used);
    assert.equal(counts.optedOut, 2);
    assert.ok(!JSON.stringify(counts).includes('mail.test'));
});

test('audience: devices that said their notifications are off are left out; unknown (older apps) stay in', async () => {
    const rows = tokens(6, (i) => ({ notifications_enabled: i === 1 ? false : i === 2 ? true : null }));
    const db = world({ tokenRows: rows });
    const { candidates, counts } = await selectAudience({ db, config: on(), wave: 1, now: NOW });
    assert.equal(candidates.length, 5);
    assert.equal(counts.notificationsOff, 1);
    assert.ok(!candidates.some((c) => c.hash === tokenHash(rows[1].fcm_token)));
});

test('audience: a database without the install_id or notifications_enabled column still gives an audience', async () => {
    const rows = tokens(4);
    for (const missing of [['install_id'], ['notifications_enabled'], ['install_id', 'notifications_enabled']]) {
        const db = world({ tokenRows: rows });
        const real = db.from.bind(db);
        db.from = (t) => {
            const q = real(t);
            if (t !== 'user_notification_tokens') return q;
            return { ...q, select(cols, o) { const bad = missing.find((m) => String(cols).includes(m)); if (bad) { const err = { message: `column user_notification_tokens.${bad} does not exist` }; const dead = { eq() { return dead; }, gte() { return dead; }, order() { return dead; }, range() { return dead; }, then(r) { return Promise.resolve({ data: null, error: err }).then(r); } }; return dead; } return q.select(cols, o); }, __proto__: q };
        };
        const { candidates } = await selectAudience({ db, config: on(), wave: 1, now: NOW });
        assert.equal(candidates.length, 4, missing.join());
    }
});

test('audience: tokens already assigned in this campaign are not selected again', async () => {
    const rows = tokens(4);
    const db = world({ tokenRows: rows, sends: [{ campaign_id: 'c_test', token_hash: tokenHash(rows[0].fcm_token), arm: 'campaign', status: 'sent', wave: 1, created_at: daysAgo(1) }] });
    const { candidates, counts } = await selectAudience({ db, config: on(), wave: 1, now: NOW });
    assert.equal(candidates.length, 3);
    assert.equal(counts.alreadyAssigned, 1);
});

test('wave 3 may use older tokens; waves 1 and 2 may not', async () => {
    const rows = [...tokens(3), { id: 'mid', user_email: 'mid@mail.test', fcm_token: 'MIDTOKEN', platform: 'android', is_active: true, last_used: daysAgo(60), install_id: 'mid' }];
    const db = world({ tokenRows: rows });
    assert.equal((await selectAudience({ db, config: on(), wave: 1, now: NOW })).candidates.length, 3);
    assert.equal((await selectAudience({ db, config: on(), wave: 2, now: NOW })).candidates.length, 3);
    assert.equal((await selectAudience({ db, config: on(), wave: 3, now: NOW })).candidates.length, 4);
});

test('dry run prints counts and the exact audience size and writes nothing', async () => {
    const db = world({ tokenRows: tokens(40) });
    const { messaging, batches } = fakeMessaging();
    const out = await dryRun({ db, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '30' }), now: NOW });
    assert.equal(out.audience, 40);
    assert.equal(out.holdout + out.campaignArm, 40);
    assert.equal(out.holdout, tokens(40).filter((t) => isHoldout('c_test', tokenHash(t.fcm_token), 10)).length);
    assert.equal(out.waves[0].devices, 30);
    assert.equal(out.waves[0].sends + out.waves[0].holdout, 30);
    assert.equal(out.waves[1].devices, 10);
    assert.equal(out.willSend, false);
    assert.deepEqual(db.writes(), []);
    assert.equal(batches.length, 0);
    assert.ok(!JSON.stringify(out).includes('RAWTOKEN') && !JSON.stringify(out).includes('mail.test'));
    void messaging;
});

test('dry run works while the campaign is off or killed (it only reads)', async () => {
    const db = world({ tokenRows: tokens(5) });
    const out = await dryRun({ db, config: campaignConfig({ PUSH_CAMPAIGN_KILL: 'true', PUSH_CAMPAIGN_ID: 'c_test' }), now: NOW });
    assert.equal(out.audience, 5);
    assert.deepEqual(db.writes(), []);
});

test('nothing is sent unless on, not killed, a campaign is named, approved and has text', async () => {
    const cases = [
        [campaignConfig({ PUSH_CAMPAIGN_ID: 'c_test' }), campaignRow(), 'disabled'],
        [on({ PUSH_CAMPAIGN_KILL: 'true' }), campaignRow(), 'killed'],
        [campaignConfig({ PUSH_CAMPAIGN_ENABLED: 'true' }), campaignRow(), 'no_campaign'],
        [on(), null, 'campaign_missing'],
        [on(), campaignRow({ status: 'draft' }), 'not_approved'],
        [on(), campaignRow({ status: 'stopped' }), 'not_approved'],
        [on(), campaignRow({ texts: null }), 'no_text'],
        [on(), campaignRow({ texts: { de: { title: 'a', body: 'b' } } }), 'no_text'],
        [on(), campaignRow({ texts: { en: { title: '', body: 'b' } } }), 'no_text'],
        [on(), campaignRow({ deep_link: 'elsewhere' }), 'bad_deep_link'],
    ];
    for (const [config, campaign, reason] of cases) {
        const db = world({ tokenRows: tokens(20), campaign });
        const { messaging, batches } = fakeMessaging();
        const r = await runTick({ db, messaging, config, now: NOW, ...quiet });
        assert.equal(r.skipped, reason);
        assert.equal(batches.length, 0, reason);
        assert.deepEqual(db.writes(), [], reason);
    }
});

test('wave 1: the hold-out never receives, only hashes are logged, payload carries campaign and deep link', async () => {
    const rows = tokens(60);
    const db = world({ tokenRows: rows });
    const { messaging, batches } = fakeMessaging();
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '50' }), now: NOW, ...quiet });
    assert.equal(r.wave, 1);
    assert.equal(r.holdout + r.sent, 50);
    const held = new Set(rows.filter((t) => isHoldout('c_test', tokenHash(t.fcm_token), 10)).map((t) => t.fcm_token));
    const sentTokens = batches.flatMap((b) => b.tokens);
    assert.equal(sentTokens.length, r.sent);
    for (const t of sentTokens) assert.ok(!held.has(t), 'a hold-out token was sent');
    assert.ok(batches.every((b) => b.tokens.length <= 500));
    for (const b of batches) {
        assert.equal(b.notification.title, 'Title en');
        assert.equal(b.notification.body, 'Body en');
        assert.deepEqual(b.data, { type: 'campaign', campaign_id: 'c_test', push_id: 'c_test', deep_link: 'daily' });
        assert.equal(b.android.notification.channelId, 'puzzle_notifications');
    }
    const logs = db.store.push_campaign_sends;
    assert.equal(logs.length, 50);
    const blob = JSON.stringify(logs);
    assert.ok(!blob.includes('RAWTOKEN') && !blob.includes('@') && !blob.includes('mail.test'), 'no raw token or email in the log');
    assert.ok(logs.every((l) => /^[0-9a-f]{64}$/.test(l.token_hash) && l.campaign_id === 'c_test' && l.wave === 1));
    assert.equal(logs.filter((l) => l.arm === 'holdout').length, r.holdout);
    assert.ok(logs.filter((l) => l.arm === 'holdout').every((l) => l.status === 'holdout'));
    assert.ok(logs.filter((l) => l.arm === 'campaign').every((l) => l.status === 'sent'));
    assert.equal(db.store.push_campaigns[0].status, 'running');
});

test('a second tick right away sends nothing (idempotent, wave soak time)', async () => {
    const db = world({ tokenRows: tokens(60) });
    const { messaging, batches } = fakeMessaging();
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '20', PUSH_CAMPAIGN_WAVE2_SIZE: '30' });
    await runTick({ db, messaging, config: cfg, now: NOW, ...quiet });
    const before = batches.length;
    const again = await runTick({ db, messaging, config: cfg, now: hoursLater(1), ...quiet });
    assert.equal(again.skipped, 'wave_soaking');
    assert.equal(batches.length, before);
    // two ticks at the same instant: the unique key refuses a duplicate
    const twin = await runTick({ db, messaging, config: cfg, now: NOW, ...quiet });
    assert.ok(twin.skipped);
    const tokensSent = batches.flatMap((b) => b.tokens);
    assert.equal(new Set(tokensSent).size, tokensSent.length);
});

test('waves run in order: 1, then 2 after the soak time, then 3, and never overlap', async () => {
    const db = world({ tokenRows: tokens(80) });
    const { messaging, batches } = fakeMessaging();
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '10', PUSH_CAMPAIGN_WAVE2_SIZE: '30', PUSH_CAMPAIGN_DAILY_CAP: '5000', PUSH_CAMPAIGN_WAVE3_MAX_AGE_DAYS: '60' });
    const r1 = await runTick({ db, messaging, config: cfg, now: NOW, ...quiet });
    const r2 = await runTick({ db, messaging, config: cfg, now: hoursLater(25), ...quiet });
    const r3 = await runTick({ db, messaging, config: cfg, now: hoursLater(50), ...quiet });
    assert.deepEqual([r1.wave, r2.wave, r3.wave], [1, 2, 3]);
    assert.equal(r1.holdout + r1.sent, 10);
    assert.equal(r2.holdout + r2.sent, 30);
    assert.equal(r3.holdout + r3.sent, 40, 'wave 3 takes the rest');
    const sentTokens = batches.flatMap((b) => b.tokens);
    assert.equal(new Set(sentTokens).size, sentTokens.length, 'nobody twice');
    const rows = db.store.push_campaign_sends;
    assert.equal(rows.length, 80);
    assert.equal(new Set(rows.map((x) => x.token_hash)).size, 80);
    const r4 = await runTick({ db, messaging, config: cfg, now: hoursLater(80), ...quiet });
    assert.equal(r4.skipped, 'audience_exhausted');
    assert.equal(db.store.push_campaigns[0].status, 'done');
});

test('daily cap: a wave larger than the cap continues the next day', async () => {
    const db = world({ tokenRows: tokens(60) });
    const { messaging, batches } = fakeMessaging();
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '60', PUSH_CAMPAIGN_DAILY_CAP: '20' });
    const a = await runTick({ db, messaging, config: cfg, now: NOW, ...quiet });
    assert.equal(a.sent, 20);
    const sameDay = await runTick({ db, messaging, config: cfg, now: hoursLater(2), ...quiet });
    assert.equal(sameDay.skipped, 'daily_cap_reached');
    const next = await runTick({ db, messaging, config: cfg, now: hoursLater(24), ...quiet });
    assert.equal(next.sent, 20);
    assert.equal(next.wave, 1, 'still wave 1, not a new wave');
    assert.equal(batches.flatMap((b) => b.tokens).length, 40);
});

test('UNREGISTERED tokens are deactivated and logged with their code; other errors are not cleanup', async () => {
    const rows = tokens(40);
    const dead = new Set([rows[1].fcm_token, rows[2].fcm_token]);
    const flaky = rows[3].fcm_token;
    const db = world({ tokenRows: rows });
    const { messaging } = fakeMessaging({ failToken: (t) => (dead.has(t) ? UNREG : t === flaky ? 'messaging/internal-error' : null) });
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '40' }), now: NOW, ...quiet });
    const tok = (t) => db.store.user_notification_tokens.find((x) => x.fcm_token === t);
    for (const t of dead) {
        const held = isHoldout('c_test', tokenHash(t), 10);
        assert.equal(tok(t).is_active, held ? true : false, 'only a token that was actually sent to can be found dead');
    }
    assert.equal(tok(flaky).is_active, true);
    const failed = db.store.push_campaign_sends.filter((s) => s.status === 'failed');
    assert.ok(failed.every((s) => s.error_code));
    assert.ok(r.errorCodes && typeof r.errorCodes === 'object');
    assert.equal(r.cleaned, db.store.user_notification_tokens.filter((x) => !x.is_active).length);
});

test('language: a device whose language has a text gets it, anything else gets English', async () => {
    const rows = tokens(30, (i) => ({ language: i % 3 === 0 ? 'de' : i % 3 === 1 ? 'fr' : null }));
    const db = world({ tokenRows: rows });
    const { messaging, batches } = fakeMessaging();
    await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '30' }), now: NOW, ...quiet });
    for (const b of batches) {
        const lang = b.notification.title === 'Titel de' ? 'de' : 'en';
        for (const t of b.tokens) {
            const row = rows.find((x) => x.fcm_token === t);
            assert.equal(lang, row.language === 'de' ? 'de' : 'en');
        }
    }
    assert.ok(batches.some((b) => b.notification.title === 'Titel de'));
});

test('health: error rate, stale audience, uninstall spike and project mismatch each stop the rollout', () => {
    const cfg = on();
    const mk = (n, over = () => ({})) => Array.from({ length: n }, (_, i) => ({ arm: 'campaign', status: 'sent', wave: 1, freshness: 'd30', error_code: null, ...over(i) }));
    assert.equal(evaluateHealth(mk(200), cfg).stop, null);
    // below the minimum sample nothing trips on rates
    assert.equal(evaluateHealth(mk(20, () => ({ status: 'failed', error_code: 'messaging/internal-error' })), cfg).stop, null);
    // systemic 5 percent
    assert.equal(evaluateHealth(mk(200, (i) => (i < 10 ? { status: 'failed', error_code: 'messaging/internal-error' } : {})), cfg).stop?.reason, 'send_error_rate');
    assert.equal(evaluateHealth(mk(200, (i) => (i < 9 ? { status: 'failed', error_code: 'messaging/internal-error' } : {})), cfg).stop, null);
    // stale 25 percent
    assert.equal(evaluateHealth(mk(200, (i) => (i < 50 ? { status: 'failed', error_code: UNREG } : {})), cfg).stop?.reason, 'stale_audience');
    assert.equal(evaluateHealth(mk(200, (i) => (i < 49 ? { status: 'failed', error_code: UNREG } : {})), cfg).stop, null);
    // uninstall spike: 5 percent of the freshest bucket (refreshed in the last 7 days) is gone
    assert.equal(evaluateHealth(mk(100, (i) => ({ freshness: 'd7', ...(i < 5 ? { status: 'failed', error_code: UNREG } : {}) })), cfg).stop?.reason, 'uninstall_spike');
    assert.equal(evaluateHealth(mk(100, (i) => ({ freshness: 'd7', ...(i < 4 ? { status: 'failed', error_code: UNREG } : {}) })), cfg).stop, null);
    // project mismatch: stops on a handful
    assert.equal(evaluateHealth(mk(20, (i) => (i < 3 ? { status: 'failed', error_code: 'messaging/mismatched-credential' } : {})), cfg).stop?.reason, 'auth_or_project_mismatch');
    // hold-out and pending rows are not attempts
    assert.equal(evaluateHealth([...mk(100), ...mk(100, () => ({ arm: 'holdout', status: 'holdout' })), ...mk(100, () => ({ status: 'pending' }))], cfg).attempted, 100);
});

test('a tripped threshold stops the campaign automatically and later ticks send nothing', async () => {
    const rows = tokens(100);
    const db = world({ tokenRows: rows });
    const { messaging, batches } = fakeMessaging({ failToken: (t) => (Number(t.split('-')[1]) % 4 === 0 ? 'messaging/internal-error' : null) });
    const reports = [];
    const cfg = on({ PUSH_CAMPAIGN_WAVE1_SIZE: '100' });
    const r = await runTick({ db, messaging, config: cfg, now: NOW, report: (...a) => reports.push(a), log: () => {} });
    assert.equal(r.stopped, 'send_error_rate');
    assert.equal(db.store.push_campaigns[0].status, 'stopped');
    assert.equal(db.store.push_campaigns[0].stop_reason, 'send_error_rate');
    assert.ok(reports.length >= 1, 'the owner is alerted');
    const before = batches.length;
    const later = await runTick({ db, messaging, config: cfg, now: hoursLater(48), ...quiet });
    assert.equal(later.skipped, 'not_approved');
    assert.equal(batches.length, before);
});

test('the rollout stops inside a wave, not only between waves', async () => {
    const rows = tokens(1500);
    // wave 1 already went out cleanly to the first 100 devices two days ago
    const done = rows.slice(0, 100).map((t) => ({ campaign_id: 'c_test', token_hash: tokenHash(t.fcm_token), arm: 'campaign', status: 'sent', wave: 1, freshness: 'd7', error_code: null, created_at: daysAgo(2) }));
    const db = world({ tokenRows: rows, sends: done, campaign: campaignRow({ status: 'running' }) });
    // now every send fails with a systemic error: after the first 500-device chunk the next one must not go out
    const { messaging, batches } = fakeMessaging({ failToken: () => 'messaging/internal-error' });
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '100', PUSH_CAMPAIGN_WAVE2_SIZE: '1200', PUSH_CAMPAIGN_DAILY_CAP: '5000' }), now: NOW, ...quiet });
    assert.equal(r.wave, 2);
    assert.equal(r.stopped, 'send_error_rate');
    const n = batches.flatMap((b) => b.tokens).length;
    assert.ok(n > 0 && n <= 500, `sent ${n}`);
    assert.ok(db.store.push_campaign_sends.length < 100 + 600, 'the second chunk was never claimed');
});

test('a whole-batch FCM failure is logged as failed and trips the stop', async () => {
    const db = world({ tokenRows: tokens(80) });
    const { messaging } = fakeMessaging({ throwAll: 'messaging/internal-error' });
    const r = await runTick({ db, messaging, config: on({ PUSH_CAMPAIGN_WAVE1_SIZE: '80' }), now: NOW, ...quiet });
    assert.equal(r.sent, 0);
    assert.equal(r.stopped, 'send_error_rate');
    assert.ok(db.store.push_campaign_sends.filter((s) => s.arm === 'campaign').every((s) => s.status === 'failed' && s.error_code === 'messaging/internal-error'));
});

test('a failed log write means nothing is sent', async () => {
    const db = fakeSupabase({
        user_notification_tokens: tokens(20), user_notification_preferences: [], push_campaigns: [campaignRow()], push_campaign_sends: [],
    }, { failOn: { 'upsert push_campaign_sends': { code: '42P01', message: 'relation does not exist' } }, uniqueKeys: { push_campaigns: ['id'] } });
    const { messaging, batches } = fakeMessaging();
    const reports = [];
    const r = await runTick({ db, messaging, config: on(), now: NOW, report: (...a) => reports.push(a), log: () => {} });
    assert.equal(r.stopped, 'log_write_failed');
    assert.equal(batches.length, 0);
    assert.ok(reports.length >= 1);
});

test('outcomes: per-arm counts from the database function are stored in the outcome table', async () => {
    const rpc = { push_campaign_outcome_counts: ({ p_campaign }) => {
        assert.equal(p_campaign, 'c_test');
        return [
            { arm: 'campaign', assigned: 450, sent: 430, failed: 20, stale: 12, joinable: 200, opened: 30, session_24h: 90 },
            { arm: 'holdout', assigned: 50, sent: 0, failed: 0, stale: 0, joinable: 25, opened: 0, session_24h: 6 },
        ];
    } };
    const db = world({ rpc });
    const out = await refreshOutcomes({ db, campaignId: 'c_test', now: NOW });
    assert.equal(out.length, 2);
    const stored = db.store.push_campaign_outcomes;
    assert.equal(stored.length, 2);
    assert.equal(stored.find((x) => x.arm === 'campaign').opened, 30);
    assert.equal(stored.find((x) => x.arm === 'holdout').session_24h, 6);
    await refreshOutcomes({ db, campaignId: 'c_test', now: hoursLater(1) });
    assert.equal(db.store.push_campaign_outcomes.length, 2, 'upsert by campaign and arm');
});

test('outcomes failure never breaks a tick', async () => {
    const db = world({ tokenRows: tokens(10), rpc: {} });
    const { messaging } = fakeMessaging();
    const r = await runTick({ db, messaging, config: on(), now: NOW, ...quiet });
    assert.equal(r.wave, 1);
});

test('token validation: FCM validate-only (nothing is delivered) finds dead tokens, only those are deactivated', async () => {
    const rows = [...tokens(3), ...Array.from({ length: 6 }, (_, i) => ({ id: `old${i}`, user_email: `o${i}@mail.test`, fcm_token: `OLD-${i}`, platform: 'android', is_active: true, last_used: daysAgo(100 + i) })),
        { id: 'ios', user_email: 'i@mail.test', fcm_token: 'IOS-1', platform: 'ios', is_active: true, last_used: daysAgo(120) }];
    const dead = new Set(['OLD-1', 'OLD-4']);
    const db = world({ tokenRows: rows });
    const { messaging, batches, dryRuns } = fakeMessaging({ failToken: (t) => (dead.has(t) ? UNREG : t === 'OLD-2' ? 'messaging/internal-error' : null) });
    const out = await validateTokens({ db, messaging, now: NOW, olderThanDays: 30, limit: 100, deactivate: false });
    assert.equal(batches.length, 0, 'nothing is ever delivered');
    assert.equal(dryRuns.length, 1);
    assert.deepEqual(dryRuns[0].tokens.sort(), ['OLD-0', 'OLD-1', 'OLD-2', 'OLD-3', 'OLD-4', 'OLD-5']);
    assert.equal(dryRuns[0].notification, undefined, 'no notification text is needed to validate');
    assert.deepEqual(out, { checked: 6, live: 3, dead: 2, other: 1, deactivated: 0, deactivate: false });
    assert.deepEqual(db.writes(), [], 'a count only run writes nothing');
    const done = await validateTokens({ db, messaging, now: NOW, olderThanDays: 30, limit: 100, deactivate: true });
    assert.equal(done.deactivated, 2);
    const state = Object.fromEntries(db.store.user_notification_tokens.map((t) => [t.id, t.is_active]));
    assert.equal(state.old1, false);
    assert.equal(state.old4, false);
    assert.equal(state.old2, true, 'a transient error is not a dead token');
    assert.equal(state.old0, true);
    assert.equal(state.ios, true);
    assert.equal(state.id0, true);
    assert.equal(batches.length, 0);
});

test('token validation: an FCM failure or an unexpected answer deactivates nothing', async () => {
    const db = world({ tokenRows: [{ id: 'o', user_email: 'o@mail.test', fcm_token: 'OLD-0', platform: 'android', is_active: true, last_used: daysAgo(100) }] });
    const { messaging } = fakeMessaging({ throwAll: 'messaging/internal-error' });
    const out = await validateTokens({ db, messaging, now: NOW, olderThanDays: 30, limit: 10, deactivate: true });
    assert.equal(out.deactivated, 0);
    assert.equal(out.other, 1);
    assert.equal(db.store.user_notification_tokens[0].is_active, true);
});

test('stale answers in the old-token wave (3) are clean-up, not a reason to stop; real errors there still stop', () => {
    const cfg = on();
    const mk = (n, over = () => ({})) => Array.from({ length: n }, (_, i) => ({ arm: 'campaign', status: 'sent', wave: 3, freshness: 'old', error_code: null, ...over(i) }));
    assert.equal(evaluateHealth(mk(200, (i) => (i < 140 ? { status: 'failed', error_code: UNREG } : {})), cfg).stop, null);
    assert.equal(evaluateHealth(mk(200, (i) => (i < 20 ? { status: 'failed', error_code: 'messaging/internal-error' } : {})), cfg).stop?.reason, 'send_error_rate');
});

test('no Firestore, no sendMulticast, no wording in the module', () => {
    const src = fs.readFileSync(new URL('../services/pushCampaign.js', import.meta.url), 'utf8');
    assert.ok(!/firestore|firebaseAdmin|\.collection\(/i.test(src));
    assert.ok(!/sendMulticast\b/.test(src));
    assert.ok(/sendEachForMulticast/.test(src));
    assert.ok(!/Today's puzzle|New puzzle|Tap to play/i.test(src), 'notification wording lives in the approved campaign row only');
});

// ------------------------------------------------------------------ migrations (review 125, A1)
test('migration order: the campaign migration works on a database without the device columns, whichever migration runs first', () => {
    const dir = new URL('../supabase/migrations/', import.meta.url);
    const files = fs.readdirSync(dir).filter((f) => /push_campaigns\.sql$|push_token_device_fields\.sql$/.test(f)).sort();
    const campaigns = files.find((f) => f.endsWith('push_campaigns.sql'));
    const device = files.find((f) => f.endsWith('push_token_device_fields.sql'));
    const code = fs.readFileSync(new URL(campaigns, dir), 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    // A `language sql` function body is checked when it is created: a column it names must exist by then.
    for (const col of ['install_id', 'notifications_enabled']) {
        if (!new RegExp(`\\b${col}\\b`).test(code)) continue;
        const addsItself = new RegExp(`add column if not exists ${col}\\b`, 'i').test(code);
        assert.ok(addsItself || device < campaigns, `${campaigns} uses ${col} but neither adds it nor sorts after ${device}`);
    }
});
