// Puzzle monitoring: event validation, rate limiting, and admin aggregation (pure, testable).
import { parseDeviceTags, settleDeviceTags } from './deviceTags.js';

export const NEW_WAVE_TYPES = [
    'sudoku', 'binarygrid', 'cagemath', 'signgrid', 'tilemerge', 'slidetiles', 'lightflip',
    'safesweep', 'disctower', 'wordguess', 'wordladder', 'letterballoons', 'wordhive',
    'codecracker', 'pixellogic', 'tubetint', 'piecepack', 'crateshift', 'conduit',
];
const NEW_WAVE = new Set(NEW_WAVE_TYPES);

// Public /play page measurement (web only, anonymous): puzzle_type = game slug. No new columns:
// difficulty (enum, start/complete only), duration_ms only on complete, session_id is a random per-page-load id.
// web_play_telegram = a click on a "Play in Telegram" button (puzzle_type = the game slug, or 'index' / 'welcome' for the pages
// without a game; channel = the surface label, which is also the /start payload suffix the bot records).
export const WEB_PLAY_EVENT_TYPES = new Set(['web_play_view', 'web_play_start', 'web_play_complete', 'web_play_cta', 'web_play_telegram']);
export const WEB_PLAY_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
// Sharing and channel events (Android and web): who shared what through which channel, how deep links and the Telegram promos
// perform. `channel` is a short [a-z0-9_] label (telegram, whatsapp, other, banner, result, settings, ...). share_open, the
// server-side "someone opened a shared link" event, is written by the server itself and is NOT accepted from clients.
// Push telemetry (Android only, app level): push_received (a push reached the running app) and push_opened (the player tapped
// it). `channel` carries the campaign id, the same short slug the send log uses; nothing else the client sends is stored.
export const PUSH_EVENT_TYPES = new Set(['push_received', 'push_opened']);
export const CHANNEL_EVENT_TYPES = new Set(['share_sent', 'deeplink_open', 'telegram_cta', ...PUSH_EVENT_TYPES]);
const APP_SCOPED_CHANNEL_TYPES = new Set(['deeplink_open', 'telegram_cta', ...PUSH_EVENT_TYPES]); // may use the reserved puzzle_type 'app'
// Tutorial / rules screens (Android): tutorial_shown when one opens, tutorial_dismissed when it closes. `channel` = where it
// opened (start, daily, in_game, help) on tutorial_shown, and how it closed (done, skip) on tutorial_dismissed;
// duration_ms on tutorial_dismissed = time it was open.
// ai_solve_video_opened (Android 210): "Watch AI solve it" tapped; channel = where (tutorial or help).
export const TUTORIAL_EVENT_TYPES = new Set(['tutorial_shown', 'tutorial_dismissed', 'ai_solve_video_opened']);
export const EVENT_TYPES = new Set(['start', 'complete', 'fail', 'abandon', 'hint', 'undo', 'error', 'funnel', 'app_open', 'daily_solved', ...WEB_PLAY_EVENT_TYPES, ...CHANNEL_EVENT_TYPES, ...TUTORIAL_EVENT_TYPES]);
const CHANNEL_RE = /^[a-z0-9_]{1,24}$/;
// Install-funnel events (no puzzle): puzzle_type is the fixed placeholder 'app'; they carry funnelStep / daysSinceInstall only.
// 'daily_solved' = one row per solved daily puzzle: days_since_install + score (= streak length after the solve).
export const FUNNEL_EVENT_TYPES = new Set(['funnel', 'app_open', 'daily_solved']);
export const APP_PUZZLE_TYPE = 'app';
export const PAGE_SURFACES = new Set(['index', 'daily', 'welcome']);
export const FUNNEL_STEPS = new Set([
    'first_open', 'welcome_shown', 'auth_started', 'auth_done', 'guest_started',
    'onboarding_done', 'home_shown', 'first_puzzle_started', 'first_puzzle_completed',
    // Retention steps (once per install, reported by Android >= the retention release).
    'daily_completed', 'streak_3', 'streak_7', 'reminder_enabled',
    'notif_permission_granted', 'notif_permission_denied', 'welcome_back_shown',
    'supporter_offer_shown', 'supporter_purchased',
    // Optional Play in-app update prompt (Android, flag off by default).
    'update_prompt_shown', 'update_accepted', 'update_completed',
]);
export const MAX_DAYS_SINCE_INSTALL = 3650;
export const PLATFORMS = new Set(['android', 'web']);
const PUZZLE_RE = /^[a-z0-9_]{1,40}$/;
const DAY = 24 * 3600 * 1000;
const INT_MAX = 2147483647;

const str = (v, max) => (typeof v === 'string' && v.length > 0 ? v.slice(0, max) : null);
function int(v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    const n = Math.trunc(v);
    return n < 0 || n > INT_MAX ? null : n;
}

/** Returns { installId, platform, appVersion, testLab, events:[row fragments] } or null when malformed. */
export function validatePayload(body, now = Date.now()) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const installId = typeof body.installId === 'string' ? body.installId : '';
    if (installId.length < 1 || installId.length > 64) return null;
    if (!PLATFORMS.has(body.platform)) return null;
    if (!Array.isArray(body.events) || body.events.length < 1 || body.events.length > 50) return null;
    const events = [];
    for (const e of body.events) {
        if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
        if (!EVENT_TYPES.has(e.type)) return null;
        if (typeof e.puzzleType !== 'string' || !PUZZLE_RE.test(e.puzzleType)) return null;
        const isFunnel = FUNNEL_EVENT_TYPES.has(e.type);
        const isWebPlay = WEB_PLAY_EVENT_TYPES.has(e.type);
        if (isWebPlay && body.platform !== 'web') return null;
        let funnelStep = null;
        let daysSinceInstall = null;
        let streakScore = null;
        if (isFunnel) {
            if (e.puzzleType !== APP_PUZZLE_TYPE) return null;
            if (e.type === 'funnel') {
                if (typeof e.funnelStep !== 'string' || !FUNNEL_STEPS.has(e.funnelStep)) return null;
                funnelStep = e.funnelStep;
            } else {
                daysSinceInstall = int(e.daysSinceInstall);
                if (daysSinceInstall == null || daysSinceInstall > MAX_DAYS_SINCE_INSTALL) return null;
                if (e.type === 'daily_solved') streakScore = Math.min(int(e.score) ?? 0, 100000);
            }
        } else if (e.puzzleType === APP_PUZZLE_TYPE && !APP_SCOPED_CHANNEL_TYPES.has(e.type)) {
            return null; // 'app' is reserved for funnel events; keep it out of puzzle stats
        }
        const isChannel = CHANNEL_EVENT_TYPES.has(e.type);
        if (PUSH_EVENT_TYPES.has(e.type) && (e.puzzleType !== APP_PUZZLE_TYPE || body.platform !== 'android')) return null;
        if (isChannel && e.type === 'telegram_cta' && e.puzzleType !== APP_PUZZLE_TYPE) return null;
        let eventTs = null;
        if (typeof e.ts === 'number' && Number.isFinite(e.ts)) {
            eventTs = new Date(Math.min(Math.max(e.ts, now - DAY), now + DAY)).toISOString();
        }
        if (isChannel) {
            events.push({
                event_ts: eventTs, event_type: e.type, puzzle_type: e.puzzleType, difficulty: null,
                session_id: str(e.sessionId, 64), duration_ms: null, score: null, moves: null, hints_used: null, mistakes: null, error_message: null,
                channel: typeof e.channel === 'string' && CHANNEL_RE.test(e.channel) ? e.channel : null,
            });
            continue;
        }
        if (isWebPlay) {
            // Whitelist only: nothing else the client sends is copied into the row.
            events.push({
                ...(e.type === 'web_play_telegram' ? { channel: typeof e.channel === 'string' && CHANNEL_RE.test(e.channel) ? e.channel : null } : {}),
                event_ts: eventTs,
                event_type: e.type,
                puzzle_type: e.puzzleType,
                difficulty: (e.type === 'web_play_start' || e.type === 'web_play_complete') && WEB_PLAY_DIFFICULTIES.has(e.difficulty) ? e.difficulty : null,
                session_id: str(e.sessionId, 64),
                duration_ms: e.type === 'web_play_complete' ? int(e.durationMs) : null,
                score: null, moves: null, hints_used: null, mistakes: null, error_message: null,
            });
            continue;
        }
        events.push(isFunnel ? {
            event_ts: eventTs,
            event_type: e.type,
            puzzle_type: APP_PUZZLE_TYPE,
            difficulty: null, session_id: null, duration_ms: null, score: streakScore, moves: null,
            hints_used: null, mistakes: null, error_message: null,
            // Only set the keys that apply, so rows for other event types never reference columns that may not exist yet.
            ...(funnelStep ? { funnel_step: funnelStep } : {}),
            ...(daysSinceInstall != null ? { days_since_install: daysSinceInstall } : {}),
        } : {
            // is_daily (20261223120000): only when the client says, so older clients never reference the column.
            ...(typeof e.isDaily === 'boolean' ? { is_daily: e.isDaily } : {}),
            ...(TUTORIAL_EVENT_TYPES.has(e.type) ? { channel: typeof e.channel === 'string' && CHANNEL_RE.test(e.channel) ? e.channel : null } : {}),
            event_ts: eventTs,
            event_type: e.type,
            puzzle_type: e.puzzleType,
            difficulty: str(e.difficulty, 20),
            session_id: str(e.sessionId, 64),
            duration_ms: int(e.durationMs),
            score: int(e.score),
            moves: int(e.moves),
            hints_used: int(e.hintsUsed),
            mistakes: int(e.mistakes),
            error_message: str(e.errorMessage, 300),
        });
    }
    // Device fields for robot filtering (20261225120000): top level of the body (whole batch) and/or on each event (wins).
    // Optional and lenient: a bad value is dropped, never a 400. Only keys that came are set, so older rows stay null.
    const testLab = body.testLab === true;
    const batchTags = parseDeviceTags(body);
    body.events.forEach((raw, i) => {
        Object.assign(events[i], settleDeviceTags(batchTags, parseDeviceTags(raw), { testLab: testLab && body.platform === 'android' }));
    });
    return { installId, platform: body.platform, appVersion: str(body.appVersion, 32), testLab, events };
}

/** In-memory sliding-window limiter (single Fly machine scale; resets on restart). */
export function createLimiter({ now = () => Date.now(), maxKeys = 50000 } = {}) {
    const hits = new Map(); // key -> [{t, n}]
    return {
        /** Consume n units for key; false (and nothing consumed) if it would exceed limit in windowMs. */
        take(key, n, limit, windowMs) {
            const t = now();
            let arr = (hits.get(key) || []).filter((h) => t - h.t < windowMs);
            const used = arr.reduce((s, h) => s + h.n, 0);
            if (used + n > limit) { hits.set(key, arr); return false; }
            arr.push({ t, n });
            hits.set(key, arr);
            if (hits.size > maxKeys) {
                for (const [k, v] of hits) { if (!v.length || t - v[v.length - 1].t > 3600e3) hits.delete(k); }
            }
            return true;
        },
        size: () => hits.size,
    };
}

export const IP_LIMIT = { limit: 60, windowMs: 60e3 };
export const INSTALL_LIMIT = { limit: 300, windowMs: 3600e3 };

export function toRows(v, userId, traffic = null) {
    return v.events.map((e) => ({
        // Only set when known, so inserts keep working before the traffic column exists.
        ...(traffic ? { traffic } : {}),
        // Android says whether it runs on a test device (Firebase Test Lab / Play pre-launch robot, test harness, monkey).
        ...(v.platform === 'android' ? { is_test_device: v.testLab === true } : {}),
        // web_play_* rows are anonymous by design: never attach the signed-in uid.
        user_id: e.event_type && WEB_PLAY_EVENT_TYPES.has(e.event_type) ? null : (userId || null),
        install_id: v.installId,
        platform: v.platform,
        app_version: v.appVersion,
        ...e,
    }));
}

const rate = (num, den) => (den > 0 ? num / den : null);

/** Turn the puzzle_monitoring_summary RPC payload into the admin response. */
export function buildAdminPuzzles(raw, { days, platform }, now = Date.now()) {
    // 'app' rows are install-funnel events, not a puzzle; index / daily / welcome are page surfaces (server page hits, Telegram button clicks).
    const rows = new Map((raw?.puzzles || []).filter((p) => p.puzzleType !== APP_PUZZLE_TYPE && !PAGE_SURFACES.has(p.puzzleType)).map((p) => [p.puzzleType, p]));
    for (const t of NEW_WAVE_TYPES) if (!rows.has(t)) rows.set(t, { puzzleType: t });
    const byPuzzle = [...rows.values()].map((p) => {
        const starts = Number(p.starts) || 0, completes = Number(p.completes) || 0;
        const errors = Number(p.errors) || 0, hints = Number(p.hints) || 0;
        return {
            puzzleType: p.puzzleType,
            isNewWave: NEW_WAVE.has(p.puzzleType),
            starts, completes,
            fails: Number(p.fails) || 0,
            abandons: Number(p.abandons) || 0,
            hints, errors,
            completionRate: rate(completes, starts),
            medianDurationMs: p.medianDurationMs == null ? null : Math.round(Number(p.medianDurationMs)),
            avgHintsPerPlay: rate(hints, starts),
            errorRate: rate(errors, starts),
            platforms: { android: Number(p.android) || 0, web: Number(p.web) || 0 },
            lastSeen: p.lastSeen || null,
        };
    }).sort((a, b) => b.starts - a.starts || a.puzzleType.localeCompare(b.puzzleType));
    const sum = (k) => byPuzzle.reduce((s, p) => s + p[k], 0);
    return {
        generatedAt: new Date(now).toISOString(),
        days, platform,
        totals: {
            starts: sum('starts'), completes: sum('completes'), fails: sum('fails'),
            abandons: sum('abandons'), errors: sum('errors'),
            activeInstalls: Number(raw?.activeInstalls) || 0,
        },
        byPuzzle,
        daily: raw?.daily || [],
        topErrors: raw?.topErrors || [],
        alerts: computeAlerts(byPuzzle, days, platform),
    };
}

export function computeAlerts(byPuzzle, days = 7, platform = 'all') {
    const alerts = [];
    for (const p of byPuzzle) {
        if (p.starts >= 20) {
            if (p.errorRate != null && p.errorRate > 0.05) {
                alerts.push({ severity: 'critical', puzzleType: p.puzzleType, message: `Error rate ${(p.errorRate * 100).toFixed(1)}% (${p.errors} errors / ${p.starts} starts)` });
            }
            if (p.completionRate != null && p.completionRate < 0.2) {
                alerts.push({ severity: 'warning', puzzleType: p.puzzleType, message: `Completion rate ${(p.completionRate * 100).toFixed(1)}% (${p.completes} / ${p.starts} starts)` });
            }
        }
        // "0 starts in 7 days" is only meaningful when the window covers 7 days.
        if (p.isNewWave && p.starts === 0 && days >= 7) {
            alerts.push({ severity: 'info', puzzleType: p.puzzleType, message: `No starts in the last ${days} days${platform === 'all' ? '' : ` on ${platform}`}` });
        }
    }
    const order = { critical: 0, warning: 1, info: 2 };
    return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
}
