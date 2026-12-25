// POST /api/leaderboard/update-score (the web app), kept free of heavy imports so it is unit tested directly.
import { clampScoreDelta } from '../utils/scoreBounds.js';
import { verifyToken } from '../auth/verifyIdentity.js';

// Update user score (web app). Token-only: the user id comes from the verified Firebase or Supabase token, never from
// the body, and the name from the account (display name, else first name, else "Player"); an email is never stored.
// `score` is the amount just earned (clamped per call), added to the stored total.
// The Android app posts to the older POST /update-score (scoring.routes.js), which is unchanged.
export const DEFAULT_PLAYER_NAME = 'Player';

/** Display name, else first name, else "Player". Never an email address and never the old placeholder "web-user". */
export function leaderboardNameFor(raw) {
    const r = raw || {};
    const meta = r.user_metadata || {};
    const usable = (v) => {
        if (typeof v !== 'string') return null;
        const t = v.trim().replace(/\s+/g, ' ').slice(0, 60);
        if (!t || t.includes('@') || t.toLowerCase() === 'web-user') return null;
        return t;
    };
    const display = usable(r.name) || usable(meta.full_name) || usable(meta.name) || usable(r.display_name);
    if (display) return display;
    const first = usable(r.given_name) || usable(meta.given_name) || usable(meta.first_name);
    return first || DEFAULT_PLAYER_NAME;
}

export function createUpdateScoreHandler({ getDb = async () => (await import('../config/database.js')).supabase, verify = verifyToken } = {}) {
    return async (req, res) => {
        const header = req.headers?.authorization;
        const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
        if (!token) return res.status(401).json({ error: 'Sign in required' });
        let identity;
        try {
            identity = await verify(token);
        } catch {
            return res.status(401).json({ error: 'Invalid or expired token' });
        }
        const userId = identity && typeof identity.uid === 'string' ? identity.uid : '';
        if (!userId) return res.status(401).json({ error: 'Invalid or expired token' });

        const rawScore = req.body?.score;
        const score = clampScoreDelta(rawScore);
        if (score === null) return res.status(400).json({ error: 'Invalid request' });
        const name = leaderboardNameFor(identity.raw);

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
                .upsert({ user_id: userId, name, score: newTotalScore, last_updated: new Date().toISOString() });
            if (upsertError) throw upsertError;

            res.json({ previousScore, addedScore: score, newTotal: newTotalScore });
        } catch (error) {
            console.error('Error updating score:', error?.message);
            res.status(500).json({ error: 'Failed to update score' });
        }
    };
}

