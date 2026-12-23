// Core play must not depend on Firestore, nor degrade when our own Firestore budget is used up. /batch-fetch-puzzles keeps the
// player's position in Supabase: with Firestore refused (budget used up, or an open breaker) the player gets the NEXT puzzles of
// each path, not the first ones again. A position that only exists in Firestore is read once (exempt from the budget) and moved.
// Fakes only: nothing real is contacted.
import test from 'node:test';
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

// Supabase, faked at the HTTP layer: a path p5 -> p6 -> p7 -> (end); p1 is the first puzzle; progress rows are scripted.
const db = { progress: [], progressByUser: {}, progressError: false, noPuzzles: false, upserts: [], queries: [] };
const realFetch = globalThis.fetch;
const next = { p1: 'p2', p2: 'p3', p5: 'p6', p6: 'p7' };
globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.hostname === '127.0.0.1') return realFetch(url, init);
    if (u.hostname !== 'supabase.test') throw new Error('unexpected outbound request in test');
    const table = u.pathname.split('/').pop();
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    db.queries.push(`${init?.method || 'GET'} ${table}?${u.searchParams.toString()}`);
    if (table === 'puzzle_progress') {
        if (init?.method === 'POST') { db.upserts.push(JSON.parse(init.body)); return json([], 201); }
        if (db.progressError) return json({ message: 'boom' }, 500);
        const who = (u.searchParams.get('user_id') || '').replace('eq.', '');
        return json(db.progressByUser[who] ?? db.progress);
    }
    if (table === 'puzzle_first_cache') return db.cacheHead ? json({ first_puzzleid: db.cacheHead }) : json({ code: 'PGRST116', message: 'no rows' }, 406);
    if (table === 'puzzle_path') {
        if (db.pathError) return json({ message: 'path read failed' }, 500);
        const id = (u.searchParams.get('puzzleid') || '').replace('eq.', '');
        return json(next[id] ? [{ nextpuzzleid: next[id] }] : []);
    }
    if (table === 'puzzles') {
        const inList = u.searchParams.get('puzzleid');
        if (inList?.startsWith('in.')) return json(inList.slice(4, -1).split(',').map((puzzleid) => ({ puzzleid, type: 'math', question: 'q', answer: 'a' })));
        return json(db.noPuzzles ? [] : [{ puzzleid: 'p1' }]); // "first puzzle of the path"
    }
    return json([]);
};
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => realSetInterval(...a).unref();
const { default: express } = await import('express');
const firebase = await import('../config/firebaseAdmin.js');
const { default: endpoints } = await import('../routes/puzzleEndpoints.routes.js');
const { dailyPuzzleCache } = await import('../services/dailyPuzzleCache.js');
const { gateway } = await import('../utils/firestoreGateway.js');
const { legacyPositions, EXEMPT_PER_MINUTE } = await import('../services/batchProgress.js');
const { installFirestoreQuotaGuard, _resetReadQuotaForTests } = await import('../utils/firestoreQuotaGuard.js');
const { firestoreRead } = await import('../utils/firestoreBestEffort.js');
globalThis.setInterval = realSetInterval;

// A Firestore document behind the real guard; legacy position scripted.
let fsCalls = 0, legacy = null, fsFails = false;
class FakeRef { async get() { fsCalls += 1; if (fsFails) throw Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 }); return legacy ? { exists: true, data: () => ({ lastPuzzleProgress: legacy }) } : { exists: false }; } async set() { return {}; } }
installFirestoreQuotaGuard({ DocumentReference: FakeRef }, () => {});
Object.defineProperty(firebase.db, 'collection', { configurable: true, value: () => ({ doc: () => new FakeRef() }) });

const app = express();
app.use(express.json());
app.use('/', endpoints);
const server = http.createServer(app);
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); dailyPuzzleCache.redis.disconnect?.(); globalThis.fetch = realFetch; });
const reset = () => { db.cacheHead = null; db.pathError = false; legacyPositions._clear(); db.progressByUser = {}; db.progressError = false; db.noPuzzles = false; _resetReadQuotaForTests(); fsCalls = 0; legacy = null; fsFails = false; db.progress = []; db.upserts = []; db.queries = []; };
const batch = async (userId = 'u1', types = ['math']) => (await realFetch(`${base}/batch-fetch-puzzles`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId, puzzleTypes: types, puzzlesPerType: 2 }) })).json();
const ids = (b) => b.puzzleData.math.map((p) => p.puzzleid);
const usedUpBudget = () => gateway.setShared({ others: { reads: 45_000, writes: 0, deletes: 0 } });

test('with the position in Supabase and Firestore\'s budget used up, the player gets the next puzzles and Firestore is not touched', async () => {
    reset(); usedUpBudget();
    db.progress = [{ puzzle_type: 'batch:math', current_puzzle_id: 'p5' }];
    const b = await batch();
    assert.equal(b.success, true);
    assert.deepEqual(ids(b), ['p6', 'p7']);
    assert.equal(fsCalls, 0);
    assert.equal(db.upserts.length, 1);
    assert.deepEqual(db.upserts[0].map((r) => [r.puzzle_type, r.current_puzzle_id, r.difficulty]), [['batch:math', 'p7', 'medium']]);
});

test('with Firestore\'s breaker open (quota error) the same: next puzzles, position saved, no Firestore call', async () => {
    reset(); fsFails = true;
    await firestoreRead(() => new FakeRef().get()).catch(() => {});      // opens the read breaker
    assert.equal(gateway.snapshot().breaker.reads.state, 'open');
    const before = fsCalls;
    db.progress = [{ puzzle_type: 'batch:math', current_puzzle_id: 'p5' }];
    assert.deepEqual(ids(await batch()), ['p6', 'p7']);
    assert.equal(fsCalls, before);
});

test('a position that only exists in Firestore is read once, even with the budget used up, and moved to Supabase', async () => {
    reset(); usedUpBudget();
    legacy = { math_medium: 'p5' };
    assert.deepEqual(ids(await batch()), ['p6', 'p7']);                  // continues, does not restart from the first puzzle
    assert.equal(fsCalls, 1);
    assert.deepEqual(db.upserts[0].map((r) => [r.puzzle_type, r.current_puzzle_id]), [['batch:math', 'p7']]);
    // The budget still sheds every other Firestore read:
    await assert.rejects(firestoreRead(() => new FakeRef().get()), (e) => e.firestoreDegraded === 'budget');
    assert.equal(fsCalls, 1);
});

test('a player never seen before simply starts at the first puzzle, and the position is saved', async () => {
    reset();
    const b = await batch();
    assert.equal(b.success, true);
    assert.deepEqual(ids(b), ['p2', 'p3']);
    assert.equal(db.upserts.length, 1);
});

test('only a real Firestore outage on a never-migrated position starts from the beginning; everything else still works', async () => {
    reset(); fsFails = true; legacy = { math_medium: 'p5' };
    const b = await batch();                                             // the migration read fails: start of the path
    assert.equal(b.success, true);
    assert.deepEqual(ids(b), ['p2', 'p3']);
    assert.equal(gateway.snapshot().breaker.reads.state, 'open');
});

test('a type that serves no puzzles (so never gets a Supabase row) reads the old position ONCE per player, not on every call', async () => {
    reset(); legacy = {};                                           // the player has a Firestore document with no position for this type
    db.noPuzzles = true;
    for (let i = 0; i < 12; i++) assert.equal((await batch('u-empty', ['crossword'])).success, true);
    assert.equal(fsCalls, 1);
    assert.equal(db.upserts.length, 0);
});

test('while the position query fails, Firestore is not read at all: "no row" means "unknown", and the player still gets puzzles', async () => {
    reset(); legacy = { math_medium: 'p5' }; db.progressError = true;
    for (let i = 0; i < 10; i++) { const b = await batch('u-err'); assert.equal(b.success, true); assert.ok(ids(b).length > 0); }
    assert.equal(fsCalls, 0);
});

test('fresh random userIds cannot burn the quota through the exempt door: at most 30 exempt reads a minute, and a refused player starts from the start, alone', async () => {
    reset(); usedUpBudget(); legacy = { math_medium: 'p5' };
    db.progressByUser['known'] = [{ puzzle_type: 'batch:math', current_puzzle_id: 'p5' }];
    const failures = [];
    for (let i = 0; i < 200; i++) {
        const b = await batch(`random-${Math.random().toString(36).slice(2)}-${i}`);
        if (!b.success) failures.push(i);
    }
    assert.deepEqual(failures, [], 'every request is answered');
    assert.equal(fsCalls, EXEMPT_PER_MINUTE);                         // the exempt reads, then the budget sheds the rest
    assert.equal(gateway.snapshot().refused.budget, 200 - EXEMPT_PER_MINUTE);
    // A player whose position is in Supabase is untouched by any of this: next puzzles, not a restart.
    assert.deepEqual(ids(await batch('known')), ['p6', 'p7']);
    assert.equal(fsCalls, EXEMPT_PER_MINUTE);
});

test('past the cap the legacy read is an ordinary read: counted toward the budget like any other', async () => {
    reset(); legacy = {};
    const before = gateway.snapshot().thisMachine.reads;
    for (let i = 0; i < EXEMPT_PER_MINUTE + 20; i++) await batch(`u-count-${i}`);
    assert.equal(fsCalls, EXEMPT_PER_MINUTE + 20);
    assert.equal(gateway.snapshot().thisMachine.reads - before, EXEMPT_PER_MINUTE + 20);
});

test('a self-loop or a loop back in puzzle_path ends the walk and starts over at the head once, instead of serving the same puzzle again', async () => {
    reset();
    db.progress = [{ puzzle_type: 'batch:math', current_puzzle_id: 'p5' }];
    try {
        next.p5 = 'p5';                                                  // before: ['p5', 'p5'] forever
        assert.deepEqual(ids(await batch()), ['p1', 'p2']);              // starts over at the head (p1)
        next.p5 = 'p6'; next.p6 = 'p5';                                  // two-row loop; before: ['p6', 'p5'], then p6, p5, ...
        db.upserts = [];
        assert.deepEqual(ids(await batch()), ['p6', 'p1']);
    } finally { next.p5 = 'p6'; next.p6 = 'p7'; }
});

// 2026-12-23: the wrap goes to the same head Next uses (puzzle_first_cache, else the earliest puzzle). Earliest-by-time alone is
// mid-chain in some groups (crossword/easy), so a wrap there skipped the start of the chain.
test('at the end of the chain the walk starts over at the puzzle_first_cache head when there is one, else the earliest puzzle', async () => {
    reset();
    db.progress = [{ puzzle_type: 'batch:math', current_puzzle_id: 'p6' }];
    db.cacheHead = 'p5';
    let b = await batch();
    assert.deepEqual(ids(b), ['p7', 'p5']);
    assert.deepEqual(b.resetNotification?.resetTypes, ['math']);
    reset();
    db.progress = [{ puzzle_type: 'batch:math', current_puzzle_id: 'p6' }];
    assert.deepEqual(ids(await batch()), ['p7', 'p1']);
});

test('a failed puzzle_path read is not the end of the chain: no wrap, no reset, the position is not moved back', async () => {
    reset();
    db.progress = [{ puzzle_type: 'batch:math', current_puzzle_id: 'p5' }];
    db.pathError = true;
    const b = await batch();
    assert.equal(b.resetNotification, undefined);
    assert.deepEqual(b.puzzleData.math, []);
    assert.equal(db.upserts.length, 0);
});
