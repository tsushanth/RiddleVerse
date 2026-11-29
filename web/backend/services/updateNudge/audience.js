// Who may get the update-nudge email. Reads only. Works from the push-token table (address, Android or iOS, account id,
// last use), the campaign ledger and the suppression list. Counts carry no personal data; the candidate list (with
// addresses) stays in memory and is never logged or stored.
import { emailHashes, normalizeEmail, isHoldout } from './tokens.js';
import { RESEND_DAYS } from './config.js';

const PAGE = 1000;
const DAY_MS = 24 * 3600 * 1000;
const ADDRESS = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
// Accounts that Google's pre-launch testers sign in with.
const TEST_ACCOUNT = /@cloudtestlabaccounts\.com$|\.\d{5}@gmail\.com$/;

const COUNT = { count: 'exact' };
const MAX_READS = 3;

function failed(what, code, message) {
    return Object.assign(new Error(`${what} ${message}`), { code });
}

/**
 * Every row of a query, completely or not at all. `build(from, to)` returns the page query and must ask for an exact count
 * (`select(cols, { count: 'exact' })`) and a stable order. The next page starts where the rows actually stopped, so a server
 * that answers fewer rows than asked is fine; the rows read must equal the count or the read aborts. A list that changes
 * while it is read is read again, a few times, then aborts.
 */
export async function allRows(build, what) {
    for (let attempt = 1; attempt <= MAX_READS; attempt++) {
        const out = [];
        let total = null;
        let moved = false;
        for (;;) {
            const res = await build(out.length, out.length + PAGE - 1);
            if (res.error) throw failed(what, res.error.code || null, 'query failed');
            if (!Number.isInteger(res.count)) throw failed(what, 'count_missing', 'query returned no row count');
            if (total === null) total = res.count;
            else if (res.count !== total) { moved = true; break; }
            const rows = res.data || [];
            out.push(...rows);
            if (out.length >= total) break;
            if (rows.length === 0) throw failed(what, 'incomplete', 'query ended before its row count');
        }
        if (moved) continue;
        if (out.length !== total) throw failed(what, 'incomplete', 'rows read differ from the row count');
        return out;
    }
    throw failed(what, 'unstable', 'list changed while it was being read');
}

const q = (db, table, cols) => db.from(table).select(cols, COUNT);

export async function planAudience({ db, keys, config, now = new Date() }) {
    const cols = ['user_email', 'user_id', 'firebase_uid', 'last_used', 'platform', 'is_active', config.versionColumn].filter(Boolean).join(',');
    const rows = await allRows((a, b) => q(db, 'user_notification_tokens', cols).eq('is_active', true).order('id', { ascending: true }).range(a, b), 'token');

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
    const iosEver = await allRows((a, b) => q(db, 'user_notification_tokens', 'user_email').eq('platform', 'ios').order('id', { ascending: true }).range(a, b), 'ios token');
    for (const r of iosEver) {
        const p = people.get(normalizeEmail(r.user_email));
        if (p) p.ios = true;
    }

    const hashes = async (build, what) => new Set((await allRows(build, what)).map((r) => r.email_hash));
    const suppressed = await hashes((a, b) => q(db, 'update_nudge_suppressions', 'email_hash').order('email_hash', { ascending: true }).range(a, b), 'suppression');
    const optedOut = new Set((await allRows((a, b) => q(db, 'user_notification_preferences', 'user_email').eq('marketing_notifications', false).order('user_email', { ascending: true }).range(a, b), 'preference')).map((r) => normalizeEmail(r.user_email)));

    // Contacted in the last 30 days: a mail that has a send time, or one that may have gone out and has none yet (sending, failed).
    const since = new Date(now.getTime() - RESEND_DAYS * DAY_MS).toISOString();
    // the same hash can be in several campaigns, so the order must include the campaign to be total
    const ledger = (cols2) => q(db, 'update_nudge_ledger', cols2).eq('arm', 'send').order('email_hash', { ascending: true }).order('campaign_id', { ascending: true });
    const recent = await hashes((a, b) => ledger('email_hash').gte('sent_at', since).range(a, b), 'recent ledger');
    for (const h of await hashes((a, b) => ledger('email_hash').is('sent_at', null).gte('created_at', since).range(a, b), 'unsent ledger')) recent.add(h);
    // Bounced or complained in any campaign, at any time: never again.
    const permanent = await hashes((a, b) => q(db, 'update_nudge_ledger', 'email_hash').in('state', ['bounced', 'complained']).order('email_hash', { ascending: true }).order('campaign_id', { ascending: true }).range(a, b), 'past bounce ledger');
    const inCampaign = await hashes((a, b) => q(db, 'update_nudge_ledger', 'email_hash').eq('campaign_id', config.campaignId).order('email_hash', { ascending: true }).range(a, b), 'campaign ledger');

    const counts = { tokenRows: rows.length, androidEmails: 0, invalidOrTest: 0, alsoIos: 0, noAccountId: 0, onTargetBuild: 0, suppressed: 0, permanentlyExcluded: 0, marketingOptedOut: 0, emailedRecently: 0, inThisCampaign: 0, eligible: 0, holdout: 0, sendArm: 0 };
    const candidates = [];
    const matches = (set, list) => list.some((x) => set.has(x));
    for (const p of people.values()) {
        if (!p.android) continue;
        counts.androidEmails++;
        if (!ADDRESS.test(p.email) || TEST_ACCOUNT.test(p.email)) { counts.invalidOrTest++; continue; }
        if (p.ios) { counts.alsoIos++; continue; }
        if (!p.uid) { counts.noAccountId++; continue; }
        if (config.targetBuild && p.version !== null && p.version >= config.targetBuild) { counts.onTargetBuild++; continue; }
        // the hash under every listed key: a rotated secret must not make anyone eligible again
        const all = emailHashes(p.email, keys).map((x) => x.hash);
        const hash = all[0];
        if (matches(suppressed, all)) { counts.suppressed++; continue; }
        if (matches(permanent, all)) { counts.permanentlyExcluded++; continue; }
        if (optedOut.has(p.email)) { counts.marketingOptedOut++; continue; }
        if (matches(recent, all)) { counts.emailedRecently++; continue; }
        if (matches(inCampaign, all)) { counts.inThisCampaign++; continue; }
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
