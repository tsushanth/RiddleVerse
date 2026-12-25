// Guards for puzzle_path chains. 2026-12-22: an Image Question row pointed to itself and players got the same puzzle forever;
// the admin duplicate cleanup could create such a row (deleting B from a two-row loop A -> B -> A left A -> A).
// Pure helpers and an in-memory stand-in for the supabase-js query builder; nothing real is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';

const warnings = [];
console.warn = (...a) => warnings.push(a.join(' '));
const { checkNextPointer, warnPathOnce, unlinkFromPuzzlePath, nextInChain, MAX_GHOST_HOPS, _resetPathWarningsForTests } = await import('../services/puzzlePathGuard.js');

test('a pointer to the current row is the end of the chain, and the warning is logged once per type/difficulty', () => {
    _resetPathWarningsForTests(); warnings.length = 0;
    assert.equal(checkNextPointer({ currentId: 'a', nextId: 'a', type: 'imagequestion', difficulty: 'easy' }), null);
    assert.equal(checkNextPointer({ currentId: 'b', nextId: 'b', type: 'imagequestion', difficulty: 'easy' }), null);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /self_loop in imagequestion\/easy/);
    checkNextPointer({ currentId: 'c', nextId: 'c', type: 'imagequestion', difficulty: 'medium' });
    assert.equal(warnings.length, 2, 'another difficulty gets its own warning');
});

test('a pointer back to a row already seen in this walk is the end of the chain', () => {
    _resetPathWarningsForTests(); warnings.length = 0;
    const visited = new Set(['a', 'b']);
    assert.equal(checkNextPointer({ currentId: 'b', nextId: 'a', visited, type: 'math', difficulty: 'easy' }), null);
    assert.match(warnings[0], /cycle in math\/easy/);
});

test('a normal pointer is followed, a null pointer is the end, and nothing is logged', () => {
    _resetPathWarningsForTests(); warnings.length = 0;
    assert.equal(checkNextPointer({ currentId: 'a', nextId: 'b', visited: new Set(['a']), type: 'math', difficulty: 'easy' }), 'b');
    assert.equal(checkNextPointer({ currentId: 'a', nextId: null, type: 'math', difficulty: 'easy' }), null);
    assert.equal(warnings.length, 0);
});

test('warnPathOnce logs each kind once per type/difficulty, case-insensitively', () => {
    _resetPathWarningsForTests(); warnings.length = 0;
    assert.equal(warnPathOnce('dangling', 'Math', 'Easy', 'x'), true);
    assert.equal(warnPathOnce('dangling', 'math', 'easy', 'y'), false);
    assert.equal(warnPathOnce('self_loop', 'math', 'easy', 'z'), true);
    assert.equal(warnings.length, 2);
});

// ---- unlinkFromPuzzlePath against an in-memory puzzle_path with the single-null rule of puzzle_path_single_endpoint ----------
function fakeClient(rows) {
    const table = new Map(Object.entries(rows));           // puzzleid -> nextpuzzleid (one type/difficulty)
    const nullCount = () => [...table.values()].filter((v) => v === null).length;
    return {
        table,
        from() {
            const filters = [];
            let op = 'select', patch = null;
            const match = () => [...table.entries()].filter(([id, nx]) => filters.every(([col, kind, v]) => {
                const val = col === 'puzzleid' ? id : nx;
                return kind === 'eq' ? val === v : val !== v;
            }));
            const run = () => {
                if (op === 'delete') { for (const [id] of match()) table.delete(id); return { data: null, error: null }; }
                if (op === 'update') {
                    const before = new Map(table);
                    for (const [id] of match()) table.set(id, patch.nextpuzzleid);
                    if (nullCount() > 1) { for (const [k, v] of before) table.set(k, v); return { data: null, error: { message: 'duplicate key value violates unique constraint "puzzle_path_single_endpoint"' } }; }
                    return { data: null, error: null };
                }
                return { data: match().map(([puzzleid, nextpuzzleid]) => ({ puzzleid, nextpuzzleid })), error: null };
            };
            const b = {
                select() { op = 'select'; return b; },
                delete() { op = 'delete'; return b; },
                update(p) { op = 'update'; patch = p; return b; },
                eq(col, v) { filters.push([col, 'eq', v]); return b; },
                neq(col, v) { filters.push([col, 'neq', v]); return b; },
                async maybeSingle() { const r = run(); return { data: r.data[0] ?? null, error: r.error }; },
                then(resolve, reject) { return Promise.resolve(run()).then(resolve, reject); },
            };
            return b;
        },
    };
}

test('removing a middle row links its predecessor to its next', async () => {
    const c = fakeClient({ a: 'b', b: 'c', c: null });
    const r = await unlinkFromPuzzlePath(c, 'b');
    assert.equal(r.removed, true);
    assert.deepEqual(Object.fromEntries(c.table), { a: 'c', c: null });
});

test('removing one row of a two-row loop never leaves the other pointing to itself', async () => {
    const c = fakeClient({ a: 'b', b: 'a', t: null });      // before the fix: a -> a
    const r = await unlinkFromPuzzlePath(c, 'b');
    assert.equal(c.table.has('b'), false);
    assert.equal(c.table.get('a'), 'b');                   // a cannot take the null while t holds it: left dangling (the server guard skips it), and reported
    assert.equal(r.warnings.length, 1);
    const c2 = fakeClient({ a: 'b', b: 'a' });             // a loop with no tail anywhere: a becomes the tail
    await unlinkFromPuzzlePath(c2, 'b');
    assert.deepEqual(Object.fromEntries(c2.table), { a: null });
});

test('removing the tail makes its predecessor the tail (it used to keep pointing at the deleted row)', async () => {
    const c = fakeClient({ a: 'b', b: 'c', c: null });
    const r = await unlinkFromPuzzlePath(c, 'c');
    assert.deepEqual(r.warnings, []);
    assert.deepEqual(Object.fromEntries(c.table), { a: 'b', b: null });
});

test('removing a row that points to itself ends the chain at its predecessor', async () => {
    const c = fakeClient({ a: 'b', b: 'b' });
    await unlinkFromPuzzlePath(c, 'b');
    assert.deepEqual(Object.fromEntries(c.table), { a: null });
});

test('removing a row that has no puzzle_path row changes nothing', async () => {
    const c = fakeClient({ a: 'b', b: null });
    const r = await unlinkFromPuzzlePath(c, 'zzz');
    assert.equal(r.removed, false);
    assert.deepEqual(Object.fromEntries(c.table), { a: 'b', b: null });
});

// 2026-12-23: the end of a player's queue is decided by the chain (nextpuzzleid NULL), never by puzzle timestamps.
/** A read-only stand-in for supabase-js: puzzle_path rows { puzzleid: next } and puzzles { puzzleid: row }. */
function chainClient(path, puzzles, { pathFails = false } = {}) {
    const reads = [];
    return {
        reads,
        from(table) {
            const filters = {};
            const q = {
                select() { return q; },
                eq(col, val) { filters[col] = String(val); return q; },
                or(expr) { filters.or = expr; return q; },
                limit() {
                    reads.push(table);
                    if (table === 'puzzle_path') {
                        if (pathFails) return Promise.resolve({ data: null, error: { message: 'down' } });
                        const id = filters.puzzleid;
                        return Promise.resolve({ data: id in path ? [{ nextpuzzleid: path[id] }] : [], error: null });
                    }
                    const row = puzzles[filters.puzzleid];
                    const servableOnly = filters.or === 'status.is.null,status.neq.retired';
                    const ok = row && row.type === filters.type && row.difficulty === filters.difficulty && !(servableOnly && row.status === 'retired');
                    return Promise.resolve({ data: ok ? [row] : [], error: null });
                },
            };
            return q;
        },
    };
}
const P = (id, timestamp = 0) => ({ puzzleid: id, type: 'anagram', difficulty: 'medium', timestamp });
const step = (client, currentId) => nextInChain(client, { currentId, type: 'anagram', difficulty: 'medium' });

test('nextInChain follows the pointer whatever the timestamps say, and only NULL is the end', async () => {
    _resetPathWarningsForTests();
    // b is the newest puzzle but sits second in the chain; c, the tail, is the oldest after the head
    const client = chainClient({ a: 'b', b: 'c', c: null }, { a: P('a', 1), b: P('b', 999), c: P('c', 2) });
    assert.deepEqual((await step(client, 'a')).puzzle.puzzleid, 'b');
    assert.deepEqual((await step(client, 'b')).puzzle.puzzleid, 'c');
    assert.deepEqual(await step(client, 'c'), { status: 'end' });
});

test('nextInChain skips rows whose puzzle was deleted along the chain, and a deleted tail is still the end', async () => {
    _resetPathWarningsForTests(); warnings.length = 0;
    const client = chainClient({ a: 'x', x: 'y', y: 'b', b: 'z', z: null }, { a: P('a'), b: P('b') });
    assert.equal((await step(client, 'a')).puzzle.puzzleid, 'b');
    assert.deepEqual(await step(client, 'b'), { status: 'end' });
    assert.equal(warnings.filter((w) => /dangling in anagram\/medium/.test(w)).length, 1);
});

test('nextInChain reports a broken chain (no row, self-loop, cycle of ghosts, too many ghosts) instead of an end', async () => {
    _resetPathWarningsForTests();
    assert.deepEqual(await step(chainClient({}, { a: P('a') }), 'a'), { status: 'broken' });
    assert.deepEqual(await step(chainClient({ a: 'a' }, { a: P('a') }), 'a'), { status: 'broken' });
    assert.deepEqual(await step(chainClient({ a: 'x', x: 'a' }, { a: P('a') }), 'a'), { status: 'broken' });
    const ghosts = {}; let prev = 'a';
    for (let i = 0; i <= MAX_GHOST_HOPS + 1; i++) { ghosts[prev] = `g${i}`; prev = `g${i}`; }
    ghosts[prev] = 'b';
    const client = chainClient(ghosts, { a: P('a'), b: P('b') });
    assert.deepEqual(await step(client, 'a'), { status: 'broken' });
    assert.ok(client.reads.length <= 2 * (MAX_GHOST_HOPS + 1), 'the hop limit bounds the reads');
});

test('nextInChain throws on a failed read, so a database error never restarts a player', async () => {
    await assert.rejects(step(chainClient({ a: 'b' }, { a: P('a'), b: P('b') }, { pathFails: true }), 'a'), /puzzle_path read failed/);
});

// 2026-12-24: retired puzzles (status 'retired', e.g. Word Prefixes rows with acronym junk) stay in the chain but are stepped over.
test('nextInChain steps over a retired puzzle to the next servable one', async () => {
    _resetPathWarningsForTests();
    const client = chainClient({ a: 'b', b: 'c', c: null }, { a: P('a'), b: { ...P('b'), status: 'retired' }, c: P('c') });
    const r = await step(client, 'a');
    assert.equal(r.status, 'next');
    assert.equal(r.puzzle.puzzleid, 'c');
});
