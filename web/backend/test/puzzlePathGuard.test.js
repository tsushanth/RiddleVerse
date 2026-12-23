// Guards for puzzle_path chains. 2026-12-22: an Image Question row pointed to itself and players got the same puzzle forever;
// the admin duplicate cleanup could create such a row (deleting B from a two-row loop A -> B -> A left A -> A).
// Pure helpers and an in-memory stand-in for the supabase-js query builder; nothing real is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';

const warnings = [];
console.warn = (...a) => warnings.push(a.join(' '));
const { checkNextPointer, warnPathOnce, unlinkFromPuzzlePath, _resetPathWarningsForTests } = await import('../services/puzzlePathGuard.js');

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
