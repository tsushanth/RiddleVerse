import { pinnedProblems } from './pinned.js';

// Settings for the update-nudge email campaign. Everything is OFF unless UPDATE_NUDGE_ENABLED=true, and nothing here
// starts a timer: a send only ever happens from an explicit operator command (scripts/updateNudge.mjs).
const truthy = (v) => ['true', '1', 'yes'].includes(String(v || '').trim().toLowerCase());
const int = (v, fallback, min, max) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};

export const PLAY_PACKAGE = 'com.kreativekoala.riddleverse';
/** The owner's ramp: the most one wave may send. Wave 1 is 100, wave 2 is 500, wave 3 is 2,000, every later wave is 5,000. */
export const RAMP = Object.freeze([100, 500, 2000, 5000]);
export const FIRST_WAVE_MAX = RAMP[0];
export const WAVE_MAX = RAMP[RAMP.length - 1];
export const waveCap = (wave) => RAMP[Math.min(wave, RAMP.length) - 1];
/** At most this many requests a second go to the provider (Resend's default limit) unless a higher documented limit is set. */
export const PROVIDER_RPS_DEFAULT = 2;
const PACING_MARGIN_MS = 100;
/** A next wave needs at least this share of the previous wave's mails to have a delivery, bounce or complaint event. */
export const MIN_DELIVERED_SHARE = 0.5;
/** Stop when more than this share of sent mails bounce. The environment can only make it stricter. */
export const MAX_BOUNCE_RATE = 0.02;
export const HOLDOUT_DEFAULT_PERCENT = 10;
export const RESEND_DAYS = 30;

const KEY_ID = /^[a-z0-9]{1,8}$/;

/** "k1:secret,k0:secret" -> [{ id, secret }]; anything malformed is reported as a problem and left out. */
function parsePrevious(text) {
    const previous = [];
    const problems = [];
    for (const part of String(text || '').split(',').map((x) => x.trim()).filter(Boolean)) {
        const i = part.indexOf(':');
        const id = i > 0 ? part.slice(0, i) : '';
        const secret = i > 0 ? part.slice(i + 1) : '';
        if (!KEY_ID.test(id) || secret.length < 32) problems.push('UPDATE_NUDGE_PREVIOUS_SECRETS has an entry that is not "id:secret" with a 32+ character secret');
        else if (previous.some((p) => p.id === id)) problems.push('UPDATE_NUDGE_PREVIOUS_SECRETS repeats a key id');
        else previous.push({ id, secret });
    }
    return { previous, problems };
}

export function nudgeConfig(env = process.env) {
    const strictest = Number.parseFloat(env.UPDATE_NUDGE_MAX_BOUNCE_RATE);
    const share = Number.parseFloat(env.UPDATE_NUDGE_MIN_DELIVERED_SHARE);
    const rps = Number.parseFloat(env.UPDATE_NUDGE_PROVIDER_RPS);
    const limitNote = String(env.UPDATE_NUDGE_PROVIDER_LIMIT_NOTE || '').trim();
    // faster than the provider's default limit only when a note says where the higher limit is documented
    const providerRps = Number.isFinite(rps) && rps > 0 ? (limitNote.length >= 10 ? rps : Math.min(rps, PROVIDER_RPS_DEFAULT)) : PROVIDER_RPS_DEFAULT;
    const keyId = KEY_ID.test(env.UPDATE_NUDGE_KEY_ID || '') ? env.UPDATE_NUDGE_KEY_ID : 'k1';
    const prev = parsePrevious(env.UPDATE_NUDGE_PREVIOUS_SECRETS);
    const keyProblems = [...prev.problems];
    if (env.UPDATE_NUDGE_KEY_ID && !KEY_ID.test(env.UPDATE_NUDGE_KEY_ID)) keyProblems.push('UPDATE_NUDGE_KEY_ID is not 1 to 8 lower-case letters or digits');
    if (prev.previous.some((p) => p.id === keyId)) keyProblems.push('UPDATE_NUDGE_PREVIOUS_SECRETS uses the current key id');
    return {
        enabled: truthy(env.UPDATE_NUDGE_ENABLED),
        /** Kill switch: while set, nothing is sent, links stay up so unsubscribing keeps working. */
        killed: truthy(env.UPDATE_NUDGE_KILL),
        campaignId: String(env.UPDATE_NUDGE_CAMPAIGN || 'update_nudge_1').trim().toLowerCase(),
        targetBuild: int(env.UPDATE_NUDGE_TARGET_BUILD, 0, 0, 100000),
        targetReleasedAt: env.UPDATE_NUDGE_TARGET_RELEASED_AT || null,
        secret: env.UPDATE_NUDGE_SECRET || null,
        keyId,
        previousKeys: prev.previous,
        keyProblems,
        publicBase: String(env.UPDATE_NUDGE_PUBLIC_BASE || 'https://puzzleverseai.com').trim().toLowerCase().replace(/\/+$/, ''),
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
        /** Delivery events are expected within this time of a wave; the next wave waits at least this long. */
        deliveryWaitHours: int(env.UPDATE_NUDGE_DELIVERY_WAIT_HOURS, 24, 1, 24 * 14),
        minDeliveredShare: Number.isFinite(share) ? Math.min(Math.max(share, MIN_DELIVERED_SHARE), 1) : MIN_DELIVERED_SHARE,
        fallbackFile: env.UPDATE_NUDGE_FALLBACK_FILE || './update-nudge-unconfirmed.jsonl',
        requestTimeoutMs: int(env.UPDATE_NUDGE_REQUEST_TIMEOUT_MS, 15000, 1000, 60000),
        providerRps,
        batchSize: int(env.UPDATE_NUDGE_BATCH_SIZE, 20, 1, 100),
        batchPauseMs: int(env.UPDATE_NUDGE_BATCH_PAUSE_MS, 30000, 0, 600000),
        /** Pause after each mail: never faster than the provider's rate limit allows (plus a margin for request time). */
        sendDelayMs: Math.max(int(env.UPDATE_NUDGE_SEND_DELAY_MS, 0, 0, 10000), Math.ceil(1000 / providerRps) + PACING_MARGIN_MS),
    };
}

/** The provider signs webhooks with a base64 key (optionally prefixed whsec_). */
const webhookSecretOk = (secret) => Boolean(secret) && Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64').length >= 16;

/** Problems that make a real send impossible; empty when the campaign is fully configured. */
export function sendProblems(config) {
    const out = [];
    if (!config.enabled) out.push('UPDATE_NUDGE_ENABLED is not true');
    if (config.killed) out.push('kill switch is set');
    if (!/^[a-z0-9_-]{3,40}$/.test(config.campaignId)) out.push('campaign id is invalid');
    if (!config.secret || config.secret.length < 32) out.push('UPDATE_NUDGE_SECRET is missing or short');
    out.push(...(config.keyProblems || []));
    if (!config.targetBuild) out.push('UPDATE_NUDGE_TARGET_BUILD is not set');
    if (!config.from) out.push('UPDATE_NUDGE_FROM is not set');
    if (!config.postalAddress) out.push('UPDATE_NUDGE_POSTAL_ADDRESS is not set');
    if (!config.approvedFingerprint) out.push('no approved text fingerprint');
    if (!config.resendApiKey) out.push('UPDATE_NUDGE_RESEND_API_KEY is not set');
    if (!webhookSecretOk(config.webhookSecret)) out.push('UPDATE_NUDGE_WEBHOOK_SECRET is not set (the webhook is what stops a bad send)');
    out.push(...pinnedProblems(config));
    return out;
}
