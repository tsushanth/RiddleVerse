// POST /api/push-preferences/digest: digest opt-out / opt-in. The database and the sign-in check are faked; nothing is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';

process.env.DOCKER_BUILD = 'true';
process.env.SUPABASE_URL = 'http://supabase.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
delete process.env.FAILURE_REPORTER_KEY;
console.error = () => {};
console.log = () => {};

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => realSetInterval(...a).unref();
const { default: express } = await import('express');
const { createDigestPreferenceHandler } = await import('../routes/pushOptOut.routes.js');
const { digestPreferenceLimiter } = await import('../config/middleware.js');
const { loadOptOuts, isOptedOut } = await import('../services/pushOptOuts.js');
globalThis.setInterval = realSetInterval;

const UID = 'AbCdEfGhIjKlMnOpQrStUvWxYz12';
let calls = [];
let failWrites = false;
const db = {
    from(table) {
        const q = { filters: [] };
        return {
            upsert: async (row, opts) => { calls.push({ table, op: 'upsert', row, opts }); return { error: failWrites ? { message: 'x' } : null }; },
            delete: () => {
                const d = { eq: (c, v) => { q.filters.push([c, v]); return d; }, then: (ok) => { calls.push({ table, op: 'delete', filters: q.filters }); return Promise.resolve({ error: failWrites ? { message: 'x' } : null }).then(ok); } };
                return d;
            },
        };
    },
};
const verifyCaller = async (req) => (req.headers.authorization === 'Bearer good' ? { uid: UID, email: 'p@example.test' } : null);

const app = express();
app.use(express.json());
app.post('/api/push-preferences/digest', digestPreferenceLimiter, createDigestPreferenceHandler({ getDb: () => db, verifyCaller }));
const server = http.createServer(app);
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());
const post = async (body, headers = {}) => {
    const r = await fetch(base + '/api/push-preferences/digest', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
};

test('opt out by device token needs no sign-in and upserts one token row', async () => {
    calls = [];
    const r = await post({ optedOut: true, fcmToken: 'tok-1', source: 'android' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { success: true, optedOut: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].table, 'push_opt_outs');
    assert.deepEqual(calls[0].row, { notification_type: 'remix_digest', subject_kind: 'token', subject: 'tok-1', source: 'android' });
    assert.equal(calls[0].opts.ignoreDuplicates, true); // keeps the first opt-out time
});

test('opt back in deletes the row', async () => {
    calls = [];
    const r = await post({ optedOut: false, fcmToken: 'tok-1' });
    assert.equal(r.status, 200);
    assert.deepEqual(calls, [{ table: 'push_opt_outs', op: 'delete', filters: [['notification_type', 'remix_digest'], ['subject_kind', 'token'], ['subject', 'tok-1']] }]);
});

test('by account: only the verified owner of that uid', async () => {
    calls = [];
    assert.equal((await post({ optedOut: true, userId: UID })).status, 401);
    assert.equal((await post({ optedOut: true, userId: 'SomeoneElse0000000000000000a' }, { authorization: 'Bearer good' })).status, 403);
    assert.equal(calls.length, 0);
    const ok = await post({ optedOut: true, userId: UID, fcmToken: 'tok-2' }, { authorization: 'Bearer good' });
    assert.equal(ok.status, 200);
    assert.deepEqual(calls.map((c) => [c.row.subject_kind, c.row.subject]), [['token', 'tok-2'], ['user', UID]]);
});

test('bad input is refused before any write', async () => {
    calls = [];
    for (const body of [{}, { fcmToken: 't' }, { optedOut: 'yes', fcmToken: 't' }, { optedOut: true }, { optedOut: true, fcmToken: '' },
        { optedOut: true, fcmToken: 'x'.repeat(4097) }, { optedOut: true, fcmToken: 7 }, { optedOut: true, userId: 'a b' },
        { optedOut: true, fcmToken: 't', source: 'admin' }, { optedOut: true, fcmToken: 't', source: 'fax' }]) {
        assert.equal((await post(body)).status, 400, JSON.stringify(body).slice(0, 60));
    }
    assert.equal(calls.length, 0);
});

test('a failed write answers 500', async () => {
    failWrites = true;
    try { assert.equal((await post({ optedOut: true, fcmToken: 't' })).status, 500); } finally { failWrites = false; }
});

test('server.js mounts the route with its rate limiter', () => {
    const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
    assert.match(src, /app\.post\('\/api\/push-preferences\/digest', digestPreferenceLimiter, createDigestPreferenceHandler\(\)\)/);
    assert.ok(src.indexOf("'/api/push-preferences/digest'") < src.indexOf('app.use(createMissingApiRouter());'));
});

test('loadOptOuts pages through every row and isOptedOut matches token or account', async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({ subject_kind: i % 2 ? 'user' : 'token', subject: `s${i}` }));
    const ranges = [];
    const fake = { from: () => { let res; const q = { select: () => q, eq: () => q, order: () => q, range: (a, b) => { ranges.push([a, b]); res = { data: rows.slice(a, b + 1), error: null }; return q; }, then: (ok) => Promise.resolve(res).then(ok) }; return q; } };
    const o = await loadOptOuts(fake, 'remix_digest');
    assert.equal(o.error, null);
    assert.deepEqual(ranges, [[0, 999], [1000, 1999]]);
    assert.equal(o.tokens.size + o.users.size, 1500);
    assert.equal(isOptedOut(o, { fcm_token: 's0', user_id: null }), true);
    assert.equal(isOptedOut(o, { fcm_token: 'zz', user_id: 's1' }), true);
    assert.equal(isOptedOut(o, { fcm_token: 's1', user_id: 's0' }), false);
});
