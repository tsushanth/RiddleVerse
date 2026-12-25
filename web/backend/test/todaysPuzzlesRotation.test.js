// GET /api/daily-puzzle-cache/todays-puzzles/:type returned the head of the type's 50 oldest puzzles, so the same five every day
// and every session (the app fills a type's first queue from it, count=5). Owner decision 2026-11-30: rotate by date.
// The window is a pure function of the UTC date and the pool: the same for every player and machine on one date (the daily
// contract), different on the next. Redis and Supabase are faked; nothing real is contacted.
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

// ---- Supabase faked at the HTTP layer: 50 trivia/medium puzzles (the cache size), and a small pool for the edge cases ----
const db = { puzzles: [] };
const seed = (type, difficulty, n) => {
    db.puzzles = db.puzzles.filter((p) => !(p.type === type && p.difficulty === difficulty));
    for (let i = 1; i <= n; i++) db.puzzles.push({ puzzleid: `${type}-${difficulty}-${String(i).padStart(2, '0')}`, type, difficulty, timestamp: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), question: `q${i}`, answer: 'a', options: [] });
};
const realFetch = globalThis.fetch;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.hostname === '127.0.0.1') return realFetch(url, init);
    if (u.hostname !== 'supabase.test') throw new Error('unexpected outbound request in test');
    const table = u.pathname.split('/').pop();
    if (table !== 'puzzles') return json([]);
    let rows = db.puzzles;
    for (const [col, expr] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(col)) continue;
        const [op, ...rest] = expr.split('.'); const arg = rest.join('.');
        if (op === 'eq') rows = rows.filter((r) => String(r[col]) === arg);
        else if (op === 'in') rows = rows.filter((r) => arg.slice(1, -1).split(',').includes(String(r[col])));
        else if (col === 'or' && expr === '(status.is.null,status.neq.retired)') rows = rows.filter((r) => r.status == null || r.status !== 'retired');
    }
    rows = [...rows].sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
    if ((init?.method || 'GET') === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${rows.length}` } });
    const limit = u.searchParams.get('limit');
    return json(limit == null ? rows : rows.slice(0, Number(limit)));
};

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => realSetInterval(...a).unref();
const { default: express } = await import('express');
const firebase = await import('../config/firebaseAdmin.js');
const { default: cacheRoutes } = await import('../routes/dailyPuzzleCache.routes.js');
const svc = await import('../services/dailyPuzzleCache.js');
const { dailyPuzzleCache } = svc;
const windowForDate = (...a) => svc.windowForDate(...a);        // looked up per call: on a build without it, the tests fail instead of the file not loading
const WINDOW_STRIDE = () => svc.WINDOW_STRIDE;
globalThis.setInterval = realSetInterval;

// Redis, in memory (the real client retries for ever without a server). Firestore: never reachable, and counted.
const realRedis = dailyPuzzleCache.redis;
const kv = new Map();
dailyPuzzleCache.redis = {
    get: async (k) => kv.get(k) ?? null,
    set: async (k, v) => { kv.set(k, String(v)); return 'OK'; },
    setex: async (k, _s, v) => { kv.set(k, String(v)); return 'OK'; },
    ttl: async () => 3600,
};
let firestoreCalls = 0;
Object.defineProperty(firebase.db, 'collection', { configurable: true, value: () => { firestoreCalls += 1; throw new Error('Firestore must not be used'); } });

const app = express();
app.use(express.json());
app.use('/api/daily-puzzle-cache', cacheRoutes);
const server = http.createServer(app);
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); realRedis.disconnect?.(); globalThis.fetch = realFetch; });

const DAY_MS = 86_400_000;
const noon = (day) => (day + 0.5) * DAY_MS;                       // midday UTC of an epoch day
const ids = (puzzles) => puzzles.map((p) => p.id ?? p);
const pool = (n) => Array.from({ length: n }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);

test('the window moves by 5 a day through the pool: three consecutive dates give three different windows', () => {
    const p = pool(50), d = 20_422;
    const [a, b, c] = [0, 1, 2].map((i) => windowForDate(p, 5, noon(d + i)));
    assert.equal(a.length, 5);
    for (const w of [a, b, c]) assert.equal(new Set(w).size, 5);
    assert.notDeepEqual(a, b); assert.notDeepEqual(b, c); assert.notDeepEqual(a, c);
    assert.equal(a.filter((x) => b.includes(x)).length, 0);            // disjoint while the pool is at least twice the window
    assert.equal(b.filter((x) => c.includes(x)).length, 0);
    assert.equal(WINDOW_STRIDE(), 5);
});

test('the same date gives the same window however often and whenever in the day it is asked', () => {
    const p = pool(50), d = 20_500;
    const first = windowForDate(p, 5, d * DAY_MS);                    // 00:00:00.000 UTC
    for (const t of [d * DAY_MS + 1, noon(d), (d + 1) * DAY_MS - 1]) assert.deepEqual(windowForDate(p, 5, t), first);
    assert.notDeepEqual(windowForDate(p, 5, (d + 1) * DAY_MS), first);   // and it moves at UTC midnight, like the daily puzzle
});

test('over 10 days every puzzle of a 50-pool is served once, then the cycle repeats; windows wrap at the end of the pool', () => {
    const p = pool(50), d = 21_000;
    const seen = [];
    for (let i = 0; i < 10; i++) seen.push(...windowForDate(p, 5, noon(d + i)));
    assert.equal(new Set(seen).size, 50);
    assert.deepEqual(windowForDate(p, 5, noon(d + 10)), windowForDate(p, 5, noon(d)));
    const q = pool(12), starts = [...Array(12).keys()].map((i) => windowForDate(q, 5, noon(d + i)));
    const wrapped = starts.find((w) => w.includes('p12') && w.includes('p01') && w.indexOf('p12') < w.indexOf('p01'));
    assert.ok(wrapped, 'no window wrapped past the end of the pool');
    assert.equal(new Set(wrapped).size, 5);
});

test('pools of 5 or fewer are served whole in their own order; 6 to 9 still differ from day to day', () => {
    for (const n of [1, 3, 5]) for (const d of [20_000, 20_001, 20_002]) assert.deepEqual(windowForDate(pool(n), 5, noon(d)), pool(n));
    for (const n of [6, 7, 8, 9]) {
        const p = pool(n);
        for (let d = 20_000; d < 20_020; d++) {
            const a = windowForDate(p, 5, noon(d)), b = windowForDate(p, 5, noon(d + 1));
            assert.equal(a.length, 5);
            assert.notDeepEqual([...a].sort(), [...b].sort(), `pool ${n}: day ${d} and ${d + 1} are the same five`);
        }
    }
});

test('count is respected (1 to 100), and asking for everything returns the whole pool', () => {
    const p = pool(50);
    assert.equal(windowForDate(p, 1, noon(20_000)).length, 1);
    assert.equal(windowForDate(p, 12, noon(20_000)).length, 12);
    assert.equal(windowForDate(p, 100, noon(20_000)).length, 50);
    assert.equal(windowForDate(p, null, noon(20_000)).length, 50);
    assert.deepEqual(windowForDate([], 5, noon(20_000)), []);
});

async function todays(type = 'trivia', level = 'medium', count = 5) {
    const res = await realFetch(`${base}/api/daily-puzzle-cache/todays-puzzles/${type}?difficulty=${level}&count=${count}`);
    assert.equal(res.status, 200);
    return res.json();
}

test('the route: three consecutive simulated dates return three different fives, each the same for every caller that day', async () => {
    seed('trivia', 'medium', 50);
    const day = Math.floor(Date.parse('2026-12-03T00:00:00Z') / DAY_MS);
    mock.timers.enable({ apis: ['Date'], now: noon(day) });
    try {
        const perDay = [];
        for (let i = 0; i < 3; i++) {
            mock.timers.setTime(noon(day + i));
            const first = await todays();                              // builds the day's cache from Supabase
            assert.equal(first.metadata.source, 'fresh_build');
            const second = await todays();                             // served from the cache
            assert.equal(second.metadata.source, 'cache');
            const other = await todays('trivia', 'medium', 5);
            assert.deepEqual(ids(second.puzzles), ids(first.puzzles));
            assert.deepEqual(ids(other.puzzles), ids(first.puzzles));
            assert.equal(first.totalPuzzles, 50);
            perDay.push(ids(first.puzzles));
        }
        assert.equal(new Set(perDay.flat()).size, 15, `windows overlap: ${JSON.stringify(perDay)}`);
        assert.ok(perDay.every((w) => w.length === 5));
        assert.ok(!perDay[0].includes('trivia-medium-01') || !perDay[1].includes('trivia-medium-01'));
    } finally { mock.timers.reset(); }
    assert.equal(firestoreCalls, 0);
});

test('the route: the cached pool and the window agree on a cache hit and on a fresh build, and count=3 is the first 3 of that day\'s window', async () => {
    kv.clear(); seed('trivia', 'medium', 50);
    const day = Math.floor(Date.parse('2026-12-10T00:00:00Z') / DAY_MS);
    mock.timers.enable({ apis: ['Date'], now: noon(day) });
    try {
        const five = await todays('trivia', 'medium', 5);
        const three = await todays('trivia', 'medium', 3);
        assert.deepEqual(ids(three.puzzles), ids(five.puzzles).slice(0, 3));
        assert.equal(five.remainingPuzzles, 45);
    } finally { mock.timers.reset(); }
});

// 2026-12-24: rows marked status 'retired' (Word Prefixes lists of acronym junk such as "ncr") are kept but never served.
test('the route: retired puzzles are left out of the day\'s pool', async () => {
    kv.clear(); seed('wordprefix', 'easy', 12);
    const retired = new Set(['wordprefix-easy-01', 'wordprefix-easy-05', 'wordprefix-easy-09']);
    for (const p of db.puzzles) if (retired.has(p.puzzleid)) p.status = 'retired';
    const res = await todays('wordprefix', 'easy', 100);
    assert.equal(res.totalPuzzles, 9);
    assert.ok(res.puzzles.every((p) => !retired.has(p.puzzleId ?? p.puzzleid ?? p.id)), JSON.stringify(res.puzzles.map((p) => p.puzzleId ?? p.puzzleid)));
});
