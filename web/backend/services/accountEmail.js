// The account emails a verified identity owns, used where Android leaderboard rows are keyed by email (user_id = email).
//
// Most tokens carry the email (Firebase Google sign-in, Supabase JWTs). Email sign-in on Android goes through the Supabase
// bridge (routes/authLink.routes.js), which signs the app into Firebase with a custom token: that Firebase ID token has the
// canonical uid (e.g. sb_<supabase id>) and no email claim. Its email is on the Supabase user(s) linked to that uid in
// auth_identity_map, and counts only once confirmed. Never throws: a failed lookup just means "no email".
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

export function __clearAccountEmailCache() {
    cache.clear();
}

/**
 * The token's own email, lowercased, only when the identity provider vouches for it: Firebase `email_verified`, or a confirmed
 * Supabase address. An unverified address proves nothing about who owns that inbox, so it never claims an email-keyed row
 * (same rule as middleware/callerIdentity.js). '' otherwise.
 */
export function vouchedEmail(identity) {
    const raw = identity?.raw || {};
    if (typeof raw.email !== 'string' || !raw.email.includes('@')) return '';
    const vouched = identity.provider === 'supabase' ? Boolean(raw.email_confirmed_at || raw.confirmed_at) : raw.email_verified === true;
    return vouched ? raw.email.trim().toLowerCase() : '';
}

/** True when the token carries an email its provider has not verified (the account must confirm it first). */
export function hasUnverifiedEmail(identity) {
    const raw = identity?.raw || {};
    return typeof raw.email === 'string' && raw.email.includes('@') && !vouchedEmail(identity);
}

/** Lowercased, verified emails the identity owns ([] when none can be shown). */
export async function accountEmailsOf(identity, getDb, now = Date.now) {
    if (!identity || typeof identity.uid !== 'string' || !identity.uid) return [];
    const raw = identity.raw || {};
    if (typeof raw.email === 'string' && raw.email.includes('@')) {
        const email = vouchedEmail(identity);
        return email ? [email] : [];
    }
    if (identity.provider !== 'firebase') return [];

    const hit = cache.get(identity.uid);
    if (hit && hit.exp > now()) return hit.emails;
    try {
        const db = await getDb();
        const { data, error } = await db.from('auth_identity_map').select('supabase_user_id').eq('canonical_uid', identity.uid).limit(5);
        if (error || !Array.isArray(data)) return [];
        const emails = [];
        for (const row of data) {
            if (!row?.supabase_user_id || typeof db.auth?.admin?.getUserById !== 'function') continue;
            const { data: got } = await db.auth.admin.getUserById(row.supabase_user_id);
            const u = got?.user;
            if (u && typeof u.email === 'string' && u.email.includes('@') && (u.email_confirmed_at || u.confirmed_at)) {
                emails.push(u.email.trim().toLowerCase());
            }
        }
        if (cache.size > 5000) cache.clear();
        if (emails.length) cache.set(identity.uid, { emails, exp: now() + CACHE_MS });
        return emails;
    } catch {
        return [];
    }
}
