// One-off re-engagement push to Android players active in the last N days (owner decision D7, 2026-12-18: push before the
// email list). Pure helpers; scripts/reengagePush.js does the I/O.
//
// Audience: active Android rows in user_notification_tokens whose token was registered/refreshed in the window OR whose
// account shows play in the window (puzzle_events, analytics_events, puzzle_progress, leaderboard, game_plays), minus anyone
// who turned off daily notifications, puzzle reminders or marketing notifications. One send per distinct token.
// iOS is left out: APNs is not set up on the Firebase project (iOS tokens answer messaging/third-party-auth-error).

import crypto from 'node:crypto';

export const ANDROID_CHANNEL_ID = 'puzzle_notifications'; // created by the app (MyApplication.kt)
export const MAX_TITLE = 65;
export const MAX_BODY = 240;

/** Hash of the exact texts and push id. A real send must quote it, so only the text that was approved can go out. */
export function textsHash(spec) {
    const canon = JSON.stringify({ pushId: spec.pushId, texts: Object.fromEntries(Object.keys(spec.texts).sort().map((k) => [k, spec.texts[k]])) });
    return crypto.createHash('sha256').update(canon).digest('hex').slice(0, 12);
}

/** Throws on a spec that must not be sent. */
export function validateSpec(spec) {
    if (!spec || !/^[a-z0-9_]{1,40}$/.test(spec.pushId || '')) throw new Error('pushId must be [a-z0-9_], at most 40 characters');
    if (!spec.texts?.en) throw new Error('an English text is required (devices without a language get English)');
    for (const [lang, t] of Object.entries(spec.texts)) {
        if (!t?.title || !t?.body) throw new Error(`${lang}: title and body are required`);
        if (t.title.length > MAX_TITLE) throw new Error(`${lang}: title over ${MAX_TITLE} characters`);
        if (t.body.length > MAX_BODY) throw new Error(`${lang}: body over ${MAX_BODY} characters`);
    }
    return spec;
}

/** 'pt-BR' / 'pt_br' -> 'pt'; null/'' -> 'en'; a language with no text -> 'en'. */
export function textLanguage(lang, texts) {
    const base = String(lang || '').toLowerCase().split(/[-_]/)[0];
    return base && texts[base] ? base : 'en';
}

/**
 * rows: token rows { fcm_token, platform, is_active, last_used, language, user_email, user_id, firebase_uid }
 * activeUserIds: Set of uids that played in the window. optedOutEmails: Set of lower-cased emails.
 * -> [{ token, lang, reason: 'token_recent' | 'played' }], one per distinct token.
 */
export function selectAudience({ rows, activeUserIds, optedOutEmails, since }) {
    const seen = new Set();
    const out = [];
    const sinceMs = new Date(since).getTime();
    for (const r of rows || []) {
        if (!r?.is_active || r.platform !== 'android') continue;
        const token = typeof r.fcm_token === 'string' ? r.fcm_token.trim() : '';
        if (!token || seen.has(token)) continue;
        if (r.user_email && optedOutEmails.has(String(r.user_email).toLowerCase())) continue;
        const recent = r.last_used && new Date(r.last_used).getTime() >= sinceMs;
        const uid = r.firebase_uid || r.user_id;
        const played = uid && activeUserIds.has(String(uid));
        if (!recent && !played) continue;
        seen.add(token);
        out.push({ token, lang: r.language || null, reason: recent ? 'token_recent' : 'played' });
    }
    return out;
}

/** The FCM message for one language group (tokens added by the sender). */
export function buildMessage(spec, text) {
    return {
        notification: { title: text.title, body: text.body },
        // The app has no handler for this type: it shows the notification and a tap opens the app (MainActivity).
        data: { type: 'reengage', push_id: spec.pushId },
        android: { priority: 'normal', ttl: 24 * 3600 * 1000, collapseKey: spec.pushId, notification: { channelId: ANDROID_CHANNEL_ID, tag: spec.pushId } },
    };
}

/** Groups the audience by the language whose text it gets. -> Map(lang -> [token]) */
export function groupByText(audience, texts) {
    const groups = new Map();
    for (const a of audience) {
        const lang = textLanguage(a.lang, texts);
        if (!groups.has(lang)) groups.set(lang, []);
        groups.get(lang).push(a.token);
    }
    return groups;
}
