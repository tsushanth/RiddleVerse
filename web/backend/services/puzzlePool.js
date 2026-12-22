// No-repeat pools for the web games that used to cycle a small day set: one entry per distinct puzzle per type and
// difficulty (table public.puzzle_pool, migration 20261222020000_puzzle_pool.sql). The web page shuffles the
// positions on the device, so a player sees every distinct puzzle once before any repeats. Read-only; Supabase only (no
// Firestore). The image puzzle has its own pool (imagePuzzlePool.js: distinct by picture).
export const LEVELS = new Set(['easy', 'medium', 'hard']);
export const POOL_TYPES = new Set([
    'letterset', 'uniqueobject', 'memorystory', 'wordsnake', 'memoryretention', 'wordsearch', 'math',
    'wordprefix', 'antonyms', 'trivia', 'synonyms', 'memorysequencing', 'memoryprevioussingle', 'realorai', 'crossword',
    'sentencetransitions', 'conversion',
]);
const COUNT_TTL_MS = 10 * 60 * 1000;

// The database client and the app's puzzle shape load on first use, so the module (and its tests) stay light.
let loaded = null;
async function defaults() {
    if (!loaded) {
        const [{ supabase }, { formatPuzzle }] = await Promise.all([import('../config/database.js'), import('./dailyPuzzles.js')]);
        loaded = { supabase, format: formatPuzzle };
    }
    return loaded;
}

export function createPuzzlePool({ supabase: injected, format: injectedFormat, now = Date.now } = {}) {
    const counts = new Map(); // `${type}:${difficulty}` -> { n, at }
    const deps = async () => (injected ? { supabase: injected, format: injectedFormat || ((r) => r) } : defaults());

    async function count(type, difficulty) {
        const { supabase } = await deps();
        const key = `${type}:${difficulty}`;
        const hit = counts.get(key);
        if (hit && now() - hit.at < COUNT_TTL_MS) return hit.n;
        const { count: n, error } = await supabase
            .from('puzzle_pool')
            .select('pos', { count: 'exact', head: true })
            .eq('type', type)
            .eq('difficulty', difficulty);
        if (error) throw new Error(`puzzle pool count: ${error.code || error.message}`);
        counts.set(key, { n: n || 0, at: now() });
        return n || 0;
    }

    /** { count, puzzle } for pool position `index`; puzzle is null when the index is outside the pool. */
    async function at(type, difficulty, index) {
        const { supabase, format } = await deps();
        const n = await count(type, difficulty);
        if (!Number.isInteger(index) || index < 0 || index >= n) return { count: n, puzzle: null };
        const { data: slot, error: slotError } = await supabase
            .from('puzzle_pool')
            .select('puzzleid')
            .eq('type', type)
            .eq('difficulty', difficulty)
            .eq('pos', index)
            .maybeSingle();
        if (slotError) throw new Error(`puzzle pool slot: ${slotError.code || slotError.message}`);
        if (!slot) return { count: n, puzzle: null };
        const { data: row, error } = await supabase.from('puzzles').select('*').eq('puzzleid', slot.puzzleid).maybeSingle();
        if (error) throw new Error(`puzzle pool row: ${error.code || error.message}`);
        // the pool's level, not the stored label (word search is pooled by board size: a 5x5 board stored as "hard" is easy)
        return { count: n, puzzle: row ? { ...format(row), difficulty } : null };
    }

    // One call per type and difficulty: each rebuild stays well inside the API's 8 s statement timeout (the largest took
    // under 4 s). A failed pair keeps its previous pool; the rest still refresh. Returns { refreshed, failed }.
    async function refresh() {
        const { supabase } = await deps();
        const failed = [];
        let refreshed = 0;
        for (const type of POOL_TYPES) {
            for (const difficulty of LEVELS) {
                const { error } = await supabase.rpc('refresh_puzzle_pool', { p_type: type, p_difficulty: difficulty });
                if (error) failed.push(`${type}/${difficulty}: ${error.code || error.message}`);
                else refreshed += 1;
            }
        }
        counts.clear();
        if (failed.length) throw new Error(`puzzle pool refresh: ${failed.length} failed (${failed.slice(0, 3).join('; ')}); ${refreshed} refreshed`);
        return { refreshed, failed };
    }

    return { count, at, refresh };
}

export const puzzlePool = createPuzzlePool();
