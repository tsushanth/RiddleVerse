// Where a player stands in each puzzle path for /batch-fetch-puzzles. It used to live only in Firestore (users/{uid}.lastPuzzleProgress),
// so a used-up quota, an outage or our own 80% budget made every batch restart from the first puzzle of every path, which is core play
// degrading because of a bookkeeping dependency. The position now lives in Supabase (table puzzle_progress, the same table the single
// fetch uses, under the key `batch:<type>` so the two pointers stay separate exactly as before).
//
// Existing players keep their place: when a type has no Supabase row yet, the old Firestore position is read ONCE (an "essential" read:
// exempt from the 80% budget, still subject to the breaker, with a deadline) and then saved to Supabase, so Firestore is never needed
// for that player and type again. If even that read is refused (a real outage) the path starts from the beginning, only for the types
// that have never been saved.
//
// The route is unauthenticated and takes userId from the body, so "exempt from the budget" needs a hard fence (createLegacyPositions):
//   - one Firestore read per player per day at most: the player's legacy map is kept in a bounded LRU with a TTL (so a type that never
//     gets a Supabase row, such as one that serves no puzzles, does not read again), and concurrent calls share one read;
//   - the old position is only looked up when Supabase answered the position query without error;
//   - at most EXEMPT_PER_MINUTE and EXEMPT_PER_DAY exempt reads per process (the day cap is about 2.5% of the 50,000 free reads per
//     machine, 5% for the two machines). Past either cap the read is an ordinary one: subject to the budget and the breaker, counted
//     like any other read, and refused when the budget is used up, which means "no stored position, serve from the start" for THAT
//     player only. Never a global restart, and fresh random userIds cannot burn the quota through this door.
import { pacificDay } from '../utils/firestoreGateway.js';

export const EXEMPT_PER_MINUTE = 30;
export const EXEMPT_PER_DAY = 1250;
export const LEGACY_CACHE_MAX = 20_000;
export const LEGACY_CACHE_TTL_MS = 24 * 3_600_000;

/** Bounded LRU + TTL of players' legacy positions, plus the cap on exempt reads. Shared per process. */
export function createLegacyPositions({ max = LEGACY_CACHE_MAX, ttlMs = LEGACY_CACHE_TTL_MS, perMinute = EXEMPT_PER_MINUTE, perDay = EXEMPT_PER_DAY, now = Date.now } = {}) {
    const cache = new Map();          // userId -> { at, map }   (Map keeps insertion order: the first key is the least recently used)
    const inflight = new Map();       // userId -> Promise
    let minuteStart = 0, minuteCount = 0, day = '', dayCount = 0;
    const stats = { reads: 0, exemptReads: 0, ordinaryReads: 0, cacheHits: 0 };

    /** True when this read may be exempt from the budget (and counts it). */
    function takeExempt() {
        const t = now(), d = pacificDay(t);
        if (d !== day) { day = d; dayCount = 0; }
        if (t - minuteStart >= 60_000) { minuteStart = t; minuteCount = 0; }
        if (minuteCount >= perMinute || dayCount >= perDay) return false;
        minuteCount += 1; dayCount += 1;
        return true;
    }
    return {
        stats,
        size: () => cache.size,
        /** run(exempt) performs the Firestore read and returns the legacy map ({} when the player has none); it throws when refused. */
        async lookup(userId, run) {
            const hit = cache.get(userId);
            if (hit && now() - hit.at < ttlMs) { cache.delete(userId); cache.set(userId, hit); stats.cacheHits += 1; return hit.map; }
            if (hit) cache.delete(userId);
            if (inflight.has(userId)) return inflight.get(userId);
            const exempt = takeExempt();
            stats.reads += 1; if (exempt) stats.exemptReads += 1; else stats.ordinaryReads += 1;
            const p = (async () => {
                const map = (await run(exempt)) || {};     // a refusal or failure throws and is NOT cached: it may succeed later
                cache.set(userId, { at: now(), map });
                while (cache.size > max) cache.delete(cache.keys().next().value);
                return map;
            })().finally(() => inflight.delete(userId));
            inflight.set(userId, p);
            return p;
        },
        _clear() { cache.clear(); inflight.clear(); minuteStart = 0; minuteCount = 0; dayCount = 0; },
    };
}
export const legacyPositions = createLegacyPositions();

export const BATCH_KEY_PREFIX = 'batch:';
const keyOf = (type) => `${BATCH_KEY_PREFIX}${type}`;

/** -> { progress: { '<type>_<difficulty>': puzzleId }, migrated: number, legacyUnavailable: boolean } */
export async function loadBatchProgress({ supabase, userId, puzzleTypes, difficulty, readLegacy }) {
    const progress = {};
    let migrated = 0, legacyUnavailable = false;
    let have = new Set();
    let answered = false;                     // Supabase answered the position query without an error
    try {
        const { data, error } = await supabase.from('puzzle_progress').select('puzzle_type,current_puzzle_id')
            .eq('user_id', userId).eq('difficulty', String(difficulty)).in('puzzle_type', puzzleTypes.map(keyOf));
        answered = !error;
        if (!error) for (const r of data || []) {
            if (!r.current_puzzle_id) continue;
            const type = String(r.puzzle_type).slice(BATCH_KEY_PREFIX.length);
            progress[`${type}_${difficulty}`] = r.current_puzzle_id;
            have.add(type);
        }
    } catch { /* a Supabase hiccup: fall through to the legacy position, then to the start */ }

    const missing = puzzleTypes.filter((t) => !have.has(t));
    // Only migrate when Supabase answered: while it errors, "no row" means "unknown", and every call would otherwise read Firestore.
    if (answered && missing.length && typeof readLegacy === 'function') {
        try {
            const legacy = (await readLegacy()) || {};
            for (const t of missing) {
                const id = legacy[`${t}_${difficulty}`];
                if (id) { progress[`${t}_${difficulty}`] = id; migrated += 1; }
            }
        } catch { legacyUnavailable = true; }
    }
    return { progress, migrated, legacyUnavailable };
}

/** Saves the positions that changed. Never throws: a position that is not saved is served again, which beats failing the batch. */
export async function saveBatchProgress({ supabase, userId, difficulty, changed }) {
    const rows = Object.entries(changed).map(([type, id]) => ({
        user_id: userId, puzzle_type: keyOf(type), difficulty: String(difficulty), current_puzzle_id: id, updated_at: new Date().toISOString(),
    }));
    if (!rows.length) return true;
    try {
        const { error } = await supabase.from('puzzle_progress').upsert(rows);
        return !error;
    } catch { return false; }
}
