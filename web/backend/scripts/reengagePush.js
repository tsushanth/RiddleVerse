// Re-engagement push to Android players active in the last 90 days. Never prints a token, an email or a secret.
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY and FIREBASE_SERVICE_ACCOUNT_KEY (run it on the Fly machine:
//   flyctl ssh console -a quiz-web-frontend -C "node /backend/scripts/reengagePush.js ...").
//
//   (no flags)                       dry run: audience counts by language and reason. No Firebase call, no write.
//   --validate                       dry run plus FCM validate-only (dryRun=true: nothing is delivered) to count live tokens.
//   --test-email <email> [--max 3]   REAL send of the text, only to that account's active Android tokens refreshed in the window.
//   --send-all --approved <hash>     REAL send to the whole audience. <hash> is printed by the dry run and changes with any
//                                    edit to the texts, so only the approved wording can go out. Dead tokens are deactivated.
// Options: --days 90, --texts <path> (default scripts/reengage-push-texts.json).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validateSpec, textsHash, selectAudience, groupByText, buildMessage, textLanguage } from '../services/reengagePush.js';
import { sendEachInBatches, deactivateTokens } from '../services/fcmBatch.js';

const HARD_CAP = 2000;
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };

const days = Math.min(Math.max(parseInt(opt('--days', '90'), 10) || 90, 1), 365);
const spec = validateSpec(JSON.parse(fs.readFileSync(opt('--texts', path.join(here, 'reengage-push-texts.json')), 'utf8')));
const hash = textsHash(spec);
const since = new Date(Date.now() - days * 86400_000).toISOString();
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 10);

const { supabase: db } = await import('../config/database.js');

async function pageAll(build) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
        const { data, error } = await build().range(from, from + 999);
        if (error) throw new Error(`read failed: ${error.message}`);
        rows.push(...(data || []));
        if (!data || data.length < 1000) return rows;
    }
}

async function activeUserIds() {
    const sources = [
        ['puzzle_events', 'user_id', 'ts'], ['analytics_events', 'user_id', 'created_at'], ['puzzle_progress', 'user_id', 'updated_at'],
        ['leaderboard', 'user_id', 'last_updated'], ['game_plays', 'player_id', 'played_at'],
    ];
    const ids = new Set();
    for (const [table, col, at] of sources) {
        const rows = await pageAll(() => db.from(table).select(col).gte(at, since).not(col, 'is', null).order(at, { ascending: true }));
        rows.forEach((r) => ids.add(String(r[col])));
    }
    return ids;
}

async function optedOut() {
    const rows = await pageAll(() => db.from('user_notification_preferences').select('user_email, daily_notifications, puzzle_reminders, marketing_notifications').order('id'));
    return new Set(rows.filter((r) => r.daily_notifications === false || r.puzzle_reminders === false || r.marketing_notifications === false)
        .map((r) => String(r.user_email || '').toLowerCase()).filter(Boolean));
}

const tokenRows = () => pageAll(() => db.from('user_notification_tokens')
    .select('id, fcm_token, platform, is_active, last_used, language, user_email, user_id, firebase_uid')
    .eq('is_active', true).eq('platform', 'android').order('id'));

async function messaging() {
    const { admin } = await import('../config/firebaseAdmin.js');
    if (!admin.apps.length) throw new Error('Firebase Admin is not initialised (FIREBASE_SERVICE_ACCOUNT_KEY missing?)');
    return admin.messaging();
}

function counts(audience) {
    const byLang = {}, byReason = {};
    for (const a of audience) {
        const l = textLanguage(a.lang, spec.texts);
        byLang[l] = (byLang[l] || 0) + 1;
        byReason[a.reason] = (byReason[a.reason] || 0) + 1;
    }
    return { byTextLanguage: byLang, byReason };
}

const rows = await tokenRows();

if (flag('--test-email')) {
    const email = String(opt('--test-email', '')).toLowerCase();
    const max = Math.min(parseInt(opt('--max', '3'), 10) || 3, 5);
    const mine = rows.filter((r) => String(r.user_email || '').toLowerCase() === email && r.last_used && new Date(r.last_used) >= new Date(since))
        .sort((a, b) => String(b.last_used).localeCompare(String(a.last_used))).slice(0, max);
    if (!mine.length) { console.log(JSON.stringify({ mode: 'test', sent: 0, reason: 'no active Android token for that account in the window' })); process.exit(0); }
    const m = await messaging();
    const results = [];
    for (const r of mine) {
        const text = spec.texts[textLanguage(r.language, spec.texts)];
        const res = await sendEachInBatches(m, buildMessage(spec, text), [r.fcm_token]);
        results.push({ row: r.id, token: tokenHash(r.fcm_token), lastUsed: r.last_used, lang: textLanguage(r.language, spec.texts), ok: res.successCount === 1, errors: res.errorCodes });
    }
    console.log(JSON.stringify({ mode: 'test', pushId: spec.pushId, textsHash: hash, results }, null, 2));
    process.exit(0);
}

const audience = selectAudience({ rows, activeUserIds: await activeUserIds(), optedOutEmails: await optedOut(), since });
const summary = { mode: 'dry_run', pushId: spec.pushId, textsHash: hash, windowDays: days, since, activeAndroidTokenRows: rows.length, audience: audience.length, ...counts(audience) };

if (flag('--send-all')) {
    if (opt('--approved', '') !== hash) { console.error(`Refused: --approved must equal the texts hash ${hash} of the approved wording.`); process.exit(2); }
    if (audience.length > HARD_CAP) { console.error(`Refused: audience ${audience.length} is over the cap ${HARD_CAP}.`); process.exit(2); }
    const m = await messaging();
    const out = { ...summary, mode: 'send', sent: 0, failed: 0, errorCodes: {}, deactivated: 0 };
    const dead = [];
    for (const [lang, tokens] of groupByText(audience, spec.texts)) {
        const res = await sendEachInBatches(m, buildMessage(spec, spec.texts[lang]), tokens);
        out.sent += res.successCount; out.failed += res.failureCount; dead.push(...res.deadTokens);
        for (const [c, n] of Object.entries(res.errorCodes)) out.errorCodes[c] = (out.errorCodes[c] || 0) + n;
    }
    out.deactivated = await deactivateTokens(db, dead);
    await db.from('notification_logs').insert({ notification_type: spec.pushId, title: spec.texts.en.title, body: spec.texts.en.body, success: out.sent > 0,
        sent_at: new Date().toISOString(), data: { audience: audience.length, texts_hash: hash }, fcm_response: { sent: out.sent, failed: out.failed, error_codes: out.errorCodes, deactivated: out.deactivated } });
    console.log(JSON.stringify(out, null, 2));
    process.exit(0);
}

if (flag('--validate')) {
    const m = await messaging();
    const v = { live: 0, dead: 0, other: 0, liveByTextLanguage: {}, liveByReason: {}, otherCodes: {} };
    const tokens = audience.map((a) => a.token);
    const res = [];
    for (let i = 0; i < tokens.length; i += 500) {
        const part = tokens.slice(i, i + 500);
        const r = await m.sendEachForMulticast({ tokens: part, data: { type: 'validate' } }, true); // validate only: nothing is delivered
        r.responses.forEach((x, k) => res.push([audience[i + k], x]));
    }
    for (const [a, x] of res) {
        const code = x.success ? null : x.error?.code;
        if (x.success) {
            v.live++;
            const l = textLanguage(a.lang, spec.texts);
            v.liveByTextLanguage[l] = (v.liveByTextLanguage[l] || 0) + 1;
            v.liveByReason[a.reason] = (v.liveByReason[a.reason] || 0) + 1;
        } else if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') v.dead++;
        else { v.other++; v.otherCodes[code || 'unknown'] = (v.otherCodes[code || 'unknown'] || 0) + 1; }
    }
    summary.validation = v;
}

console.log(JSON.stringify(summary, null, 2));
process.exit(0);
