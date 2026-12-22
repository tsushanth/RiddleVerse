// Puzzle pools (services/puzzlePool.js, routes/puzzlePool.routes.js): per type and difficulty counts and position reads against a
// fake Supabase, the count cache, unknown types and bad input, and errors answered as 503 so the web page falls back to the day set.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createPuzzlePool, POOL_TYPES } from '../services/puzzlePool.js';
import { createPuzzlePoolRouter } from '../routes/puzzlePool.routes.js';

const format = (r) => ({ puzzleId: r.puzzleid, puzzleType: r.type, question: r.question, difficulty: r.difficulty });
const match = (r, f) => Object.entries(f).every(([k, v]) => r[k] === v);

function fakeSupabase({ pool, puzzles, fail = false, failPair = null }) {
    const calls = [];
    const from = (table) => {
        const q = { table, filters: {} };
        const api = {
            select() { return api; },
            eq(k, v) { q.filters[k] = v; return api; },
            then(resolve) {
                calls.push({ ...q, kind: 'count' });
                if (fail) return resolve({ count: null, error: { code: 'XX000' } });
                return resolve({ count: pool.filter((r) => match(r, q.filters)).length, error: null });
            },
            async maybeSingle() {
                calls.push({ ...q, kind: 'one' });
                if (fail) return { data: null, error: { code: 'XX000' } };
                const rows = table === 'puzzle_pool' ? pool : puzzles;
                return { data: rows.find((r) => match(r, q.filters)) || null, error: null };
            },
        };
        return api;
    };
    return { from, calls, rpc: async (name, args) => { calls.push({ kind: 'rpc', name, args }); return { error: fail || (failPair && args?.p_type === failPair) ? { code: '57014' } : null }; } };
}

const pool = [
    { type: 'trivia', difficulty: 'easy', pos: 0, puzzleid: 't1' }, { type: 'trivia', difficulty: 'easy', pos: 1, puzzleid: 't2' },
    { type: 'math', difficulty: 'easy', pos: 0, puzzleid: 'm1' },
];
const puzzles = [
    { puzzleid: 't1', type: 'trivia', question: 'Q1', difficulty: 'easy' }, { puzzleid: 't2', type: 'trivia', question: 'Q2', difficulty: 'easy' },
    { puzzleid: 'm1', type: 'math', question: '1+1', difficulty: 'easy' },
];

test('count per type and difficulty, cached 10 minutes; refresh clears it; at() reads the slot then the row', async () => {
    let t = 0;
    const sb = fakeSupabase({ pool, puzzles });
    const p = createPuzzlePool({ supabase: sb, format, now: () => t });
    assert.equal(await p.count('trivia', 'easy'), 2);
    assert.equal(await p.count('math', 'easy'), 1);
    assert.equal(await p.count('trivia', 'easy'), 2);
    assert.equal(sb.calls.filter((c) => c.kind === 'count').length, 2, 'cached per type');
    t = 11 * 60 * 1000;
    await p.count('trivia', 'easy');
    assert.equal(sb.calls.filter((c) => c.kind === 'count').length, 3, 'expired');
    assert.deepEqual(await p.at('trivia', 'easy', 1), { count: 2, puzzle: { puzzleId: 't2', puzzleType: 'trivia', question: 'Q2', difficulty: 'easy' } });
    assert.deepEqual(await p.at('trivia', 'easy', 2), { count: 2, puzzle: null });
    assert.deepEqual(await p.at('math', 'easy', 0), { count: 1, puzzle: { puzzleId: 'm1', puzzleType: 'math', question: '1+1', difficulty: 'easy' } });
    assert.deepEqual(await p.refresh(), { refreshed: POOL_TYPES.size * 3, failed: [] });
    const rpcs = sb.calls.filter((c) => c.kind === 'rpc');
    assert.equal(rpcs.length, POOL_TYPES.size * 3, 'one call per type and difficulty');
    assert.ok(rpcs.every((c) => c.name === 'refresh_puzzle_pool' && POOL_TYPES.has(c.args.p_type) && ['easy', 'medium', 'hard'].includes(c.args.p_difficulty)));
    assert.ok(POOL_TYPES.has('letterset') && !POOL_TYPES.has('imagepuzzle') && !POOL_TYPES.has('geography_cities'));
});

test('route: counts, puzzles, 404 for an unknown type or index, 400 for bad input, 503 when the pool fails', async () => {
    const app = express();
    app.use('/api/puzzle-pool', createPuzzlePoolRouter({ pool: createPuzzlePool({ supabase: fakeSupabase({ pool, puzzles }), format }) }));
    app.use('/broken', createPuzzlePoolRouter({ pool: createPuzzlePool({ supabase: fakeSupabase({ pool, puzzles, fail: true }), format }) }));
    const server = http.createServer(app).listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = async (p) => { const r = await fetch(base + p); return [r.status, await r.json()]; };
    try {
        assert.deepEqual(await get('/api/puzzle-pool/trivia/easy'), [200, { success: true, count: 2 }]);
        const [s, body] = await get('/api/puzzle-pool/Trivia/EASY/0');
        assert.equal(s, 200); assert.equal(body.puzzleData.puzzleId, 't1');
        assert.equal((await get('/api/puzzle-pool/trivia/easy/5'))[0], 404);
        assert.equal((await get('/api/puzzle-pool/geography_cities/easy'))[0], 404);
        assert.equal((await get('/api/puzzle-pool/trivia/expert'))[0], 400);
        assert.equal((await get('/api/puzzle-pool/trivia/easy/-1'))[0], 400);
        assert.equal((await get('/broken/trivia/easy'))[0], 503);
        assert.equal((await get('/broken/trivia/easy/0'))[0], 503);
    } finally { server.close(); }
});

test('refresh: a failing pair does not stop the others, and is reported', async () => {
    const sb = fakeSupabase({ pool, puzzles, failPair: 'wordsnake' });
    const p = createPuzzlePool({ supabase: sb, format });
    await assert.rejects(p.refresh(), /3 failed \(wordsnake\/easy: 57014/);
    assert.equal(sb.calls.filter((c) => c.kind === 'rpc').length, POOL_TYPES.size * 3, 'every pair was still tried');
});
