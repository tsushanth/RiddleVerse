// Staged push campaign. Supabase + FCM only (no other data store). OFF unless PUSH_CAMPAIGN_ENABLED=true, and never while
// PUSH_CAMPAIGN_KILL is set (any value except empty/false/0/no/off: the kill switch fails closed, the enable flag does not).
//
// Nothing here knows any notification wording: the text, the deep link and the go/no-go live in one row of
// `push_campaigns` (status 'approved' once the owner has signed the exact text off). A tick without an approved row
// sends nothing.
//
// One tick = at most one slice of one wave. Ticks are idempotent: every device gets one row per campaign (unique on
// campaign_id + token_hash) written BEFORE the send, so a repeated or concurrent tick cannot send to a device twice
// and a crash can only lose a send, never repeat it. Logs hold the SHA-256 of the token, never the token or an email.
//
// A row left `pending` (a crash, or a result write that failed) holds its wave's gate shut on purpose: nobody can tell whether
// the message went out. A person can resolve such rows after STALE_PENDING_HOURS (resolveStalePending): they become
// `unconfirmed`, a terminal status that is never re-selected or re-sent, is left out of the delivery-rate denominator and is
// always counted and reported. The campaign still stops when unconfirmed devices are UNCONFIRMED_STOP_SHARE or more of what it has claimed.
import crypto from 'node:crypto';

export const HARD_DAILY_CAP = 5000;
export const FCM_BATCH = 500; // sendEachForMulticast takes at most 500 tokens
export const DEEP_LINKS = new Set(['daily', 'newest_game']);
export const HOLDOUT_MIN_PCT = 10;
// A pending row is only "stale" once no tick can still be writing its result. Nothing here enforces a tick timeout, so the
// runbook asks for a scheduler call timeout of 30 minutes or less; one FCM call is far shorter, so 2 hours is a wide margin.
// An operator can ask for longer, never shorter.
export const STALE_PENDING_HOURS = 2;
// Unconfirmed devices (delivery unknown) at or above this share of the claimed campaign-arm rows stop the next wave. One lost
// canary that was replaced by a fresh one sits at about 50 percent and may go on; a second loss reaches about 67 percent.
export const UNCONFIRMED_STOP_SHARE = 0.6;
const UNCONFIRMED = 'unconfirmed';
const MAX_RESOLVE_ROUNDS = 50; // 50 x 500 rows per call; run it again for more
const CAMPAIGN_ID_RE = /^[a-z0-9_]{1,24}$/;
const PAGE = 1000;
const MAX_TOKEN_ROWS = 20000;
const QUERY_BATCH = 100;
const DAY_MS = 24 * 3600 * 1000;
const CHANNEL_ID = 'puzzle_notifications'; // created by the app (MyApplication.kt)
const TEST_ACCOUNT_RE = /@cloudtestlabaccounts\.com$|\.\d{5}@gmail\.com$/;

function boundedInt(value, fallback, min, max) {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}
function boundedNum(value, fallback, min, max) {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}
const flag = (v) => ['true', '1'].includes(String(v || '').trim().toLowerCase());
// A kill switch must not depend on how the owner spells "on" in the middle of an incident: only an explicit off value is off.
const killFlag = (v) => !['', 'false', '0', 'no', 'off'].includes(String(v ?? '').trim().toLowerCase());

export function campaignConfig(env = process.env) {
    const freshDays = boundedInt(env.PUSH_CAMPAIGN_FRESH_DAYS, 30, 1, 60);
    const id = String(env.PUSH_CAMPAIGN_ID || '').trim();
    return {
        enabled: flag(env.PUSH_CAMPAIGN_ENABLED),
        killed: killFlag(env.PUSH_CAMPAIGN_KILL),
        campaignId: CAMPAIGN_ID_RE.test(id) ? id : null,
        dailyCap: boundedInt(env.PUSH_CAMPAIGN_DAILY_CAP, 500, 0, HARD_DAILY_CAP),
        wave1: boundedInt(env.PUSH_CAMPAIGN_WAVE1_SIZE, 500, 1, 500),
        wave2: boundedInt(env.PUSH_CAMPAIGN_WAVE2_SIZE, 2000, 1, 2000),
        freshDays,
        wave3MaxAgeDays: boundedInt(env.PUSH_CAMPAIGN_WAVE3_MAX_AGE_DAYS, 90, freshDays, 730),
        soakHours: boundedInt(env.PUSH_CAMPAIGN_SOAK_HOURS, 24, 1, 168),
        // The hold-out can be enlarged but never removed: without it nothing can be measured.
        holdoutPct: boundedInt(env.PUSH_CAMPAIGN_HOLDOUT_PCT, HOLDOUT_MIN_PCT, HOLDOUT_MIN_PCT, 50),
        thresholds: {
            minSample: boundedInt(env.PUSH_CAMPAIGN_MIN_SAMPLE, 50, 10, 1000),
            systemicErrorRate: boundedNum(env.PUSH_CAMPAIGN_STOP_ERROR_RATE, 0.05, 0.01, 0.5),
            staleRate: boundedNum(env.PUSH_CAMPAIGN_STOP_STALE_RATE, 0.25, 0.05, 0.9),
            uninstallRate: boundedNum(env.PUSH_CAMPAIGN_STOP_UNINSTALL_RATE, 0.05, 0.01, 0.5),
            uninstallMinSample: 30,
            authErrors: 3,
            authErrorRate: 0.1,
        },
    };
}

export const tokenHash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const lower = (v) => String(v || '').trim().toLowerCase();
const utcDayStart = (d) => new Date(Date.parse(`${d.toISOString().slice(0, 10)}T00:00:00Z`));

/** 0..99, stable for a campaign and a device. */
export function holdoutBucket(campaignId, hash) {
    const h = crypto.createHash('sha256').update(`${campaignId}:${hash}`).digest();
    return h.readUInt32BE(0) % 100;
}
export const isHoldout = (campaignId, hash, pct = HOLDOUT_MIN_PCT) => holdoutBucket(campaignId, hash) < pct;

const STALE_CODES = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);
const AUTH_CODES = new Set(['messaging/mismatched-credential', 'messaging/third-party-auth-error', 'messaging/authentication-error']);
/** stale: the token is dead (uninstalled or expired). auth: wrong project or credential. systemic: anything else. */
export function classifyError(code) {
    if (STALE_CODES.has(code)) return 'stale';
    if (AUTH_CODES.has(code)) return 'auth';
    return 'systemic';
}

export function freshnessBucket(lastUsed, now = new Date()) {
    const days = (now.getTime() - Date.parse(lastUsed)) / DAY_MS;
    if (days <= 7) return 'd7';
    if (days <= 30) return 'd30';
    if (days <= 90) return 'd90';
    return 'old';
}

function must({ data, error, count }, what) {
    if (error) throw Object.assign(new Error(`${what} query failed`), { code: error.code || null });
    return { data: data || [], count: count ?? null };
}
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export async function loadSendRows(db, campaignId) {
    const out = [];
    for (let from = 0; out.length < MAX_TOKEN_ROWS; from += PAGE) {
        const { data } = must(await db.from('push_campaign_sends')
            .select('token_hash,wave,arm,status,error_code,freshness,created_at')
            .eq('campaign_id', campaignId).order('created_at', { ascending: true }).order('token_hash', { ascending: true }) // unique last key: rows of one tick share created_at
            .range(from, from + PAGE - 1), 'send log');
        out.push(...data);
        if (data.length < PAGE) break;
    }
    return out;
}

export async function readTokenRows(db, cutoffIso) {
    // install_id and notifications_enabled come from 20261129130100_push_token_device_fields.sql. A database without them
    // still works: devices then dedupe per token only and are assumed reachable.
    let optional = ['install_id', 'notifications_enabled'];
    const page = (from) => db.from('user_notification_tokens').select(['user_email', 'fcm_token', 'language', 'last_used', ...optional].join(','))
        .eq('platform', 'android').eq('is_active', true).gte('last_used', cutoffIso)
        .order('last_used', { ascending: false }).order('id', { ascending: true }).range(from, from + PAGE - 1);
    const out = [];
    for (let from = 0; out.length < MAX_TOKEN_ROWS; from += PAGE) {
        let res = await page(from);
        while (res.error && optional.some((c) => new RegExp(c, 'i').test(res.error.message || ''))) {
            optional = optional.filter((c) => !new RegExp(c, 'i').test(res.error.message || ''));
            res = await page(from);
        }
        const { data } = must(res, 'token');
        out.push(...data);
        if (data.length < PAGE) break;
    }
    return out;
}

/**
 * Install ids of devices that already hold a row in this campaign's send log, under ANY token row of that install (inactive
 * rows included). A device whose FCM token rotated keeps its install id, so this keeps it from being assigned or sent twice
 * and keeps a hold-out device in the hold-out. Old-build tokens carry no install id and cannot be protected this way.
 */
export async function assignedInstallIds(db, assignedHashes) {
    const out = new Set();
    if (!assignedHashes.size) return out;
    for (let from = 0; from < MAX_TOKEN_ROWS * 5; from += PAGE) {
        const res = await db.from('user_notification_tokens').select('fcm_token,install_id').not('install_id', 'is', null)
            .order('id', { ascending: true }).range(from, from + PAGE - 1);
        if (res.error && /install_id/i.test(res.error.message || '')) return out; // column not there: nothing to match on
        const { data } = must(res, 'install id');
        for (const r of data) if (r.fcm_token && assignedHashes.has(tokenHash(r.fcm_token))) out.add(r.install_id);
        if (data.length < PAGE) break;
    }
    return out;
}

async function optedOutEmails(db, emails) {
    const out = new Set();
    for (const group of chunks([...emails], QUERY_BATCH)) {
        const { data } = must(await db.from('user_notification_preferences')
            .select('user_email,daily_notifications,puzzle_reminders').in('user_email', group), 'preference');
        for (const p of data) if (p.daily_notifications === false || p.puzzle_reminders === false) out.add(lower(p.user_email));
    }
    return out;
}

/**
 * Reads only. Eligible devices for one wave, freshest first: Android, active, token refreshed within the wave's age limit,
 * not opted out, one per token and per install, not already assigned in this campaign.
 * Returns { candidates: [{ token, hash, language, installId, lastUsed, freshness, holdout }], counts }.
 */
export async function selectAudience({ db, config, wave, now = new Date(), assigned = null, assignedInstalls = null }) {
    const days = wave >= 3 ? config.wave3MaxAgeDays : config.freshDays;
    const rows = await readTokenRows(db, new Date(now.getTime() - days * DAY_MS).toISOString());
    const counts = { rows: rows.length, testAccounts: 0, optedOut: 0, notificationsOff: 0, duplicates: 0, alreadyAssigned: 0, eligible: 0 };

    // Tokens keep the address as typed, opt-outs are stored lower-case: ask for both spellings.
    const optedOut = await optedOutEmails(db, new Set(rows.flatMap((r) => (r.user_email ? [r.user_email, lower(r.user_email)] : []))));
    const hashes = assigned || new Set((await loadSendRows(db, config.campaignId)).map((r) => r.token_hash));
    const installs = assignedInstalls || await assignedInstallIds(db, hashes);

    // A token that appears under several addresses is dropped when ANY of its rows is opted out or has notifications off.
    const blocked = new Set();
    for (const r of rows) {
        if (!r.fcm_token || !r.user_email) continue;
        if (optedOut.has(lower(r.user_email)) || r.notifications_enabled === false) blocked.add(tokenHash(r.fcm_token));
    }

    const seenTokens = new Set();
    const seenInstalls = new Set();
    const candidates = [];
    for (const r of rows) { // freshest first: the first row per token / install wins
        const email = lower(r.user_email);
        if (!r.fcm_token || !email) continue;
        if (TEST_ACCOUNT_RE.test(email)) { counts.testAccounts++; continue; }
        if (optedOut.has(email)) { counts.optedOut++; continue; }
        // The app says the system will not show our notifications (null = an older app that did not say: assumed on).
        if (r.notifications_enabled === false) { counts.notificationsOff++; continue; }
        const hash = tokenHash(r.fcm_token);
        if (blocked.has(hash)) { counts.optedOut++; continue; } // same token, another row opted out
        if (seenTokens.has(hash) || (r.install_id && seenInstalls.has(r.install_id))) { counts.duplicates++; continue; }
        seenTokens.add(hash);
        if (r.install_id) seenInstalls.add(r.install_id);
        if (hashes.has(hash) || (r.install_id && installs.has(r.install_id))) { counts.alreadyAssigned++; continue; }
        candidates.push({
            token: r.fcm_token, hash, language: r.language || null, installId: r.install_id || null, lastUsed: r.last_used,
            freshness: freshnessBucket(r.last_used, now), holdout: isHoldout(config.campaignId, hash, config.holdoutPct),
        });
    }
    counts.eligible = candidates.length;
    return { candidates, counts };
}

async function registrationStats(db, now) {
    const out = {};
    for (const [key, days] of [['d1', 1], ['d7', 7], ['d30', 30]]) {
        const { count } = must(await db.from('user_notification_tokens').select('id', { count: 'exact' })
            .eq('platform', 'android').eq('is_active', true)
            .gte('last_used', new Date(now.getTime() - days * DAY_MS).toISOString()).limit(1), 'registration count');
        out[key] = count ?? 0;
    }
    return out;
}

/** Reads only: what a run would do. Never writes and never sends. */
export async function dryRun({ db, config, now = new Date() }) {
    const wave12 = await selectAudience({ db, config, wave: 1, now, assigned: new Set() });
    const wave3 = config.wave3MaxAgeDays > config.freshDays
        ? await selectAudience({ db, config, wave: 3, now, assigned: new Set() }) : wave12;
    const split = (list) => ({ devices: list.length, holdout: list.filter((c) => c.holdout).length, sends: list.filter((c) => !c.holdout).length });
    const fresh = wave12.candidates;
    const w1 = fresh.slice(0, config.wave1);
    const w2 = fresh.slice(w1.length, w1.length + config.wave2);
    const used = new Set([...w1, ...w2].map((c) => c.hash));
    const w3 = wave3.candidates.filter((c) => !used.has(c.hash));
    const waves = [{ wave: 1, ...split(w1) }, { wave: 2, ...split(w2) }, { wave: 3, ...split(w3) }];
    const totalSends = waves.reduce((s, w) => s + w.sends, 0);
    const { data: campaign } = config.campaignId
        ? must(await db.from('push_campaigns').select('id,status,deep_link').eq('id', config.campaignId).limit(1), 'campaign') : { data: [] };
    const buckets = {};
    for (const c of wave3.candidates) buckets[c.freshness] = (buckets[c.freshness] || 0) + 1;
    return {
        campaignId: config.campaignId,
        campaignStatus: campaign[0]?.status ?? null,
        willSend: false,
        audience: fresh.length,
        ...split(fresh),
        campaignArm: split(fresh).sends,
        audienceWithWave3Age: wave3.candidates.length,
        waves,
        dailyCap: config.dailyCap,
        daysToFinish: config.dailyCap > 0 ? Math.max(1, Math.ceil(totalSends / config.dailyCap)) : null,
        freshness: buckets,
        counts: wave12.counts,
        registrations: await registrationStats(db, now),
        holdoutPct: config.holdoutPct,
    };
}

function pct(n, d) { return d > 0 ? n / d : 0; }

/** Pure. rows: send-log rows of ONE campaign. Returns { stop: null | { reason, detail }, attempted, ... }. */
export function evaluateHealth(rows, config) {
    const t = config.thresholds;
    const attempts = (list) => list.filter((r) => r.arm === 'campaign' && (r.status === 'sent' || r.status === 'failed'));
    const tally = (list) => {
        const a = attempts(list);
        const failed = a.filter((r) => r.status === 'failed');
        const of = (kind) => failed.filter((r) => classifyError(r.error_code) === kind);
        const d7 = a.filter((r) => r.freshness === 'd7');
        return { attempted: a.length, stale: of('stale').length, auth: of('auth').length, systemic: of('systemic').length, d7: d7.length, d7stale: d7.filter((r) => r.status === 'failed' && classifyError(r.error_code) === 'stale').length };
    };
    const lastWave = Math.max(0, ...rows.map((r) => r.wave || 0));
    const all = tally(rows);
    // "Token not registered" in wave 3 (old tokens) is expected clean-up, not a sign the audience is wrong: the stale-audience
    // check only looks at the fresh waves 1 and 2. Every other check looks at everything.
    const scopes = [{ s: all, fresh: tally(rows.filter((r) => r.wave <= 2)) }];
    if (lastWave > 0) scopes.push({ s: tally(rows.filter((r) => r.wave === lastWave)), fresh: lastWave <= 2 ? tally(rows.filter((r) => r.wave === lastWave)) : null });
    for (const { s, fresh } of scopes) {
        if (s.auth >= t.authErrors && pct(s.auth, s.attempted) >= t.authErrorRate) return { stop: { reason: 'auth_or_project_mismatch', detail: `${s.auth} of ${s.attempted}` }, ...all };
        if (s.attempted >= t.minSample && pct(s.systemic, s.attempted) >= t.systemicErrorRate) return { stop: { reason: 'send_error_rate', detail: `${s.systemic} of ${s.attempted}` }, ...all };
        if (s.d7 >= t.uninstallMinSample && pct(s.d7stale, s.d7) >= t.uninstallRate) return { stop: { reason: 'uninstall_spike', detail: `${s.d7stale} of ${s.d7} recently active` }, ...all };
        if (fresh && fresh.attempted >= t.minSample && pct(fresh.stale, fresh.attempted) >= t.staleRate) return { stop: { reason: 'stale_audience', detail: `${fresh.stale} of ${fresh.attempted}` }, ...all };
    }
    return { stop: null, ...all };
}

const validText = (t) => t && typeof t.title === 'string' && typeof t.body === 'string'
    && t.title.trim().length > 0 && t.title.length <= 65 && t.body.trim().length > 0 && t.body.length <= 240;

function buildMessage(campaign, text, tokens) {
    return {
        tokens,
        notification: { title: text.title, body: text.body },
        // Read by the app: opens the right screen and reports push_opened with this campaign id.
        data: { type: 'campaign', campaign_id: campaign.id, push_id: campaign.id, deep_link: campaign.deep_link },
        // collapseKey only merges messages queued for an offline device; the tag makes a second delivery (the SDK retries a lost
        // response and FCM has no idempotency key) replace the first on the screen.
        android: { priority: 'normal', ttl: 6 * 3600 * 1000, collapseKey: campaign.id, notification: { channelId: CHANNEL_ID, tag: campaign.id } },
    };
}

async function setCampaign(db, id, patch) {
    return db.from('push_campaigns').update(patch).eq('id', id);
}
const LIVE = ['approved', 'running'];
/** Like setCampaign, but only while the owner has not paused or stopped it. Returns true when the row was updated. */
async function setCampaignIfLive(db, id, patch) {
    const res = await db.from('push_campaigns').update(patch).eq('id', id).in('status', LIVE).select('id');
    if (res.error) throw Object.assign(new Error('campaign update failed'), { code: res.error.code || null });
    return (res.data || []).length > 0;
}
async function campaignIsLive(db, id) {
    const { data } = must(await db.from('push_campaigns').select('status').eq('id', id).limit(1), 'campaign status');
    return LIVE.includes(data[0]?.status);
}

export const GATE_MIN_SAMPLE = 20;
/**
 * Pure. May wave `nextWave` (2 or 3) start? Judges the latest earlier wave with the stop rules, but with a small minimum
 * sample (GATE_MIN_SAMPLE sends, or all of them when fewer): the canary is small, so the usual 50 / 30 send minimums never trip
 * on it. Systemic failures count as "do not proceed" (a failed batch is never retried: that could send a device twice).
 * Returns { ok: true } | { stop: { reason, detail } } | { skip: 'canary_no_sends' }.
 */
export function waveGate(rows, config, nextWave) {
    const earlier = rows.filter((r) => (r.wave || 0) < nextWave).map((r) => r.wave || 0);
    const prev = Math.max(0, ...earlier);
    const prevRows = rows.filter((r) => r.wave === prev);
    // Unconfirmed devices (resolved by a person: delivery unknown) are left out of the delivery rate, but a campaign whose
    // claimed devices are mostly unconfirmed has no evidence to go on, so that share stops it.
    const claimed = rows.filter((r) => (r.wave || 0) < nextWave && r.arm === 'campaign');
    const unconfirmed = claimed.filter((r) => r.status === UNCONFIRMED).length;
    if (unconfirmed > 0 && unconfirmed >= UNCONFIRMED_STOP_SHARE * claimed.length) {
        return { stop: { reason: 'canary_unconfirmed_high', detail: `${unconfirmed} of ${claimed.length} claimed devices unconfirmed` } };
    }
    const arm = prevRows.filter((r) => r.arm === 'campaign' && r.status !== UNCONFIRMED);
    if (arm.length === 0) return { skip: 'canary_no_sends' };
    const attempted = arm.filter((r) => r.status === 'sent' || r.status === 'failed').length;
    const min = Math.max(1, Math.min(GATE_MIN_SAMPLE, attempted));
    const gated = { ...config, thresholds: { ...config.thresholds, minSample: min, uninstallMinSample: min } };
    const health = evaluateHealth(prevRows, gated);
    if (health.stop) return { stop: health.stop };
    const delivered = arm.filter((r) => r.status === 'sent').length;
    if (delivered * 2 < arm.length) return { stop: { reason: 'canary_delivery_low', detail: `${delivered} of ${arm.length} delivered in wave ${prev}${unconfirmed ? `, ${unconfirmed} unconfirmed` : ''}` } };
    return { ok: true };
}

async function deactivateTokens(db, tokens) {
    let n = 0;
    for (const group of chunks(tokens, 40)) {
        const { error } = await db.from('user_notification_tokens').update({ is_active: false }).in('fcm_token', group);
        if (!error) n += group.length;
    }
    return n;
}

/** Recomputes the per-arm outcome table from the database function. Never throws. */
export async function refreshOutcomes({ db, campaignId, now = new Date() }) {
    try {
        const { data, error } = await db.rpc('push_campaign_outcome_counts', { p_campaign: campaignId });
        if (error) return [];
        const rows = (data || []).map((r) => ({
            campaign_id: campaignId, arm: r.arm, assigned: r.assigned ?? 0, sent: r.sent ?? 0, failed: r.failed ?? 0, stale: r.stale ?? 0,
            joinable: r.joinable ?? 0, opened: r.opened ?? 0, session_24h: r.session_24h ?? 0, computed_at: now.toISOString(),
        }));
        if (rows.length) await db.from('push_campaign_outcomes').upsert(rows, { onConflict: 'campaign_id,arm' });
        return rows;
    } catch {
        return [];
    }
}

/** Send-log counts a person needs to see: stale pending rows (what resolveStalePending would move) and unconfirmed rows. */
export async function staleReport({ db, campaignId, now = new Date(), hours = STALE_PENDING_HOURS }) {
    const cutoff = new Date(now.getTime() - hours * 3600e3).toISOString();
    const count = async (build) => must(await build(db.from('push_campaign_sends').select('token_hash', { count: 'exact' }).eq('campaign_id', campaignId).limit(1)), 'stale report').count ?? 0;
    return {
        stalePending: await count((q) => q.eq('status', 'pending').lt('created_at', cutoff)),
        recentPending: await count((q) => q.eq('status', 'pending').gte('created_at', cutoff)),
        unconfirmed: await count((q) => q.eq('status', UNCONFIRMED)),
    };
}

/**
 * The explicit way out of rows left `pending` by a crash or a failed result write. Moves rows that are still `pending` and were
 * claimed more than `hours` ago (never fewer than STALE_PENDING_HOURS) to `unconfirmed`: nothing is deleted, nothing is sent, the
 * devices stay assigned (so they are never selected or sent again) and the rows keep their wave and arm. Only pending rows move,
 * so a result that arrived late is never overwritten, and a second run finds nothing. Without `confirm` it only counts.
 */
export async function resolveStalePending({ db, campaignId, now = new Date(), hours = STALE_PENDING_HOURS, confirm = false, log = console.log }) {
    const age = Math.min(Math.max(Number(hours) || STALE_PENDING_HOURS, STALE_PENDING_HOURS), 24 * 30);
    const cutoff = new Date(now.getTime() - age * 3600e3).toISOString();
    const before = await staleReport({ db, campaignId, now, hours: age });
    const out = { campaignId, olderThanHours: age, cutoff, confirm, stalePending: before.stalePending, recentPending: before.recentPending, unconfirmedBefore: before.unconfirmed, resolved: 0, unconfirmed: before.unconfirmed };
    if (!confirm) return out;
    for (let round = 0; round < MAX_RESOLVE_ROUNDS; round++) {
        const { data } = must(await db.from('push_campaign_sends').select('token_hash').eq('campaign_id', campaignId).eq('status', 'pending')
            .lt('created_at', cutoff).order('token_hash', { ascending: true }).limit(FCM_BATCH), 'stale pending');
        if (!data.length) break;
        // The same conditions again on the write: a row whose result landed in between is no longer pending and is left alone.
        const res = await db.from('push_campaign_sends').update({ status: UNCONFIRMED, error_code: 'stale_pending', updated_at: now.toISOString() })
            .eq('campaign_id', campaignId).eq('status', 'pending').lt('created_at', cutoff).in('token_hash', data.map((r) => r.token_hash)).select('token_hash');
        if (res.error) throw Object.assign(new Error('stale pending update failed'), { code: res.error.code || null });
        out.resolved += (res.data || []).length;
        if (!(res.data || []).length) break;
    }
    out.unconfirmed = before.unconfirmed + out.resolved;
    log(`Push campaign ${campaignId}: ${out.resolved} stale pending rows (claimed more than ${age} h ago) set to unconfirmed; ${out.unconfirmed} unconfirmed in total`);
    return out;
}

let ticking = false;

/**
 * One idempotent tick (call it from an external scheduler). Sends at most one slice of one wave.
 * Returns { skipped } when it did nothing, else a summary without any token or address.
 */
export async function runTick({ db, messaging, config, now = new Date(), report = () => {}, log = console.log }) {
    if (!config.enabled) return { skipped: 'disabled' };
    if (config.killed) return { skipped: 'killed' };
    if (!config.campaignId) return { skipped: 'no_campaign' };
    if (ticking) return { skipped: 'busy' };
    ticking = true;
    try {
        return await tick({ db, messaging, config, now, report, log });
    } finally {
        ticking = false;
    }
}

async function tick({ db, messaging, config, now, report, log }) {
    const id = config.campaignId;
    const { data: found } = must(await db.from('push_campaigns').select('*').eq('id', id).limit(1), 'campaign');
    const campaign = found[0];
    if (!campaign) return { skipped: 'campaign_missing' };
    if (!['approved', 'running'].includes(campaign.status)) return { skipped: 'not_approved' };
    if (!validText(campaign.texts?.en)) return { skipped: 'no_text' };
    if (!DEEP_LINKS.has(campaign.deep_link)) return { skipped: 'bad_deep_link' };

    const rows = await loadSendRows(db, id);
    const stop = async (reason, detail) => {
        await setCampaign(db, id, { status: 'stopped', stopped_at: now.toISOString(), stop_reason: reason });
        report('push_campaign', new Error(`campaign stopped: ${reason}`), { campaign: id, detail });
        log(`Push campaign ${id} stopped: ${reason} (${detail})`);
        return { stopped: reason, detail };
    };
    const before = evaluateHealth(rows, config);
    if (before.stop) return { ...(await stop(before.stop.reason, before.stop.detail)), sent: 0 };

    const { count: sentTodayRaw } = must(await db.from('push_campaign_sends').select('token_hash', { count: 'exact' })
        .eq('arm', 'campaign').gte('created_at', utcDayStart(now).toISOString()).limit(1), 'daily count');
    const room = config.dailyCap - (sentTodayRaw ?? 0);
    if (room <= 0) return { skipped: 'daily_cap_reached' };

    const sizes = [config.wave1, config.wave2, Infinity];
    const assigned = new Set(rows.map((r) => r.token_hash));
    const assignedInstalls = await assignedInstallIds(db, assigned);
    let wave = Math.max(1, ...rows.map((r) => r.wave || 0));
    // Devices a person resolved to `unconfirmed` stay assigned (never selected or sent again) but do not fill the wave: the wave
    // gets fresh devices instead, which is how a canary that was lost to a crash is replaced by one that can be judged.
    const countInWave = (w) => rows.filter((r) => r.wave === w && r.status !== UNCONFIRMED).length;
    let audience;
    for (;;) {
        const inWave = countInWave(wave);
        audience = await selectAudience({ db, config, wave, now, assigned, assignedInstalls });
        if (inWave < sizes[wave - 1] && audience.candidates.length > 0) break;
        // This wave is full, or nobody is left for it.
        if (wave >= 3) {
            if (rows.length === 0) return { skipped: 'audience_empty' };
            await setCampaignIfLive(db, id, { status: 'done', last_tick_at: now.toISOString() });
            return { skipped: 'audience_exhausted' };
        }
        // Waves 2 and 3 need a wave 1 that really went out: with no canary there is nothing to judge them by.
        if (!rows.some((r) => r.wave === 1)) return { skipped: 'audience_empty' };
        if (rows.length > 0) {
            const lastAt = Math.max(...rows.map((r) => Date.parse(r.created_at)));
            if (now.getTime() - lastAt < config.soakHours * 3600e3) return { skipped: 'wave_soaking' };
        }
        wave++;
    }
    const inWave = countInWave(wave);
    const capacity = sizes[wave - 1] - inWave;

    // A new wave starts only if the wave before it was healthy (the in-wave checks need 30 to 50 sends, a canary has fewer).
    if (wave >= 2 && inWave === 0) {
        const gate = waveGate(rows, config, wave);
        if (gate.skip) return { skipped: gate.skip };
        if (gate.stop) return { ...(await stop(gate.stop.reason, gate.stop.detail)), sent: 0 };
        const codes = {};
        for (const r of rows) if (r.status === 'failed' && r.error_code) codes[r.error_code] = (codes[r.error_code] || 0) + 1;
        log(`Push campaign ${id} starting wave ${wave}; error codes so far: ${JSON.stringify(codes)}`);
    }

    // Slice: up to `capacity` devices, of which at most `room` are real sends.
    const slice = [];
    let sends = 0;
    for (const c of audience.candidates) {
        if (slice.length >= capacity) break;
        if (!c.holdout && sends >= room) break;
        slice.push(c);
        if (!c.holdout) sends++;
    }

    const summary = { wave, holdout: 0, sent: 0, failed: 0, cleaned: 0, errorCodes: {}, stopped: null, resultWriteFailed: false };
    const created = now.toISOString();
    const known = [...rows];
    // Conditional: an owner pause (status draft) that landed since the status was read must not be overwritten.
    if (!await setCampaignIfLive(db, id, { status: 'running', started_at: campaign.started_at || created, current_wave: wave, last_tick_at: created })) return { skipped: 'not_approved' };

    for (const part of chunks(slice, FCM_BATCH)) {
        // Pause and stop take effect between chunks too: a tick can run through a whole day's cap.
        if (!await campaignIsLive(db, id)) { summary.stopped = 'paused'; break; }
        const logRows = part.map((c) => ({
            campaign_id: id, wave, arm: c.holdout ? 'holdout' : 'campaign', token_hash: c.hash, status: c.holdout ? 'holdout' : 'pending',
            error_code: null, freshness: c.freshness, language: c.language || null, created_at: created, updated_at: created,
        }));
        // Claim first. Only rows this call inserted may be sent to: a repeated tick finds them already there.
        const claim = await db.from('push_campaign_sends').upsert(logRows, { onConflict: 'campaign_id,token_hash', ignoreDuplicates: true }).select('token_hash');
        if (claim.error) {
            summary.stopped = 'log_write_failed';
            report('push_campaign', new Error('send log not writable; nothing sent'), { code: claim.error.code || null });
            break;
        }
        const claimed = new Set((claim.data || []).map((r) => r.token_hash));
        const mine = part.filter((c) => claimed.has(c.hash));
        summary.holdout += mine.filter((c) => c.holdout).length;
        mine.forEach((c) => known.push({ wave, arm: c.holdout ? 'holdout' : 'campaign', status: c.holdout ? 'holdout' : 'pending', freshness: c.freshness, error_code: null, token_hash: c.hash, created_at: created }));

        const results = new Map(); // hash -> error code | null
        const byText = new Map();
        for (const c of mine.filter((m) => !m.holdout)) {
            const key = validText(campaign.texts[c.language]) ? c.language : 'en';
            if (!byText.has(key)) byText.set(key, []);
            byText.get(key).push(c);
        }
        for (const [lang, group] of byText) {
            try {
                const res = await messaging().sendEachForMulticast(buildMessage(campaign, campaign.texts[lang], group.map((g) => g.token)));
                group.forEach((g, i) => results.set(g.hash, res.responses?.[i]?.success ? null : (res.responses?.[i]?.error?.code || 'unknown')));
            } catch (err) {
                const code = err?.code || 'send_threw';
                group.forEach((g) => results.set(g.hash, code));
            }
        }

        const resultRows = [];
        const dead = [];
        for (const c of mine.filter((m) => !m.holdout)) {
            const code = results.get(c.hash);
            const status = code ? 'failed' : 'sent';
            if (code) {
                summary.failed++;
                summary.errorCodes[code] = (summary.errorCodes[code] || 0) + 1;
                if (classifyError(code) === 'stale') dead.push(c.token);
            } else summary.sent++;
            resultRows.push({ campaign_id: id, wave, arm: 'campaign', token_hash: c.hash, status, error_code: code || null, freshness: c.freshness, language: c.language || null, created_at: created, updated_at: now.toISOString() });
            const row = known.find((k) => k.token_hash === c.hash);
            if (row) { row.status = status; row.error_code = code || null; }
        }
        let resultError = null;
        if (resultRows.length) resultError = (await db.from('push_campaign_sends').upsert(resultRows, { onConflict: 'campaign_id,token_hash' })).error;
        summary.cleaned += await deactivateTokens(db, dead);
        if (resultError) {
            // The messages went out but their outcome was not recorded: the rows stay pending (never re-sent, never judged).
            summary.resultWriteFailed = true;
            report('push_campaign', new Error('send result not writable; rows stay pending'), { code: resultError.code || null });
            break;
        }

        const health = evaluateHealth(known, config);
        if (health.stop) {
            summary.stopped = health.stop.reason;
            await stop(health.stop.reason, health.stop.detail);
            break;
        }
    }

    if (summary.stopped === 'log_write_failed') return summary;
    await refreshOutcomes({ db, campaignId: id, now });
    log(`Push campaign ${id} wave ${wave}: ${summary.sent} sent, ${summary.failed} failed, ${summary.holdout} held out, ${summary.cleaned} dead tokens deactivated`);
    return summary;
}

/**
 * Asks FCM, in validate-only mode (nothing is delivered, no notification text is involved), which of the active Android
 * tokens older than `olderThanDays` are dead, and with `deactivate` sets exactly those inactive. A token's `last_used` is
 * when the app last registered it, not whether it still works, so age alone proves nothing: this measures the audience that
 * is really reachable. Transient or unexpected answers change nothing.
 */
export async function validateTokens({ db, messaging, now = new Date(), olderThanDays = 30, limit = 2000, deactivate = false }) {
    const cutoff = new Date(now.getTime() - olderThanDays * DAY_MS).toISOString();
    const { data } = must(await db.from('user_notification_tokens').select('fcm_token')
        .eq('platform', 'android').eq('is_active', true).lt('last_used', cutoff)
        .order('last_used', { ascending: false }).limit(limit), 'token');
    const tokens = [...new Set(data.map((r) => r.fcm_token).filter(Boolean))];
    const out = { checked: tokens.length, live: 0, dead: 0, other: 0, deactivated: 0, deactivate };
    const dead = [];
    for (const part of chunks(tokens, FCM_BATCH)) {
        try {
            const res = await messaging().sendEachForMulticast({ tokens: part, data: { type: 'validate' } }, true);
            part.forEach((token, i) => {
                const r = res.responses?.[i];
                if (r?.success) out.live++;
                else if (r && classifyError(r.error?.code) === 'stale') { out.dead++; dead.push(token); }
                else out.other++;
            });
        } catch {
            out.other += part.length;
        }
    }
    if (deactivate && dead.length) out.deactivated = await deactivateTokens(db, dead);
    return out;
}
