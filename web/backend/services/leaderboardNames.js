// The name a player picks for the global leaderboard ("Leaderboard name" field on the web Settings page and in the app).
//
// Stored in public.leaderboard_names, one row per key the player's rows use: the uid (web rows) and the account email
// (Android rows, user_id = email). The leaderboard shows the chosen name instead of the row's own name (account display
// name, or the old 'web-user' placeholder). Kept free of heavy imports so it is unit tested directly.
import { verifyToken } from '../auth/verifyIdentity.js';
import { accountEmailsOf, vouchedEmail } from './accountEmail.js';
import { leaderboardNameFor } from './leaderboardScore.js';

export const NAME_MIN = 2;
export const NAME_MAX = 20;
// Letters (any script, with their combining marks), digits, spaces and . _ ' - ; must start with a letter or digit.
const ALLOWED = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'-]*$/u;

/** { ok: true, name } (name '' means "clear, show my account name") or { ok: false, error: 'name_length' | 'name_characters' }. */
export function validateLeaderboardName(raw) {
    if (raw === null || raw === undefined) return { ok: true, name: '' };
    if (typeof raw !== 'string') return { ok: false, error: 'name_characters' };
    const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (name === '') return { ok: true, name: '' };
    const length = [...name].length;
    if (length < NAME_MIN || length > NAME_MAX) return { ok: false, error: 'name_length' };
    if (!ALLOWED.test(name)) return { ok: false, error: 'name_characters' };
    const lower = name.toLowerCase();
    if (lower === 'web-user' || /https?|www\./.test(lower)) return { ok: false, error: 'name_characters' };
    return { ok: true, name };
}

/** The key a leaderboard row id is matched on: emails compared without case, uids as they are. */
export const nameKey = (userId) => (typeof userId === 'string' && userId.includes('@') ? userId.trim().toLowerCase() : userId);

/** Every leaderboard key a verified identity owns: its uid and its account email (when the provider has verified it). */
export function ownerKeys(identity) {
    const keys = [];
    if (identity && typeof identity.uid === 'string' && identity.uid) keys.push(identity.uid);
    const email = vouchedEmail(identity); // verified emails only: an unverified address never claims an email row
    if (email && email.includes('@')) keys.push(email);
    return keys;
}

/** ownerKeys plus the linked Supabase account's email for email sign-in sessions (Firebase custom token, no email claim). */
export async function ownerKeysOf(identity, getDb) {
    const keys = ownerKeys(identity);
    if (keys.length > 1) return keys;
    for (const e of await accountEmailsOf(identity, getDb)) if (!keys.includes(e)) keys.push(e);
    return keys;
}

/** Map nameKey(user_id) -> chosen name for the given leaderboard rows. Never throws: on any error, no names (rows keep theirs). */
export async function chosenNamesFor(db, userIds) {
    const keys = [...new Set(userIds.filter((v) => typeof v === 'string' && v).map(nameKey))];
    if (keys.length === 0) return new Map();
    try {
        const { data, error } = await db.from('leaderboard_names').select('user_id, display_name').in('user_id', keys);
        if (error || !Array.isArray(data)) return new Map();
        return new Map(data.map((r) => [r.user_id, r.display_name]));
    } catch {
        return new Map();
    }
}

function bearer(req) {
    const header = req.headers?.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
    return header.slice(7).trim() || null;
}

const defaultGetDb = async () => (await import('../config/database.js')).supabase;

async function identityOf(req, res, verify) {
    const token = bearer(req);
    if (!token) { res.status(401).json({ error: 'Sign in required' }); return null; }
    try {
        const identity = await verify(token);
        if (!identity || typeof identity.uid !== 'string' || !identity.uid) throw new Error('no uid');
        return identity;
    } catch {
        res.status(401).json({ error: 'Invalid or expired token' });
        return null;
    }
}

/** GET /api/leaderboard/name -> { success, name (chosen, or null), defaultName (shown when none is chosen) } */
export function createGetNameHandler({ getDb = defaultGetDb, verify = verifyToken } = {}) {
    return async (req, res) => {
        const identity = await identityOf(req, res, verify);
        if (!identity) return;
        try {
            const db = await getDb();
            const keys = await ownerKeysOf(identity, getDb);
            const names = await chosenNamesFor(db, keys);
            const chosen = keys.map((k) => names.get(k)).find(Boolean) || null;
            res.json({ success: true, name: chosen, defaultName: leaderboardNameFor(identity.raw) });
        } catch (e) {
            console.error('leaderboard name read failed:', e?.message);
            res.status(500).json({ error: 'Failed to read name' });
        }
    };
}

/** POST /api/leaderboard/name { name } -> { success, name }. An empty name clears the choice. 400 { error: name_length | name_characters }. */
export function createSetNameHandler({ getDb = defaultGetDb, verify = verifyToken, now = Date.now } = {}) {
    return async (req, res) => {
        const identity = await identityOf(req, res, verify);
        if (!identity) return;
        const v = validateLeaderboardName(req.body?.name);
        if (!v.ok) return res.status(400).json({ error: v.error });
        const keys = await ownerKeysOf(identity, getDb);
        try {
            const db = await getDb();
            if (v.name === '') {
                const { error } = await db.from('leaderboard_names').delete().in('user_id', keys);
                if (error) throw error;
            } else {
                const at = new Date(now()).toISOString();
                const { error } = await db.from('leaderboard_names').upsert(keys.map((k) => ({ user_id: k, display_name: v.name, updated_at: at })));
                if (error) throw error;
            }
            res.json({ success: true, name: v.name || null });
        } catch (e) {
            console.error('leaderboard name write failed:', e?.message);
            res.status(500).json({ error: 'Failed to save name' });
        }
    };
}
