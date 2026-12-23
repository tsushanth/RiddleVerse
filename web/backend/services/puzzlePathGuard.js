// Guards for code that follows puzzle_path.nextpuzzleid.
//
// 2026-12-22: an Image Question easy row pointed to itself, so every "next" returned the same puzzle and players were stuck on it.
// A chain must end with nextpuzzleid = NULL (the server wraps to the head itself). These helpers make a broken pointer harmless:
// a pointer to the current row, to a row already seen in this walk, or to a row/puzzle that no longer exists is treated as the end
// of the chain (or skipped), and a warning is logged once per (kind, type, difficulty) so broken chains show up in the logs
// without flooding them.

const warned = new Set();

/** Log one warning per (kind, type, difficulty) for the life of the process. Returns true when it logged. */
export function warnPathOnce(kind, type, difficulty, detail = '') {
    const key = `${kind}|${String(type ?? '').toLowerCase()}|${String(difficulty ?? '').toLowerCase()}`;
    if (warned.has(key)) return false;
    warned.add(key);
    console.warn(`[puzzle_path] ${kind} in ${type}/${difficulty}${detail ? `: ${detail}` : ''} (skipped; further ${kind} warnings for this type/difficulty are suppressed)`);
    return true;
}

export function _resetPathWarningsForTests() {
    warned.clear();
}

/**
 * Decide whether a nextpuzzleid read from puzzle_path may be followed.
 * Returns the id to follow, or null meaning "treat as the end of the chain" (the caller wraps to the head or falls back).
 * `visited` (optional) is a Set of ids already returned by the current walk.
 */
export function checkNextPointer({ currentId, nextId, visited = null, type, difficulty }) {
    if (nextId === null || nextId === undefined || nextId === '') return null;
    const next = String(nextId);
    if (currentId !== null && currentId !== undefined && next === String(currentId)) {
        warnPathOnce('self_loop', type, difficulty, `row ${currentId} points to itself`);
        return null;
    }
    if (visited && visited.has(next)) {
        warnPathOnce('cycle', type, difficulty, `row ${currentId} points back to ${next}, already seen in this walk`);
        return null;
    }
    return nextId;
}

/**
 * Take one row out of puzzle_path (e.g. before deleting its puzzle) and re-link the chain around it.
 * The predecessor gets the deleted row's next; it never ends up pointing to itself (a two-row loop A -> B -> A losing B used to
 * leave A -> A, which trapped players on A). When the deleted row was the tail, its predecessor becomes the new tail.
 * `client` is a supabase-js client. Returns { removed, warnings } and never throws for path problems.
 */
export async function unlinkFromPuzzlePath(client, puzzleId) {
    const warnings = [];
    const id = String(puzzleId);

    const { data: entry, error: readError } = await client.from('puzzle_path').select('nextpuzzleid').eq('puzzleid', id).maybeSingle();
    if (readError) {
        warnings.push(`puzzle_path read failed for ${id}: ${readError.message}`);
        return { removed: false, warnings };
    }
    let nextId = entry?.nextpuzzleid ?? null;
    if (nextId !== null && String(nextId) === id) nextId = null;   // it pointed to itself: treat it as a tail

    // Delete the row first: when it was the tail this frees the single null slot (puzzle_path_single_endpoint) for its predecessor.
    const { error: deleteError } = await client.from('puzzle_path').delete().eq('puzzleid', id);
    if (deleteError) {
        warnings.push(`puzzle_path delete failed for ${id}: ${deleteError.message}`);
        return { removed: false, warnings };
    }
    if (!entry) return { removed: false, warnings };

    if (nextId !== null) {
        // Every row that pointed at the deleted row now skips over it, except the next row itself (that would be a self-loop)
        const { error: relinkError } = await client.from('puzzle_path').update({ nextpuzzleid: nextId }).eq('nextpuzzleid', id).neq('puzzleid', String(nextId));
        if (relinkError) warnings.push(`puzzle_path re-link failed around ${id}: ${relinkError.message}`);
        // Two-row loop: the next row pointed back at the deleted row; it becomes the end of its chain instead of pointing at itself
        const { error: loopError } = await client.from('puzzle_path').update({ nextpuzzleid: null }).eq('puzzleid', String(nextId)).eq('nextpuzzleid', id);
        if (loopError) warnings.push(`puzzle_path could not end the loop at ${nextId} after removing ${id}: ${loopError.message}`);
    } else {
        // The deleted row was the tail: its predecessor is the new tail
        const { error: tailError } = await client.from('puzzle_path').update({ nextpuzzleid: null }).eq('nextpuzzleid', id);
        if (tailError) warnings.push(`puzzle_path could not make the predecessor of ${id} the tail: ${tailError.message}`);
    }
    return { removed: true, warnings };
}
