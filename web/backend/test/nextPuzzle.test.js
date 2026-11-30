// services/nextPuzzle.js with plain fakes: who counts as a player, the order of the day's set, two presses at once, a position that
// is lost, and a pool that is nothing but today's set. The real route, over a faked database, is test/nextPuzzleRoute.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DOCKER_BUILD = 'true';
process.env.SUPABASE_URL = 'http://supabase.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
const { pickNextPuzzle, playerIdOf, createDailyProgress } = await import('../services/nextPuzzle.js');

const puzzle = (id) => ({ puzzleId: id, question: id });
const POOL = { day: '2026-12-01', contentLanguage: 'en', puzzles: ['d1', 'd2', 'd3'].map(puzzle) };

/** In-memory stand-in for the position store; `lag` lets a test make reads slow so two presses overlap. */
function memoryProgress({ lag = 0, readFails = false, writeFails = false } = {}) {
    const rows = new Map(), log = [];
    return {
        rows, log,
        async read(player, pool, level, day) {
            if (readFails) return null;
            const [d, n] = (rows.get(`${player}|${pool}|${level}`) || '').split(':');   // the value as it is when the read starts ...
            if (lag) await new Promise((r) => setTimeout(r, lag));                       // ... delivered late, as a database does
            return d === day ? Number(n) : 0;
        },
        async write(player, pool, level, day, n) { log.push(n); if (writeFails) return false; rows.set(`${player}|${pool}|${level}`, `${day}:${n}`); return true; },
    };
}
/** A regular queue that hands out q1, q2, ... per player (the shared anonymous queue for a guest). */
function queue(skip = []) {
    const at = new Map();
    const fn = async (player) => {
        const k = player ?? 'anon', n = (at.get(k) || 0) + 1;
        at.set(k, n);
        return { success: true, puzzleData: puzzle(skip[n - 1] ?? `q${n}`), totalPuzzles: 99 };
    };
    fn.calls = () => [...at.values()].reduce((a, b) => a + b, 0);
    return fn;
}
const deps = (over = {}) => ({ dailyPool: () => POOL, progress: memoryProgress(), sequential: queue(), ...over });
const ask = (userId, d, extra = {}) => pickNextPuzzle({ userId, type: 'trivia', difficulty: 'medium', lang: 'en', ...extra }, d);

test('only a real user id is a player: blank, the literal "null", the shared queue\'s name, repeated or overlong values are guests', () => {
    for (const v of [undefined, null, '', '   ', 'null', 'NULL', 'undefined', 'anonymous', 'guest', 'anon_sequential_user', ['a', 'b'], { a: 1 }, 42, 'x'.repeat(129)]) assert.equal(playerIdOf(v), null, String(v));
    assert.equal(playerIdOf('  Zk3p9Qx1  '), 'Zk3p9Qx1');
    assert.equal(playerIdOf('x'.repeat(128)), 'x'.repeat(128));
});

test('a player gets the set in order, then the regular queue, and the set is remembered after every puzzle', async () => {
    const d = deps();
    const ids = [];
    for (let i = 0; i < 6; i++) ids.push((await ask('p1', d)).puzzleData.puzzleId);
    assert.deepEqual(ids, ['d1', 'd2', 'd3', 'q1', 'q2', 'q3']);
    assert.deepEqual(d.progress.log, [1, 2, 3]);
});

test('a guest never gets the set and nothing is remembered for them', async () => {
    const d = deps();
    const got = [await ask(undefined, d), await ask('null', d), await ask('', d)];
    assert.deepEqual(got.map((b) => b.puzzleData.puzzleId), ['q1', 'q2', 'q3']);
    assert.ok(got.every((b) => b.source === 'queue' && b.contentLanguage === 'en'));
    assert.deepEqual(d.progress.log, []);
});

test('two presses at the same moment from one player are given two different puzzles of the set', async () => {
    const d = deps({ progress: memoryProgress({ lag: 15 }) });
    const [a, b, c] = await Promise.all([ask('p1', d), ask('p1', d), ask('p1', d)]);
    assert.deepEqual([a, b, c].map((x) => x.puzzleData.puzzleId), ['d1', 'd2', 'd3']);
});

test('a position that cannot be read or saved is never guessed: the regular queue answers, not the set', async () => {
    for (const bad of [{ readFails: true }, { writeFails: true }]) {
        const d = deps({ progress: memoryProgress(bad) });
        const b = await ask('p1', d);
        assert.equal(b.source, 'queue');
        assert.equal(b.puzzleData.puzzleId, 'q1');
    }
});

test('a regular-queue puzzle that is in today\'s set (just had) is skipped, and the position moves past it', async () => {
    const d = deps({ sequential: queue(['d2', 'q2', 'd1', 'q3']) });          // the queue's own order runs into the set
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push((await ask('p1', d)).puzzleData.puzzleId);
    assert.deepEqual(ids, ['d1', 'd2', 'd3', 'q2', 'q3']);
});

test('a pool that is nothing but today\'s set still answers (bounded), instead of looping', async () => {
    const d = deps({ sequential: queue(['d1', 'd2', 'd3', 'd1', 'd2', 'd3']) });
    for (let i = 0; i < 3; i++) await ask('p1', d);
    const b = await ask('p1', d);
    assert.equal(b.success, true);
    assert.ok(d.sequential.calls() <= 4, `asked the queue ${d.sequential.calls()} times`);
});

test('nothing to serve (the queue fails) returns null so the route can fall back, for a player and for a guest', async () => {
    const failing = async () => ({ success: false });
    assert.equal(await ask('p1', deps({ progress: memoryProgress({ readFails: true }), sequential: failing })), null);
    assert.equal(await ask(undefined, deps({ sequential: failing })), null);
});

test('the day\'s count belongs to the day: yesterday\'s finished set does not hide today\'s', async () => {
    const progress = memoryProgress();
    progress.rows.set('p1|trivia|medium', '2026-11-30:3');
    const b = await ask('p1', deps({ progress }));
    assert.equal(b.puzzleData.puzzleId, 'd1');
});

test('the stored position is in puzzle_progress under daily:<type>, with the day in it, and survives a read back', async () => {
    const rows = new Map(), calls = [];
    const chain = (state = {}) => ({
        select() { return chain(state); },
        eq(c, v) { return chain({ ...state, [c]: v }); },
        async maybeSingle() { const r = rows.get(`${state.user_id}|${state.puzzle_type}|${state.difficulty}`); return { data: r ? { current_puzzle_id: r.current_puzzle_id } : null, error: null }; },
        async upsert(row) { calls.push(row); rows.set(`${row.user_id}|${row.puzzle_type}|${row.difficulty}`, row); return { error: null }; },
    });
    const store = createDailyProgress({ from: (t) => { assert.equal(t, 'puzzle_progress'); return chain(); } });
    assert.equal(await store.read('p1', 'trivia', 'medium', '2026-12-01'), 0);
    assert.equal(await store.write('p1', 'trivia', 'medium', '2026-12-01', 2), true);
    assert.equal(calls[0].puzzle_type, 'daily:trivia');
    assert.equal(calls[0].current_puzzle_id, '2026-12-01:2');
    assert.equal(await store.read('p1', 'trivia', 'medium', '2026-12-01'), 2);
    assert.equal(await store.read('p1', 'trivia', 'medium', '2026-12-02'), 0);
});

test('a store that throws or errors reads as "unknown" (null) and writes as "not saved" (false)', async () => {
    const boom = createDailyProgress({ from() { throw new Error('boom'); } });
    assert.equal(await boom.read('p1', 'trivia', 'medium', 'd'), null);
    assert.equal(await boom.write('p1', 'trivia', 'medium', 'd', 1), false);
    const err = createDailyProgress({ from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: null, error: { message: 'x' } }), upsert: async () => ({ error: { message: 'x' } }) }) });
    assert.equal(await err.read('p1', 'trivia', 'medium', 'd'), null);
    assert.equal(await err.write('p1', 'trivia', 'medium', 'd', 1), false);
});
