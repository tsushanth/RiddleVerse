// Settings for the update-nudge email campaign. Everything is OFF unless UPDATE_NUDGE_ENABLED=true, and nothing here
// starts a timer: a send only ever happens from an explicit operator command (scripts/updateNudge.js).
const truthy = (v) => ['true', '1', 'yes'].includes(String(v || '').trim().toLowerCase());
const int = (v, fallback, min, max) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};

export const PLAY_PACKAGE = 'com.kreativekoala.riddleverse';
/** The first wave is never larger than this, whatever is asked for. */
export const FIRST_WAVE_MAX = 100;
export const WAVE_MAX = 5000;
/** Stop when more than this share of sent mails bounce. The environment can only make it stricter. */
export const MAX_BOUNCE_RATE = 0.02;
export const HOLDOUT_DEFAULT_PERCENT = 10;
export const RESEND_DAYS = 30;

export function nudgeConfig(env = process.env) {
    const strictest = Number.parseFloat(env.UPDATE_NUDGE_MAX_BOUNCE_RATE);
    return {
        enabled: truthy(env.UPDATE_NUDGE_ENABLED),
        /** Kill switch: while set, nothing is sent, links stay up so unsubscribing keeps working. */
        killed: truthy(env.UPDATE_NUDGE_KILL),
        campaignId: String(env.UPDATE_NUDGE_CAMPAIGN || 'update_nudge_1').trim().toLowerCase(),
        targetBuild: int(env.UPDATE_NUDGE_TARGET_BUILD, 0, 0, 100000),
        targetReleasedAt: env.UPDATE_NUDGE_TARGET_RELEASED_AT || null,
        secret: env.UPDATE_NUDGE_SECRET || null,
        publicBase: String(env.UPDATE_NUDGE_PUBLIC_BASE || 'https://puzzleverseai.com').replace(/\/+$/, ''),
        from: env.UPDATE_NUDGE_FROM || null,
        replyTo: env.UPDATE_NUDGE_REPLY_TO || null,
        postalAddress: env.UPDATE_NUDGE_POSTAL_ADDRESS || null,
        approvedFingerprint: env.UPDATE_NUDGE_APPROVED_FINGERPRINT || null,
        resendApiKey: env.UPDATE_NUDGE_RESEND_API_KEY || null,
        webhookSecret: env.UPDATE_NUDGE_WEBHOOK_SECRET || null,
        versionColumn: /^[a-z_]{1,40}$/.test(env.UPDATE_NUDGE_VERSION_COLUMN || '') ? env.UPDATE_NUDGE_VERSION_COLUMN : null,
        holdoutPercent: int(env.UPDATE_NUDGE_HOLDOUT_PERCENT, HOLDOUT_DEFAULT_PERCENT, HOLDOUT_DEFAULT_PERCENT, 50),
        maxBounceRate: Number.isFinite(strictest) && strictest > 0 ? Math.min(strictest, MAX_BOUNCE_RATE) : MAX_BOUNCE_RATE,
        settleHours: int(env.UPDATE_NUDGE_SETTLE_HOURS, 24, 24, 24 * 14),
        batchSize: int(env.UPDATE_NUDGE_BATCH_SIZE, 20, 1, 100),
        batchPauseMs: int(env.UPDATE_NUDGE_BATCH_PAUSE_MS, 30000, 0, 600000),
        sendDelayMs: int(env.UPDATE_NUDGE_SEND_DELAY_MS, 250, 0, 10000),
    };
}

/** Problems that make a real send impossible; empty when the campaign is fully configured. */
export function sendProblems(config) {
    const out = [];
    if (!config.enabled) out.push('UPDATE_NUDGE_ENABLED is not true');
    if (config.killed) out.push('kill switch is set');
    if (!/^[a-z0-9_-]{3,40}$/.test(config.campaignId)) out.push('campaign id is invalid');
    if (!config.secret || config.secret.length < 32) out.push('UPDATE_NUDGE_SECRET is missing or short');
    if (!config.targetBuild) out.push('UPDATE_NUDGE_TARGET_BUILD is not set');
    if (!config.from) out.push('UPDATE_NUDGE_FROM is not set');
    if (!config.postalAddress) out.push('UPDATE_NUDGE_POSTAL_ADDRESS is not set');
    if (!config.approvedFingerprint) out.push('no approved text fingerprint');
    return out;
}
