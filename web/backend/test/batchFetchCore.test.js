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
const db = { progress: [], upserts: [], queries: [] };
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
        return json(db.progress);
    }
    if (table === 'puzzle_path') {
        const id = (u.searchParams.get('puzzleid') || '').replace('eq.', '');
        return json(next[id] ? [{ nextpuzzleid: next[id] }] : []);
    }
    if (table === 'puzzles') {
        const inList = u.searchParams.get('puzzleid');
        if (inList?.startsWith('in.')) return json(inList.slice(4, -1).split(',').map((puzzleid) => ({ puzzleid, type: 'math', question: 'q', answer: 'a' })));
        return json([{ puzzleid: 'p1' }]); // "first puzzle of the path"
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
const reset = () => { _resetReadQuotaForTests(); fsCalls = 0; legacy = null; fsFails = false; db.progress = []; db.upserts = []; db.queries = []; };
const batch = async () => (await realFetch(`${base}/batch-fetch-puzzles`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'u1', puzzleTypes: ['math'], puzzlesPerType: 2 }) })).json();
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
