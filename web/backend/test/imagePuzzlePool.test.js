// Image puzzle pool (services/imagePuzzlePool.js, routes/imagePuzzlePool.routes.js): count and position reads against a fake
// Supabase, the count cache, bad input, and errors answered as 503 so the web page falls back to the day's set.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createImagePuzzlePool } from '../services/imagePuzzlePool.js';

// The app shape (dailyPuzzles.formatPuzzle) for the fields these tests read.
const format = (r) => ({ puzzleId: r.puzzleid, puzzleType: r.type, question: r.question, difficulty: r.difficulty });
import { createImagePuzzlePoolRouter } from '../routes/imagePuzzlePool.routes.js';

function fakeSupabase({ pool, puzzles, fail = false }) {
    const calls = [];
    const from = (table) => {
        const q = { table, filters: {}, head: false };
        const api = {
            select(_cols, opts) { q.head = !!opts?.head; return api; },
            eq(k, v) { q.filters[k] = v; return api; },
            then(resolve) {
                calls.push({ ...q, kind: 'count' });
                if (fail) return resolve({ count: null, error: { code: 'XX000' } });
                const n = pool.filter((r) => r.difficulty === q.filters.difficulty).length;
                return resolve({ count: n, error: null });
            },
            async maybeSingle() {
                calls.push({ ...q, kind: 'one' });
                if (fail) return { data: null, error: { code: 'XX000' } };
                if (table === 'image_puzzle_pool') return { data: pool.find((r) => r.difficulty === q.filters.difficulty && r.pos === q.filters.pos) || null, error: null };
                return { data: puzzles.find((r) => r.puzzleid === q.filters.puzzleid) || null, error: null };
            },
        };
        return api;
    };
    return { from, rpc: async (name) => { calls.push({ kind: 'rpc', name }); return { error: null }; }, calls };
}

const pool = [
    { difficulty: 'easy', pos: 0, puzzleid: 'e0' }, { difficulty: 'easy', pos: 1, puzzleid: 'e1' },
    { difficulty: 'medium', pos: 0, puzzleid: 'm0' },
];
const puzzles = ['e0', 'e1', 'm0'].map((id) => ({ puzzleid: id, type: 'imagepuzzle', question: `{"imageUrl":"${id}.jpg"}`, answer: '', difficulty: id[0] === 'e' ? 'easy' : 'medium' }));

test('count per difficulty, cached for ten minutes, cleared by refresh', async () => {
    let t = 0;
    const sb = fakeSupabase({ pool, puzzles });
    const p = createImagePuzzlePool({ supabase: sb, format, now: () => t });
    assert.equal(await p.count('easy'), 2);
    assert.equal(await p.count('medium'), 1);
    assert.equal(await p.count('easy'), 2);
    assert.equal(sb.calls.filter((c) => c.kind === 'count').length, 2, 'second easy count served from cache');
    t += 10 * 60 * 1000 + 1;
    await p.count('easy');
    assert.equal(sb.calls.filter((c) => c.kind === 'count').length, 3);
    await p.refresh();
    assert.deepEqual(sb.calls.find((c) => c.kind === 'rpc'), { kind: 'rpc', name: 'refresh_image_puzzle_pool' });
});

test('at: the puzzle at a position in the app shape; outside the pool is null', async () => {
    const p = createImagePuzzlePool({ supabase: fakeSupabase({ pool, puzzles }), format });
    const r = await p.at('easy', 1);
    assert.equal(r.count, 2);
    assert.equal(r.puzzle.puzzleId, 'e1');
    assert.equal(r.puzzle.puzzleType, 'imagepuzzle');
    assert.equal((await p.at('easy', 2)).puzzle, null);
    assert.equal((await p.at('easy', -1)).puzzle, null);
});

async function call(router, url) {
    const layer = (method, path) => router.stack.find((l) => l.route && l.route.methods[method] && l.route.path === path);
    const parts = url.split('/').filter(Boolean);
    const route = parts.length === 1 ? layer('get', '/:difficulty') : layer('get', '/:difficulty/:index');
    const req = { params: { difficulty: parts[0], index: parts[1] } };
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await route.route.stack[0].handle(req, res, () => {});
    return res;
}

test('routes: count, puzzle, bad input 400, missing 404, pool errors 503', async () => {
    const ok = createImagePuzzlePoolRouter({ pool: createImagePuzzlePool({ supabase: fakeSupabase({ pool, puzzles }), format }) });
    assert.deepEqual((await call(ok, '/easy')).body, { success: true, count: 2 });
    const one = await call(ok, '/MEDIUM/0');
    assert.equal(one.code, 200);
    assert.equal(one.body.puzzleData.puzzleId, 'm0');
    assert.equal((await call(ok, '/expert')).code, 400);
    assert.equal((await call(ok, '/easy/abc')).code, 400);
    assert.equal((await call(ok, '/easy/9')).code, 404);
    const quiet = console.error; console.error = () => {};
    try {
        const bad = createImagePuzzlePoolRouter({ pool: createImagePuzzlePool({ supabase: fakeSupabase({ pool, puzzles, fail: true }), format }) });
        assert.equal((await call(bad, '/easy')).code, 503);
        assert.equal((await call(bad, '/easy/0')).code, 503);
    } finally { console.error = quiet; }
});
