// POST /api/auth/link-supabase
// Lazy-migration hook: a client signed in with BOTH Firebase and Supabase proves
// possession of both tokens; we record supabase_user_id -> canonical (Firebase) uid.
//   Authorization: Bearer <FIREBASE ID token>
//   Body: { supabaseAccessToken: "<Supabase access token>" }
import express from 'express';
import rateLimit from 'express-rate-limit';
import { rateLimitKey } from '../services/clientAddress.js';
import {
    IdentityError, serviceClient, verifyFirebaseToken, verifySupabaseToken, forgetMapping, __getDeps,
} from '../auth/verifyIdentity.js';

const router = express.Router();
const limiter = rateLimit({ keyGenerator: rateLimitKey, windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false });

function fail(res, status, error) {
    return res.status(status).json({ success: false, error });
}

router.post('/link-supabase', limiter, async (req, res) => {
    const header = req.headers.authorization || '';
    const supabaseToken = req.body?.supabaseAccessToken;
    if (!header.startsWith('Bearer ') || !header.slice(7).trim()) return fail(res, 401, 'Missing authorization token');
    if (typeof supabaseToken !== 'string' || !supabaseToken) return fail(res, 400, 'supabaseAccessToken is required');

    let firebaseIdentity;
    try {
        firebaseIdentity = await verifyFirebaseToken(header.slice(7).trim());
    } catch {
        return fail(res, 401, 'Invalid or expired token');
    }
    let sbUser;
    try {
        sbUser = await verifySupabaseToken(supabaseToken);
    } catch (e) {
        if (e instanceof IdentityError && e.code === 'not_configured') return fail(res, 503, e.message);
        return fail(res, 401, 'Invalid or expired Supabase token');
    }

    const canonicalUid = firebaseIdentity.uid;
    const provider = sbUser.app_metadata?.provider || null;
    let db;
    try {
        db = __getDeps().getServiceClient();
    } catch (e) {
        return fail(res, e.status || 503, e.message);
    }

    try {
        const byUser = await db.from('auth_identity_map').select('supabase_user_id, canonical_uid').eq('supabase_user_id', sbUser.id).maybeSingle();
        if (byUser.error) throw byUser.error;
        if (byUser.data) {
            if (byUser.data.canonical_uid === canonicalUid) return res.json({ success: true, canonicalUid, alreadyLinked: true });
            return fail(res, 409, 'Supabase account is already linked to a different user');
        }
        const byUid = await db.from('auth_identity_map').select('supabase_user_id').eq('canonical_uid', canonicalUid).maybeSingle();
        if (byUid.error) throw byUid.error;
        if (byUid.data) return fail(res, 409, 'User is already linked to a different Supabase account');

        const ins = await db.from('auth_identity_map').insert({
            supabase_user_id: sbUser.id, canonical_uid: canonicalUid, firebase_uid: canonicalUid, provider,
        });
        if (ins.error) {
            if (ins.error.code === '23505') {
                // Lost a race: re-read and treat as idempotent only if it is the same pair.
                const again = await db.from('auth_identity_map').select('canonical_uid').eq('supabase_user_id', sbUser.id).maybeSingle();
                if (again.data?.canonical_uid === canonicalUid) return res.json({ success: true, canonicalUid, alreadyLinked: true });
                return fail(res, 409, 'Link conflict');
            }
            throw ins.error;
        }
        forgetMapping(sbUser.id);
        return res.status(201).json({ success: true, canonicalUid, alreadyLinked: false });
    } catch (e) {
        console.error('[link-supabase] failed:', e?.message);
        return fail(res, 500, 'Link failed');
    }
});

// POST /api/auth/supabase-exchange
//   Authorization: Bearer <Supabase access token>   (body ignored)
// Returns a Firebase custom token for the canonical uid so clients keep using
// FirebaseAuth.currentUser.uid unchanged. Existing mappings are honoured as-is
// (including legacy Firebase uids). An unmapped user is resolved by
// resolveNewUserUid: a Google sign-in whose Google-verified email belongs to an
// existing Firebase Google account gets THAT uid (progress carries over); every
// other new user gets a NEW uid `sb_<uuid>`. Email/password users are never
// merged by email (Supabase autoconfirms addresses, so they prove nothing).
// Never touches user data, never re-keys.
//
// When Firebase Admin is unavailable an existing mapping still answers with
// { firebaseCustomToken: null, canonicalUid } so a client whose Firebase is down
// can run on its Supabase session; an unmapped user then gets 503 (never forked
// onto an sb_ uid just because the email lookup could not run).
const exchangeLimiter = rateLimit({ keyGenerator: rateLimitKey, windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The verified Google email of a Supabase user, or null. Only a Google identity counts: Google vouches for the
 * address (email_verified), unlike Supabase email/password sign-ups which are autoconfirmed without proof.
 */
export function googleVerifiedEmail(sbUser) {
    const identities = Array.isArray(sbUser?.identities) ? sbUser.identities : [];
    const google = identities.find((i) => i?.provider === 'google');
    if (!google) return null;
    const data = google.identity_data || {};
    const email = typeof data.email === 'string' ? data.email : sbUser.email;
    const verified = data.email_verified === true || data.email_verified === 'true';
    if (!verified || typeof email !== 'string' || !email.includes('@')) return null;
    if (typeof sbUser.email === 'string' && sbUser.email.toLowerCase() !== email.toLowerCase()) return null;
    return email.trim().toLowerCase();
}

/** A Firebase user whose ownership of its email is proven: a Google provider on the account, or a verified address. */
export function firebaseOwnsEmail(fbUser, email) {
    if (!fbUser || typeof fbUser.uid !== 'string' || !fbUser.uid) return false;
    if (typeof fbUser.email !== 'string' || fbUser.email.toLowerCase() !== email) return false;
    const providers = Array.isArray(fbUser.providerData) ? fbUser.providerData.map((p) => p?.providerId) : [];
    return providers.includes('google.com') || fbUser.emailVerified === true;
}

/**
 * Decides the canonical uid for a Supabase user with no mapping yet.
 * Returns { uid, provider, firebaseUid } or throws { status, error } for the caller to send.
 */
export async function resolveNewUserUid({ sbUser, sbId, fbAuth, db }) {
    const email = googleVerifiedEmail(sbUser);
    if (email) {
        if (!fbAuth || typeof fbAuth.getUserByEmail !== 'function') throw { status: 503, error: 'auth_bridge_unavailable' };
        let fbUser = null;
        try {
            fbUser = await fbAuth.getUserByEmail(email);
        } catch (e) {
            if (e?.code !== 'auth/user-not-found') throw { status: 503, error: 'auth_bridge_unavailable' };
        }
        if (firebaseOwnsEmail(fbUser, email)) {
            const taken = await db.from('auth_identity_map').select('supabase_user_id').eq('canonical_uid', fbUser.uid).maybeSingle();
            if (taken.error) throw taken.error;
            if (taken.data && taken.data.supabase_user_id !== sbId) throw { status: 409, error: 'account_conflict' };
            return { uid: fbUser.uid, provider: 'google', firebaseUid: fbUser.uid };
        }
        return { uid: `sb_${sbId}`, provider: 'google', firebaseUid: null };
    }
    return { uid: `sb_${sbId}`, provider: 'supabase', firebaseUid: null }; // 3 + 36 chars, [a-z0-9_-] only: valid Firebase uid
}

router.post('/supabase-exchange', exchangeLimiter, async (req, res) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return res.status(401).json({ error: 'invalid_token' });

    let sbUser;
    try {
        sbUser = await verifySupabaseToken(token);
    } catch (e) {
        if (e instanceof IdentityError && e.code === 'not_configured') return res.status(503).json({ error: 'auth_bridge_unavailable' });
        return res.status(401).json({ error: 'invalid_token' });
    }
    if (typeof sbUser?.id !== 'string' || !UUID_RE.test(sbUser.id)) return res.status(401).json({ error: 'invalid_token' });
    const sbId = sbUser.id.toLowerCase();

    let db;
    try {
        db = __getDeps().getServiceClient();
    } catch {
        return res.status(503).json({ error: 'auth_bridge_unavailable' });
    }
    let fbAuth = null;
    try {
        fbAuth = await __getDeps().getFirebaseAuth();
        if (!fbAuth || typeof fbAuth.createCustomToken !== 'function') fbAuth = null;
    } catch {
        fbAuth = null;
    }

    try {
        let canonicalUid;
        let isNew = false;
        const found = await db.from('auth_identity_map').select('supabase_user_id, canonical_uid').eq('supabase_user_id', sbId).maybeSingle();
        if (found.error) throw found.error;
        if (found.data?.canonical_uid) {
            canonicalUid = found.data.canonical_uid;
        } else {
            if (!fbAuth) return res.status(503).json({ error: 'auth_bridge_unavailable' });
            let decided;
            try {
                decided = await resolveNewUserUid({ sbUser, sbId, fbAuth, db });
            } catch (e) {
                if (e && typeof e.status === 'number' && typeof e.error === 'string') return res.status(e.status).json({ error: e.error });
                throw e;
            }
            canonicalUid = decided.uid;
            const ins = await db.from('auth_identity_map').insert({
                supabase_user_id: sbId, canonical_uid: canonicalUid, firebase_uid: decided.firebaseUid, provider: decided.provider,
            });
            if (ins.error) {
                if (ins.error.code !== '23505') throw ins.error;
                // Lost a race (or uid collision): use whatever row now exists for this user.
                const again = await db.from('auth_identity_map').select('canonical_uid').eq('supabase_user_id', sbId).maybeSingle();
                if (again.error || !again.data?.canonical_uid) {
                    if (decided.firebaseUid) return res.status(409).json({ error: 'account_conflict' });
                    throw ins.error;
                }
                canonicalUid = again.data.canonical_uid;
            } else {
                isNew = !decided.firebaseUid; // linked to an existing Firebase account: not a new player
            }
            forgetMapping(sbId);
        }
        let firebaseCustomToken = null;
        if (fbAuth) {
            try {
                firebaseCustomToken = await fbAuth.createCustomToken(canonicalUid, { provider: 'supabase' });
            } catch (e) {
                console.error('[supabase-exchange] custom token failed:', e?.message);
            }
        }
        return res.json({ firebaseCustomToken, canonicalUid, isNew });
    } catch (e) {
        console.error('[supabase-exchange] failed:', e?.message);
        return res.status(500).json({ error: 'exchange_failed' });
    }
});

export default router;
