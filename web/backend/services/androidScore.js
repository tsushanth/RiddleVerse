// POST /update-score (the Android app; scoring.routes.js). Kept free of heavy imports so it is unit tested directly.
//
// Body: { userId, name, score }. The app keys its leaderboard row by the account email (userId = email).
// From 215 the app sends `Authorization: Bearer <Firebase ID token or Supabase JWT>`; the token must belong to the account
// whose email (or uid) is the body's userId, otherwise 403. Older builds send no token: during the transition window they are
// still accepted, logged and counted (rv_rate_counters scope 'score:tokenless', one row per UTC day), and after it they get
// 401. A token that is present but invalid is always 401.
import { clampScoreDelta } from '../utils/scoreBounds.js';
import { verifyToken } from '../auth/verifyIdentity.js';
import { accountEmailsOf, hasUnverifiedEmail, vouchedEmail } from './accountEmail.js';

// Last moment a tokenless request is accepted. 215 ships 2026-12-26; this leaves ~9 weeks for old installs to update.
export const TOKENLESS_ALLOWED_UNTIL = '2027-03-01T00:00:00Z';

export const tokenlessStats = { total: 0, since: new Date().toISOString() };

/** True while tokenless requests are still accepted. */
export function tokenlessAllowed(nowMs = Date.now(), until = TOKENLESS_ALLOWED_UNTIL) {
    return nowMs < Date.parse(until);
}

/** True when the verified identity owns the row key `userId` (its email, any case, or its uid). */
export function identityOwnsRow(identity, userId) {
    if (!identity || typeof userId !== 'string' || !userId.trim()) return false;
    const key = userId.trim();
    if (typeof identity.uid === 'string' && identity.uid === key) return true;
    const email = vouchedEmail(identity); // an unverified address never claims an email row
    return Boolean(email) && email === key.toLowerCase();
}

function bearer(req) {
    const header = req.headers?.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
    return header.slice(7).trim() || null;
}

const dayStart = (ms) => new Date(Math.floor(ms / 86_400_000) * 86_400_000).toISOString();

export function createAndroidUpdateScoreHandler({
    getDb = async () => (await import('../config/database.js')).supabase,
    verify = verifyToken,
    now = Date.now,
    until = TOKENLESS_ALLOWED_UNTIL,
    log = console.log,
} = {}) {
    return async (req, res) => {
        const { userId, name, score: rawScore } = req.body || {};
        const score = clampScoreDelta(rawScore);
        if (!userId || !name || score === null) return res.status(400).json({ error: 'Invalid request' });

        const token = bearer(req);
        if (token) {
            let identity;
            try {
                identity = await verify(token);
            } catch {
                return res.status(401).json({ error: 'Invalid or expired token' });
            }
            let owns = identityOwnsRow(identity, userId);
            if (!owns && typeof userId === 'string' && userId.includes('@')) {
                // Email sign-in sessions (Firebase custom token) carry no email claim: check the linked Supabase account's.
                const emails = await accountEmailsOf(identity, getDb, now);
                owns = emails.includes(userId.trim().toLowerCase());
            }
            if (!owns) {
                const unverified = hasUnverifiedEmail(identity) && identity.raw.email.trim().toLowerCase() === userId.trim().toLowerCase();
                return res.status(403).json(unverified
                    ? { error: 'email_unverified' } // the account must confirm its email once before its score counts
                    : { error: 'Token does not match userId' });
            }
        } else {
            const t = now();
            if (!tokenlessAllowed(t, until)) return res.status(401).json({ error: 'Sign in required' });
            tokenlessStats.total += 1;
            log(JSON.stringify({ evt: 'update_score_tokenless', total: tokenlessStats.total, ua: String(req.get?.('User-Agent') || '').slice(0, 80) }));
            try {
                const db = await getDb();
                db.rpc?.('rv_rate_take', { p_scope: 'score:tokenless', p_key: 'all', p_window_start: dayStart(t), p_cost: 1, p_limit: 1e9 })
                    ?.then?.(() => {}, () => {});
            } catch { /* the counter never blocks a score */ }
        }

        try {
            const db = await getDb();
            const { data: existing, error: fetchError } = await db
                .from('leaderboard')
                .select('score')
                .eq('user_id', userId)
                .maybeSingle();
            if (fetchError) throw fetchError;

            const previousScore = existing?.score || 0;
            const newTotalScore = previousScore + score;
            const { error: upsertError } = await db
                .from('leaderboard')
                .upsert({ user_id: userId, name, score: newTotalScore, last_updated: new Date(now()).toISOString() });
            if (upsertError) throw upsertError;

            res.json({
                message: existing
                    ? `Score added. Previous: ${previousScore}, Added: ${score}, New total: ${newTotalScore}`
                    : `New score recorded: ${score}`,
                previousScore,
                addedScore: score,
                newTotal: newTotalScore,
            });
        } catch (error) {
            console.error('Error updating score:', error?.message);
            res.status(500).json({ error: 'Failed to update score' });
        }
    };
}
