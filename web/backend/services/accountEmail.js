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

/** Lowercased emails the identity owns ([] when none can be shown). */
export async function accountEmailsOf(identity, getDb, now = Date.now) {
    if (!identity || typeof identity.uid !== 'string' || !identity.uid) return [];
    const raw = identity.raw || {};
    if (typeof raw.email === 'string' && raw.email.includes('@')) return [raw.email.trim().toLowerCase()];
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
