// Image puzzle pool: one entry per distinct picture and difficulty (materialized view public.image_puzzle_pool, migration
// 20261222000000_image_puzzle_pool.sql). The web page shuffles the indices on the device, so a player sees every picture of a
// difficulty once before any repeats. Read-only; Supabase only (no Firestore).
export const LEVELS = new Set(['easy', 'medium', 'hard']);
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

export function createImagePuzzlePool({ supabase: injected, format: injectedFormat, now = Date.now } = {}) {
    const counts = new Map(); // difficulty -> { n, at }
    const deps = async () => (injected ? { supabase: injected, format: injectedFormat || ((r) => r) } : defaults());

    async function count(difficulty) {
        const { supabase } = await deps();
        const hit = counts.get(difficulty);
        if (hit && now() - hit.at < COUNT_TTL_MS) return hit.n;
        const { count: n, error } = await supabase
            .from('image_puzzle_pool')
            .select('pos', { count: 'exact', head: true })
            .eq('difficulty', difficulty);
        if (error) throw new Error(`image puzzle pool count: ${error.code || error.message}`);
        counts.set(difficulty, { n: n || 0, at: now() });
        return n || 0;
    }

    /** { count, puzzle } for pool position `index`; puzzle is null when the index is outside the pool. */
    async function at(difficulty, index) {
        const { supabase, format } = await deps();
        const n = await count(difficulty);
        if (!Number.isInteger(index) || index < 0 || index >= n) return { count: n, puzzle: null };
        const { data: slot, error: slotError } = await supabase
            .from('image_puzzle_pool')
            .select('puzzleid')
            .eq('difficulty', difficulty)
            .eq('pos', index)
            .maybeSingle();
        if (slotError) throw new Error(`image puzzle pool slot: ${slotError.code || slotError.message}`);
        if (!slot) return { count: n, puzzle: null };
        const { data: row, error } = await supabase.from('puzzles').select('*').eq('puzzleid', slot.puzzleid).maybeSingle();
        if (error) throw new Error(`image puzzle row: ${error.code || error.message}`);
        return { count: n, puzzle: row ? format(row) : null };
    }

    async function refresh() {
        const { supabase } = await deps();
        const { error } = await supabase.rpc('refresh_image_puzzle_pool');
        if (error) throw new Error(`image puzzle pool refresh: ${error.code || error.message}`);
        counts.clear();
    }

    return { count, at, refresh };
}

export const imagePuzzlePool = createImagePuzzlePool();
