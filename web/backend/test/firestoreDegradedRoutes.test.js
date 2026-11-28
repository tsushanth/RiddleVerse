// When Firestore is used up or down, a request that needs it costs that feature, never a 500 or a hang: the answer is
// marked `degraded`, the breaker stops further calls reaching the SDK, and a 5xx that is only Firestore being degraded is
// not reported as a new server failure. Fakes only: nothing real is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync } from 'node:crypto';

process.env.DOCKER_BUILD = 'true';
process.env.SUPABASE_URL = 'http://supabase.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
const ADMIN = 'unit-test-admin-key-0123456789';
process.env.ADMIN_KEY = ADMIN;
console.log = () => {}; console.error = () => {}; console.warn = () => {};
process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({
    type: 'service_account', project_id: 'unit-test', client_email: 'test@unit-test.iam.gserviceaccount.com',
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('http://127.0.0.1')) return realFetch(url, init);
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
};
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => realSetInterval(...a).unref();
const { default: express } = await import('express');
const firebase = await import('../config/firebaseAdmin.js');
const { default: account } = await import('../routes/account.routes.js');
const { errorHandler, createUnhandled5xxReporter } = await import('../middleware/errorHandler.js');
const { firestoreFeature } = await import('../middleware/firestoreFeature.js');
const { default: usageRoutes } = await import('../routes/firestoreUsage.routes.js');
const { gateway } = await import('../utils/firestoreGateway.js');
const { installFirestoreQuotaGuard } = await import('../utils/firestoreQuotaGuard.js');
const identity = await import('../auth/verifyIdentity.js');
identity.__setDeps({ getFirebaseAuth: async () => ({ verifyIdToken: async (email) => ({ uid: 'u', email, email_verified: true }) }) });
globalThis.setInterval = realSetInterval;

// A document class behind the real guard: its behaviour is scripted, and sdkCalls proves whether the SDK was reached.
let sdkCalls = 0, mode = 'quota';
class FakeRef {
    async get() { sdkCalls += 1; if (mode === 'quota') throw Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 }); return { exists: false }; }
    async set() { sdkCalls += 1; if (mode === 'quota') throw Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 }); return {}; }
}
installFirestoreQuotaGuard({ DocumentReference: FakeRef }, () => {});
Object.defineProperty(firebase.db, 'collection', { configurable: true, value: () => ({ doc: () => new FakeRef() }) });

const reported = [];
const app = express();
app.use(createUnhandled5xxReporter((req, err, status) => reported.push([req.path, status])));
app.use(express.json());
app.use(firestoreFeature);
app.use('/', account);
app.use('/api/admin', usageRoutes);
// A handler of the kind that catches and answers 500 itself, and one that lets the error through.
app.get('/needs-firestore-500', async (req, res) => { try { await new FakeRef().get(); res.json({}); } catch { res.status(500).json({ error: 'x' }); } });
app.get('/needs-firestore-throw', async (req, res, next) => { try { await new FakeRef().get(); res.json({}); } catch (e) { next(e); } });
app.get('/real-bug-500', (req, res) => res.status(500).json({ error: 'bug' }));
app.use(errorHandler);
const server = http.createServer(app);
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); globalThis.fetch = realFetch; });
const reset = () => { gateway._reset(); sdkCalls = 0; mode = 'quota'; reported.length = 0; };
const json = (r) => r.json();
const settle = () => new Promise((r) => setTimeout(r, 30)); // the 'finish' hook runs just after the client has the answer

test('saving preferences while Firestore is out of quota answers 503 degraded with Retry-After, not a 500', async () => {
    reset();
    const r = await realFetch(`${base}/save-user-preferences`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@example.test', topics: ['x'] }) });
    assert.equal(r.status, 503);
    assert.equal(r.headers.get('retry-after'), '60');
    assert.equal((await json(r)).degraded, true);
    await settle();
    assert.deepEqual(reported, []);
});

test('an error that reaches the global handler becomes 503 degraded and is not reported as a server failure', async () => {
    reset();
    const r = await realFetch(`${base}/needs-firestore-throw`);
    assert.equal(r.status, 503);
    assert.equal((await json(r)).degraded, true);
    await settle();
    assert.deepEqual(reported, []);
});

test('after the first quota error the breaker answers for the SDK: 30 further requests make no SDK call', async () => {
    reset();
    for (let i = 0; i < 30; i++) await realFetch(`${base}/needs-firestore-throw`);
    assert.equal(sdkCalls, 1);
    assert.equal(gateway.snapshot().breaker.reads.state, 'open');
    assert.equal(gateway.snapshot().refused.breaker, 29);
});

test('a handler that catches and answers 500 itself is not reported while the 500 is only Firestore being degraded', async () => {
    reset();
    assert.equal((await realFetch(`${base}/needs-firestore-500`)).status, 500);
    await settle();
    assert.deepEqual(reported, []);
    // ...but a real bug still is.
    assert.equal((await realFetch(`${base}/real-bug-500`)).status, 500);
    await settle();
    assert.deepEqual(reported, [['/real-bug-500', 500]]);
});

test('Firestore calls are attributed to the route that made them, after the body parser', async () => {
    reset(); mode = 'ok';
    await realFetch(`${base}/needs-firestore-throw`);
    await realFetch(`${base}/needs-firestore-throw`);
    const f = gateway.snapshot().features.find((x) => x.feature === 'GET /needs-firestore-throw');
    assert.equal(f?.reads, 2);
});

test('rewards and badges answer "unavailable" without any SDK call while the breaker is open', async () => {
    reset();
    await realFetch(`${base}/needs-firestore-throw`);            // opens the breaker
    const before = sdkCalls;
    const r = await realFetch(`${base}/get-user-rewards-badges?email=nobody%40example.test`, { headers: { authorization: 'Bearer nobody@example.test' } });
    assert.equal(r.status, 200);
    assert.deepEqual(await json(r), { rewards: [], badges: [], unavailable: true });
    assert.equal(sdkCalls, before);
});

test('the breaker state and the budget are readable with the admin key and nowhere else', async () => {
    reset();
    await realFetch(`${base}/needs-firestore-throw`);            // opens the read breaker
    assert.equal((await realFetch(`${base}/api/admin/firestore-usage`)).status, 401);
    assert.equal((await realFetch(`${base}/api/admin/firestore-usage`, { headers: { 'x-admin-key': 'wrong' } })).status, 401);
    const r = await realFetch(`${base}/api/admin/firestore-usage`, { headers: { 'x-admin-key': ADMIN } });
    assert.equal(r.status, 200);
    const b = await json(r);
    assert.equal(b.breaker.reads.state, 'open');
    assert.equal(b.breaker.reads.reason, 'quota');
    assert.equal(b.reads.limit, 50000);
    assert.equal(b.reads.budget, 40000);
});
