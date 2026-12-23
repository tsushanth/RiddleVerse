// "Next puzzle" (GET /fetch-next-puzzle-ios/:type) must not hand a player the same few puzzles again and again.
// Owner report 2026-11-30: the daily puzzle "always returns the same set when Next puzzle is pressed".
// Before: every request was served from the day's set (3 to 10 puzzles) through one in-memory counter shared by all players,
// wrapping with a modulo, so a player got A, B, C, A, B, C ... and the counter restarted with the machine.
// The real route runs against a faked Supabase (HTTP layer, with the tables the route reads and writes) and a faked Firestore.
// Nothing real is contacted.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync } from 'node:crypto';

process.env.DOCKER_BUILD = 'true';
process.env.SUPABASE_URL = 'http://supabase.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
console.log = () => {}; console.error = () => {}; console.warn = () => {};
process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({
    type: 'service_account', project_id: 'unit-test', client_email: 'test@unit-test.iam.gserviceaccount.com',
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
});

// ---- Supabase, faked at the HTTP layer -------------------------------------------------------------------------------------
const db = { puzzles: [], path: {}, progress: new Map(), down: false, progressReadFails: false, progressWriteFails: false };
const realFetch = globalThis.fetch;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** Puzzles `<type>-<difficulty>-1..n`, in time order, chained by puzzle_path (the order the regular queue walks). */
function seed(type, difficulty, n) {
    db.puzzles = db.puzzles.filter((p) => !(p.type === type && p.difficulty === difficulty));
    for (let i = 1; i <= n; i++) {
        const puzzleid = `${type}-${difficulty}-${i}`;
        db.puzzles.push({ puzzleid, type, difficulty, timestamp: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), question: `q${i}`, answer: 'a', options: [], source: 'unit' });
        db.path[puzzleid] = i < n ? `${type}-${difficulty}-${i + 1}` : null;
    }
}

/** PostgREST filters as supabase-js writes them: col=eq.x, gt.x, not.is.null, in.(a,b). */
function filtered(rows, params) {
    let out = rows;
    for (const [col, expr] of params) {
        if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(col)) continue;
        const [op, ...rest] = expr.split('.');
        const arg = rest.join('.');
        if (op === 'eq') out = out.filter((r) => String(r[col]) === arg);
        else if (op === 'gt') out = out.filter((r) => String(r[col]) > arg);
        else if (op === 'in') out = out.filter((r) => arg.slice(1, -1).split(',').includes(String(r[col])));
        else if (op === 'not' && arg === 'is.null') out = out.filter((r) => r[col] != null);
    }
    return out;
}

globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.hostname === '127.0.0.1') return realFetch(url, init);
    if (u.hostname !== 'supabase.test') throw new Error('unexpected outbound request in test');
    const table = u.pathname.split('/').pop();
    const method = init?.method || 'GET';
    const wantsOne = String(new Headers(init?.headers).get('accept') || '').includes('pgrst.object');
    const params = [...u.searchParams.entries()];
    const reply = (rows) => {
        const order = u.searchParams.get('order');
        if (order) { const [col, dir] = order.split(',')[0].split('.'); rows = [...rows].sort((a, b) => (a[col] < b[col] ? -1 : 1) * (dir === 'desc' ? -1 : 1)); }
        if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${rows.length}` } });
        const offset = Number(u.searchParams.get('offset') || 0), limit = u.searchParams.get('limit');
        rows = rows.slice(offset, limit == null ? undefined : offset + Number(limit));
        if (wantsOne) return rows.length === 1 ? json(rows[0]) : json({ code: 'PGRST116', message: 'no single row' }, 406);
        return json(rows);
    };
    if (table === 'puzzle_progress') {
        if (db.down) return json({ message: 'down' }, 500);
        if (method === 'POST') {
            if (db.progressWriteFails) return json({ message: 'write failed' }, 500);
            for (const row of [].concat(JSON.parse(init.body))) db.progress.set(`${row.user_id}|${row.puzzle_type}|${row.difficulty}`, row);
            return json([], 201);
        }
        if (db.progressReadFails) return json({ message: 'read failed' }, 500);
        return reply(filtered([...db.progress.values()], params));
    }
    if (db.down) return json({ message: 'down' }, 500);
    if (table === 'puzzles') return reply(filtered(db.puzzles, params));
    if (table === 'puzzle_path' && db.pathFails) return json({ message: 'path read failed' }, 500);
    // The tail row exists with nextpuzzleid NULL, as in the real table (puzzle_path_single_endpoint)
    if (table === 'puzzle_path') return reply(filtered(Object.entries(db.path).map(([puzzleid, nextpuzzleid]) => ({ puzzleid, nextpuzzleid })), params));
    return json({ code: 'PGRST116', message: 'no rows' }, wantsOne ? 406 : 200);     // puzzle_first_cache and anything else: empty
};

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => realSetInterval(...a).unref();
const { default: express } = await import('express');
const firebase = await import('../config/firebaseAdmin.js');
const { default: endpoints } = await import('../routes/puzzleEndpoints.routes.js');
const { dailyPuzzleCache } = await import('../services/dailyPuzzleCache.js');
const daily = await import('../services/dailyPuzzles.js');
globalThis.setInterval = realSetInterval;

// Firestore: a stand-in that never reaches the network (the reset bookkeeping at the end of a pool writes there).
class FakeRef { async get() { return { exists: false }; } async set() { return {}; } async update() { return {}; } }
Object.defineProperty(firebase.db, 'collection', { configurable: true, value: () => ({ doc: () => new FakeRef() }) });

const app = express();
app.use(express.json());
app.use('/', endpoints);
const server = http.createServer(app);
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); dailyPuzzleCache.redis.disconnect?.(); globalThis.fetch = realFetch; });

const TYPE = 'trivia', LEVEL = 'medium', POOL = 40, SET = 3;          // trivia: 3 puzzles in a day's set
const idOf = (b) => b.puzzleData.puzzleId;
async function press(userId, { type = TYPE, level = LEVEL } = {}) {
    const q = new URLSearchParams({ difficulty: level });
    if (userId !== undefined) { q.set('userId', userId); q.set('email', `${userId}@example.test`); }
    const res = await realFetch(`${base}/fetch-next-puzzle-ios/${type}?${q}`);
    assert.equal(res.status, 200);
    return res.json();
}
async function presses(userId, n, opts) { const out = []; for (let i = 0; i < n; i++) out.push(await press(userId, opts)); return out; }
async function freshDay({ poolSize = POOL, type = TYPE, level = LEVEL } = {}) {
    db.progress.clear(); db.down = false; db.progressReadFails = false; db.progressWriteFails = false;
    seed(type, level, poolSize);
    daily._resetDailyCacheForTests();
    await daily.refreshDailyPuzzles();
}
const todaysSet = (type = TYPE, level = LEVEL) => daily.getDailyPuzzles([type], level).puzzles[type].map((p) => p.puzzleId);

test('the day\'s set is a fixed, small set (3 puzzles), the same however often it is read', async () => {
    await freshDay();
    assert.equal(todaysSet().length, SET);
    assert.deepEqual(todaysSet(), todaysSet());
});

test('a signed-in player pressing Next never gets the same puzzle twice', async () => {
    await freshDay();
    const got = (await presses('player-one', 12)).map(idOf);
    assert.equal(new Set(got).size, 12, `repeats in ${got.join(', ')}`);       // before: A B C A B C A B C ...
});

test('the daily contract holds: a player\'s first Next presses are today\'s set, in order, whoever pressed before', async () => {
    await freshDay();
    const set = todaysSet();
    await presses('early-bird', 2);                                           // before: one counter for everybody, so this moved the set for the next player
    assert.deepEqual((await presses('latecomer', SET)).map(idOf), set);
    assert.deepEqual((await presses('another', SET)).map(idOf), set);
    assert.equal((await press('yet-another')).source, 'daily_cache');
});

test('after finishing the day\'s set, Next moves to the player\'s own regular queue and never returns a puzzle from the set again', async () => {
    await freshDay();
    const set = todaysSet();
    const got = await presses('finisher', SET + 10);
    assert.deepEqual(got.slice(0, SET).map(idOf), set);
    assert.ok(got.slice(0, SET).every((b) => b.source === 'daily_cache'));
    const rest = got.slice(SET);
    assert.ok(rest.every((b) => b.source === 'queue'));
    assert.ok(rest.every((b) => !set.includes(idOf(b))), 'a puzzle from today\'s set came back');
    assert.equal(new Set(got.map(idOf)).size, SET + 10);
});

test('players do not move each other along', async () => {
    await freshDay();
    const set = todaysSet();
    const a = [], b = [];
    for (let i = 0; i < 6; i++) { a.push(idOf(await press('alice'))); b.push(idOf(await press('bob'))); }
    assert.deepEqual(a.slice(0, SET), set);
    assert.deepEqual(b.slice(0, SET), set);
    assert.equal(new Set(a).size, 6);
    assert.equal(new Set(b).size, 6);
});

test('a machine restart (empty memory) does not replay the set a player already had', async () => {
    await freshDay();
    const first = (await presses('restarted', SET + 2)).map(idOf);
    daily._resetDailyCacheForTests();                                         // what a restart or a second machine looks like
    await daily.refreshDailyPuzzles();
    const after = (await presses('restarted', 4)).map(idOf);
    assert.equal(new Set([...first, ...after]).size, first.length + after.length, 'a puzzle came back after the restart');
});

test('a guest (no user id, or the literal "null" the app interpolates) gets a different puzzle each press, not the set in a loop', async () => {
    await freshDay();
    const got = [];
    for (let i = 0; i < 8; i++) got.push(idOf(await press(undefined)));
    for (let i = 0; i < 4; i++) got.push(idOf(await press('null')));
    assert.equal(new Set(got).size, got.length, `repeats in ${got.join(', ')}`);
});

test('a new UTC day starts the set again for a player who finished yesterday\'s, and the set is the same all day', async () => {
    await freshDay();
    const dayOne = todaysSet();
    await presses('daily-habit', SET + 3);
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-02T12:00:00Z') });
    try {
        let dayTwo = null;
        for (let d = 2; d < 20 && !dayTwo; d++) {                              // the set moves with the date (seeded): find a day where it differs
            mock.timers.setTime(Date.parse(`2026-12-${String(d).padStart(2, '0')}T12:00:00Z`));
            daily._resetDailyCacheForTests(); await daily.refreshDailyPuzzles();
            if (todaysSet().join() !== dayOne.join()) dayTwo = todaysSet();
        }
        assert.ok(dayTwo, 'the set never changed with the date');
        daily._resetDailyCacheForTests(); await daily.refreshDailyPuzzles();   // rebuilt on the same day: the same set
        assert.deepEqual(todaysSet(), dayTwo);
        assert.deepEqual((await presses('daily-habit', SET)).map(idOf), dayTwo);
        assert.notEqual((await press('daily-habit')).source, 'daily_cache');
    } finally { mock.timers.reset(); }
});

test('a pool that is used up ends cleanly: it starts over, flagged, and never serves the same puzzle twice in a row', async () => {
    await freshDay({ poolSize: 10, level: 'hard' });
    const got = await presses('marathon', 30, { level: 'hard' });
    assert.ok(got.every((b) => b.success === true && b.puzzleData?.puzzleId));
    // Every puzzle of the path comes out before it starts over (until 2026-12-23 the last two never did: it restarted when
    // fewer than 3 newer puzzles were left).
    assert.equal(new Set(got.slice(0, 10).map(idOf)).size, 10);
    assert.ok(got.some((b) => b.wasReset === true), 'the wrap was not flagged');
    for (let i = 1; i < got.length; i++) assert.notEqual(idOf(got[i]), idOf(got[i - 1]), `press ${i + 1} repeated press ${i}`);
});

// 2026-12-22: an Image Question row pointed to itself and Next returned that puzzle forever.
async function brokenRowAfterTheSet(breakIt) {
    await freshDay();
    const set = todaysSet();
    const k = [...Array(POOL).keys()].map((i) => i + 1).find((i) => i >= 2 && !set.includes(`${TYPE}-${LEVEL}-${i}`) && !set.includes(`${TYPE}-${LEVEL}-${i + 1}`));
    const id = `${TYPE}-${LEVEL}-${k}`;
    breakIt(id);
    const got = (await presses(`broken-${Math.random()}`, SET + 10)).map(idOf);
    return { got, id };
}

test('a puzzle_path row pointing to itself does not trap the player: Next moves on and never repeats', async () => {
    const { got, id } = await brokenRowAfterTheSet((row) => { db.path[row] = row; });
    assert.ok(got.includes(id), 'the broken row was never reached');
    for (let i = 1; i < got.length; i++) assert.notEqual(got[i], got[i - 1], `press ${i + 1} repeated press ${i}`);
    assert.equal(new Set(got).size, got.length, `repeats in ${got.join(', ')}`);
});

test('a puzzle_path row pointing to a deleted puzzle does not stop the player either', async () => {
    const { got, id } = await brokenRowAfterTheSet((row) => { db.path[row] = `${TYPE}-${LEVEL}-deleted`; });
    assert.ok(got.includes(id));
    assert.ok(got.every(Boolean));
    assert.equal(new Set(got).size, got.length, `repeats in ${got.join(', ')}`);
});

test('when the player\'s position cannot be read or saved, no puzzle is served from the set on a guess', async () => {
    await freshDay();
    db.progressReadFails = true;
    assert.notEqual((await press('unknown-position')).source, 'daily_cache');
    db.progressReadFails = false; db.progressWriteFails = true;
    assert.notEqual((await press('unsaved-position')).source, 'daily_cache');
});

test('with Supabase down the app still gets a puzzle (the old rotation), not an error', async () => {
    await freshDay();
    db.down = true;
    const b = await press('storm');
    assert.equal(b.success, true);
    assert.ok(todaysSet().includes(idOf(b)));
});

// 2026-12-23: the queue decided "fewer than 3 left, start over" by counting puzzles with a newer timestamp. Rows appended out of
// timestamp order (anagram/medium: chain position 830 of 156,980 holds the newest puzzle) sent players back to the head there.
// These run on a type without a day's set, so every press is the regular queue (signed in: the player's own; guest: the shared one).
const QTYPE = 'waldopuzzle', QLEVEL = 'medium';
const qid = (i) => `${QTYPE}-${QLEVEL}-${i}`;
function seedQueue(n, timestampOf = (i) => i) {
    db.progress.clear(); db.down = false; db.progressReadFails = false; db.progressWriteFails = false;
    seed(QTYPE, QLEVEL, n);
    for (const p of db.puzzles) {
        if (p.type !== QTYPE || p.difficulty !== QLEVEL) continue;
        const i = Number(p.puzzleid.split('-').pop());
        p.timestamp = new Date(Date.UTC(2026, 0, 1, 0, timestampOf(i))).toISOString();
    }
}
const qpress = (userId) => press(userId, { type: QTYPE, level: QLEVEL });
async function qpresses(userId, n) { const out = []; for (let i = 0; i < n; i++) out.push(await qpress(userId)); return out; }
const chainOrder = (n) => [...Array(n).keys()].map((i) => qid(i + 1));

test('out-of-order timestamps do not restart the queue early: Next follows the chain to its real end (signed in)', async () => {
    // Puzzle 3 of 12 is the newest; 11 and 12 are older than most (the head, puzzle 1, stays the oldest: with no puzzle_first_cache
    // row the head is the earliest puzzle). The old check restarted right after puzzle 3.
    seedQueue(12, (i) => (i === 1 ? 0 : i === 3 ? 500 : i === 11 ? 2 : i === 12 ? 3 : i + 10));
    const got = await qpresses('chain-walker', 13);
    assert.deepEqual(got.slice(0, 12).map(idOf), chainOrder(12), 'not the chain order');
    assert.ok(got.slice(0, 12).every((b) => b.wasReset !== true), 'restarted before the end of the chain');
    assert.equal(idOf(got[12]), qid(1));
    assert.equal(got[12].wasReset, true);
});

test('the shared guest queue follows the chain the same way, out-of-order timestamps or not', async () => {
    seedQueue(8, (i) => (i === 1 ? 0 : 100 - i * 7));                         // after the head, timestamps run backwards along the chain
    const got = await qpresses(undefined, 9);
    assert.deepEqual(got.slice(0, 8).map(idOf), chainOrder(8));
    assert.equal(idOf(got[8]), qid(1));
    assert.equal(got[8].wasReset, true);
});

test('the restart happens exactly where nextpuzzleid is NULL, every lap, and the count is the size of the pool', async () => {
    seedQueue(5);
    const got = await qpresses('laps', 15);
    assert.deepEqual(got.map(idOf), [...chainOrder(5), ...chainOrder(5), ...chainOrder(5)]);
    assert.deepEqual(got.map((b) => b.wasReset === true), [false, false, false, false, false, true, false, false, false, false, true, false, false, false, false]);
    assert.ok(got.every((b) => b.totalPuzzles === 5));
    assert.ok(got.every((b) => !('remainingPuzzles' in b)), 'a "puzzles left" number from timestamps came back');
    assert.match(got[5].resetMessage, /all 5 waldopuzzle puzzles/);
});

test('a puzzle appended to the tail is served before the restart, even with an older timestamp than most', async () => {
    seedQueue(4);
    const first = (await qpresses('appender', 3)).map(idOf);
    // What insertIntoPuzzlePath / auto_add_to_puzzle_path do: the old tail points to the new puzzle, which becomes the tail
    const added = qid(99);
    db.puzzles.push({ puzzleid: added, type: QTYPE, difficulty: QLEVEL, timestamp: new Date(Date.UTC(2026, 0, 1, 0, 1, 30)).toISOString(), question: 'q', answer: 'a', options: [], source: 'unit' });
    db.path[qid(4)] = added; db.path[added] = null;
    const rest = await qpresses('appender', 3);
    assert.deepEqual([...first, ...rest.map(idOf)], [qid(1), qid(2), qid(3), qid(4), added, qid(1)]);
    assert.equal(rest[1].wasReset, undefined);
    assert.equal(rest[2].wasReset, true);
});

test('a row whose puzzle was deleted is skipped along the chain, not by time', async () => {
    seedQueue(6, (i) => (i === 4 ? 999 : i));                                 // by time, 3 would be followed by 5; by the chain, by 4
    db.puzzles = db.puzzles.filter((p) => p.puzzleid !== qid(3));             // 2 -> 3 (deleted, its path row left) -> 4
    const got = (await qpresses('skipper', 6)).map(idOf);
    assert.deepEqual(got, [qid(1), qid(2), qid(4), qid(5), qid(6), qid(1)]);
});

test('a failed puzzle_path read is not the end of the chain: the player keeps their place', async () => {
    seedQueue(6);
    await qpresses('steady', 3);
    const key = `steady|${QTYPE}|${QLEVEL}`;
    const saved = db.progress.get(key)?.current_puzzle_id;
    db.pathFails = true;
    try {
        const res = await realFetch(`${base}/fetch-next-puzzle-ios/${QTYPE}?difficulty=${QLEVEL}&userId=steady&email=steady%40example.test`);
        const body = await res.json();
        assert.notEqual(body.wasReset, true);
        assert.notEqual(body.puzzleData?.puzzleId, qid(1), 'a failed read sent the player back to the head');
    } finally { db.pathFails = false; }
    assert.equal(db.progress.get(key)?.current_puzzle_id, saved, 'the position moved on a failed read');
    assert.equal(idOf(await qpress('steady')), qid(4));
});
