// Who may get the update-nudge email. Reads only. Works from the push-token table (address, Android or iOS, account id,
// last use), the campaign ledger and the suppression list. Counts carry no personal data; the candidate list (with
// addresses) stays in memory and is never logged or stored.
import { emailHash, normalizeEmail, isHoldout } from './tokens.js';
import { RESEND_DAYS } from './config.js';

const PAGE = 1000;
const DAY_MS = 24 * 3600 * 1000;
const ADDRESS = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
// Accounts that Google's pre-launch testers sign in with.
const TEST_ACCOUNT = /@cloudtestlabaccounts\.com$|\.\d{5}@gmail\.com$/;

function must({ data, error }, what) {
    if (error) throw Object.assign(new Error(`${what} query failed`), { code: error.code || null });
    return data || [];
}

/** Every row of a query, one page at a time. `build(from, to)` returns the page query. */
export async function allRows(build, what) {
    const out = [];
    for (let from = 0; ; from += PAGE) {
        const rows = must(await build(from, from + PAGE - 1), what);
        out.push(...rows);
        if (rows.length < PAGE) return out;
    }
}

export async function planAudience({ db, keys, config, now = new Date() }) {
    const cols = ['user_email', 'user_id', 'firebase_uid', 'last_used', 'platform', 'is_active', config.versionColumn].filter(Boolean).join(',');
    const rows = await allRows((a, b) => db.from('user_notification_tokens').select(cols).eq('is_active', true).order('id', { ascending: true }).range(a, b), 'token');

    const people = new Map();
    for (const r of rows) {
        const email = normalizeEmail(r.user_email);
        if (!email) continue;
        const p = people.get(email) || { email, android: false, ios: false, uid: null, lastUsed: null, version: null };
        if (r.platform === 'ios') p.ios = true;
        if (r.platform === 'android') {
            p.android = true;
            p.uid = p.uid || r.firebase_uid || r.user_id || null;
            if (r.last_used && (!p.lastUsed || r.last_used > p.lastUsed)) p.lastUsed = r.last_used;
            const v = config.versionColumn ? Number(r[config.versionColumn]) : NaN;
            if (Number.isFinite(v) && (p.version === null || v > p.version)) p.version = v;
        }
        people.set(email, p);
    }

    // Anyone who ever registered an iOS device is never emailed, even if that token is no longer active.
    const iosEver = await allRows((a, b) => db.from('user_notification_tokens').select('user_email').eq('platform', 'ios').order('id', { ascending: true }).range(a, b), 'ios token');
    for (const r of iosEver) {
        const p = people.get(normalizeEmail(r.user_email));
        if (p) p.ios = true;
    }

    const suppressed = new Set((await allRows((a, b) => db.from('update_nudge_suppressions').select('email_hash').order('email_hash', { ascending: true }).range(a, b), 'suppression')).map((r) => r.email_hash));
    const optedOut = new Set(must(await db.from('user_notification_preferences').select('user_email').eq('marketing_notifications', false).limit(PAGE), 'preference').map((r) => normalizeEmail(r.user_email)));
    const since = new Date(now.getTime() - RESEND_DAYS * DAY_MS).toISOString();
    const recent = new Set((await allRows((a, b) => db.from('update_nudge_ledger').select('email_hash').gte('sent_at', since).order('email_hash', { ascending: true }).range(a, b), 'recent ledger')).map((r) => r.email_hash));
    const inCampaign = new Set((await allRows((a, b) => db.from('update_nudge_ledger').select('email_hash').eq('campaign_id', config.campaignId).order('email_hash', { ascending: true }).range(a, b), 'campaign ledger')).map((r) => r.email_hash));

    const counts = { tokenRows: rows.length, androidEmails: 0, invalidOrTest: 0, alsoIos: 0, noAccountId: 0, onTargetBuild: 0, suppressed: 0, marketingOptedOut: 0, emailedRecently: 0, inThisCampaign: 0, eligible: 0, holdout: 0, sendArm: 0 };
    const candidates = [];
    for (const p of people.values()) {
        if (!p.android) continue;
        counts.androidEmails++;
        if (!ADDRESS.test(p.email) || TEST_ACCOUNT.test(p.email)) { counts.invalidOrTest++; continue; }
        if (p.ios) { counts.alsoIos++; continue; }
        if (!p.uid) { counts.noAccountId++; continue; }
        if (config.targetBuild && p.version !== null && p.version >= config.targetBuild) { counts.onTargetBuild++; continue; }
        const hash = emailHash(p.email, keys);
        if (suppressed.has(hash)) { counts.suppressed++; continue; }
        if (optedOut.has(p.email)) { counts.marketingOptedOut++; continue; }
        if (recent.has(hash)) { counts.emailedRecently++; continue; }
        if (inCampaign.has(hash)) { counts.inThisCampaign++; continue; }
        candidates.push({ email: p.email, hash, uid: p.uid, lastUsed: p.lastUsed || '' });
    }
    // Most recently active first (best chance of a live address), then by hash so the order is the same on every run.
    candidates.sort((a, b) => (a.lastUsed < b.lastUsed ? 1 : a.lastUsed > b.lastUsed ? -1 : a.hash < b.hash ? -1 : 1));
    counts.eligible = candidates.length;
    return { counts, candidates };
}

/** Counts only. Before the Firebase check: accounts whose address Firebase does not confirm are dropped at send time. */
export async function dryRun({ db, keys, config, now = new Date() }) {
    const { counts, candidates } = await planAudience({ db, keys, config, now });
    counts.holdout = candidates.filter((p) => isHoldout(config.campaignId, p.hash, config.holdoutPercent)).length;
    counts.sendArm = counts.eligible - counts.holdout;
    return { counts };
}

/** Keeps only people whose Firebase account exists, is enabled, has this exact address and has verified it. */
export async function verifyCandidates(auth, people) {
    const ok = [];
    for (let i = 0; i < people.length; i += 100) {
        const group = people.slice(i, i + 100);
        const { users } = await auth.getUsers(group.map((p) => ({ uid: p.uid })));
        const byUid = new Map(users.map((u) => [u.uid, u]));
        for (const p of group) {
            const u = byUid.get(p.uid);
            if (u && !u.disabled && u.emailVerified === true && normalizeEmail(u.email) === p.email) ok.push(p);
        }
    }
    return ok;
}
