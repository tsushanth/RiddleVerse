// Where a player stands in each puzzle path for /batch-fetch-puzzles. It used to live only in Firestore (users/{uid}.lastPuzzleProgress),
// so a used-up quota, an outage or our own 80% budget made every batch restart from the first puzzle of every path, which is core play
// degrading because of a bookkeeping dependency. The position now lives in Supabase (table puzzle_progress, the same table the single
// fetch uses, under the key `batch:<type>` so the two pointers stay separate exactly as before).
//
// Existing players keep their place: when a type has no Supabase row yet, the old Firestore position is read ONCE (an "essential" read:
// exempt from the 80% budget, still subject to the breaker, with a deadline) and then saved to Supabase, so Firestore is never needed
// for that player and type again. If even that read is refused (a real outage) the path starts from the beginning, only for the types
// that have never been saved.
export const BATCH_KEY_PREFIX = 'batch:';
const keyOf = (type) => `${BATCH_KEY_PREFIX}${type}`;

/** -> { progress: { '<type>_<difficulty>': puzzleId }, migrated: number, legacyUnavailable: boolean } */
export async function loadBatchProgress({ supabase, userId, puzzleTypes, difficulty, readLegacy }) {
    const progress = {};
    let migrated = 0, legacyUnavailable = false;
    let have = new Set();
    try {
        const { data, error } = await supabase.from('puzzle_progress').select('puzzle_type,current_puzzle_id')
            .eq('user_id', userId).eq('difficulty', String(difficulty)).in('puzzle_type', puzzleTypes.map(keyOf));
        if (!error) for (const r of data || []) {
            if (!r.current_puzzle_id) continue;
            const type = String(r.puzzle_type).slice(BATCH_KEY_PREFIX.length);
            progress[`${type}_${difficulty}`] = r.current_puzzle_id;
            have.add(type);
        }
    } catch { /* a Supabase hiccup: fall through to the legacy position, then to the start */ }

    const missing = puzzleTypes.filter((t) => !have.has(t));
    if (missing.length && typeof readLegacy === 'function') {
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
