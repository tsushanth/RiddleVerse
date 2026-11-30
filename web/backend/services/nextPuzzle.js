// Which puzzle GET /fetch-next-puzzle-ios/:type answers with ("Next puzzle" in the app).
//
// The bug this replaces: the route served every request from the day's cache (3 to 10 puzzles per type and difficulty, the same for
// everyone) through ONE counter shared by all players and kept in memory, wrapping with a modulo. A player pressing Next got
// A, B, C, A, B, C ... and the counter restarted whenever a machine did. The player's own position was never looked at.
//
// Now, for a signed-in player (a real userId):
//   1. the day's set is served first, once, in order: the daily contract (same date, type and difficulty = same puzzles for
//      everyone) is unchanged. How many of today's set this player has had is kept in Supabase (table puzzle_progress, key
//      `daily:<type>`, the same pattern as the `batch:<type>` rows), so a restart or the other machine does not serve it again;
//   2. after that, Next comes from the player's own regular queue (fetchNextPuzzle: a persisted position along the puzzle path,
//      nothing repeats until the pool is used up), skipping any puzzle that is in today's set because they have just had it.
// A guest has no identity to keep a position for: the shared anonymous queue (fetchRandomPuzzle) hands out the next puzzle of the
// path, so consecutive presses differ.
//
// Nothing here touches Firestore. If Supabase cannot answer, the caller falls back to the old rotation: serving a repeat beats
// an error, and a player whose position cannot be read or saved is never given the day's set again.
import { supabase as defaultSupabase } from '../config/database.js';
import { langCacheSuffix } from '../utils/contentLanguage.js';

export const DAILY_KEY_PREFIX = 'daily:';

// Strings the app sends when nobody is signed in (a null uid interpolated into the URL), or that name the shared queue.
const NOT_A_PLAYER = new Set(['', 'null', 'undefined', 'none', 'anonymous', 'guest', 'anon_sequential_user']);

/** The query's userId as a player id, or null for a guest. */
export function playerIdOf(userId) {
    if (typeof userId !== 'string') return null;                    // absent, or repeated (?userId=a&userId=b)
    const id = userId.trim();
    if (!id || id.length > 128 || NOT_A_PLAYER.has(id.toLowerCase())) return null;
    return id;
}

const idOf = (p) => p?.puzzleId ?? p?.puzzleid ?? p?.id;

// One request at a time per player and pool inside this process, so two presses that arrive together cannot both read "2 served"
// and serve the same puzzle. (Across machines the window is a few milliseconds; the next press moves on either way.)
const chains = new Map();
async function locked(key, fn) {
    const before = chains.get(key) || Promise.resolve();
    const run = before.then(fn, fn);
    const tail = run.catch(() => {});
    chains.set(key, tail);
    try { return await run; } finally { if (chains.get(key) === tail) chains.delete(key); }
}

/** How much of today's set a player has had, kept in Supabase. read -> count, or null when it cannot be known; write -> boolean. */
export function createDailyProgress(supabase = defaultSupabase) {
    const column = (poolKey) => `${DAILY_KEY_PREFIX}${poolKey}`;
    return {
        async read(playerId, poolKey, difficulty, day) {
            try {
                const { data, error } = await supabase.from('puzzle_progress').select('current_puzzle_id')
                    .eq('user_id', playerId).eq('puzzle_type', column(poolKey)).eq('difficulty', difficulty).maybeSingle();
                if (error) return null;
                const [storedDay, count] = String(data?.current_puzzle_id ?? '').split(':');
                return storedDay === day ? (Number.parseInt(count, 10) || 0) : 0;      // another day's count is no longer today's
            } catch { return null; }
        },
        async write(playerId, poolKey, difficulty, day, served) {
            try {
                const { error } = await supabase.from('puzzle_progress').upsert({
                    user_id: playerId, puzzle_type: column(poolKey), difficulty,
                    current_puzzle_id: `${day}:${served}`, updated_at: new Date().toISOString(),
                });
                return !error;
            } catch { return false; }
        },
    };
}

/**
 * @param {{ userId?: unknown, type: string, difficulty: string, lang?: string }} request
 * @param {{ dailyPool: Function, sequential: Function, progress: ReturnType<typeof createDailyProgress> }} deps
 *   dailyPool(type, difficulty, lang) -> { day, puzzles, contentLanguage } | null          (today's set, from memory)
 *   sequential(playerId|null, type, difficulty) -> { success, puzzleData, ... }            (the regular queue)
 * @returns the response body, or null when nothing could be served (the caller then uses its own fallback).
 */
export async function pickNextPuzzle({ userId, type, difficulty, lang }, deps) {
    const { dailyPool, sequential, progress } = deps;
    const playerId = playerIdOf(userId);
    const pool = dailyPool(type, difficulty, lang);
    const contentLanguage = pool?.contentLanguage;

    let hadToday = null;                       // today's puzzle ids, once this player has had all of them
    if (playerId && pool) {
        const poolKey = `${type.toLowerCase()}${langCacheSuffix(lang)}`;
        const key = `${playerId}|${poolKey}|${difficulty}`;
        const step = await locked(key, async () => {
            const served = await progress.read(playerId, poolKey, difficulty, pool.day);
            if (served === null) return {};                                   // position unknown: do not guess, use the regular queue
            if (served >= pool.puzzles.length) return { done: true };
            // Remember it BEFORE serving: a press whose answer is lost costs one puzzle of the set, never a repeat of it.
            if (!(await progress.write(playerId, poolKey, difficulty, pool.day, served + 1))) return {};
            return { puzzle: pool.puzzles[served] };
        });
        if (step.puzzle) return { success: true, puzzleData: step.puzzle, source: 'daily_cache', contentLanguage };
        if (step.done) hadToday = new Set(pool.puzzles.map(idOf));
    }

    // The regular queue. A puzzle from today's set that the player has just had is skipped (the position moves past it);
    // bounded by the size of the set, so a pool that is nothing but today's set still answers.
    const attempts = (hadToday?.size ?? 0) + 1;
    let result = null;
    for (let i = 0; i < attempts; i++) {
        const next = await sequential(playerId, type, difficulty);
        if (!next?.success || !next.puzzleData) return result && { ...result, source: 'queue', contentLanguage };
        result = next;
        if (!hadToday?.has(idOf(next.puzzleData))) break;
    }
    return result && { ...result, source: 'queue', contentLanguage };
}
