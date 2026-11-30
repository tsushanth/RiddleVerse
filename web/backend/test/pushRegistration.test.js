// Token registration for the push campaign: the install id and the app language are stored, an older database
// without the new column still accepts the token, and a malformed install id never breaks registration.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.DOCKER_BUILD = 'true';
process.env.SUPABASE_URL = 'http://supabase.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_KEY = 'test-service-key';

const calls = [];
let missingColumns = new Set();
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('http://supabase.test')) {
        const body = init?.body ? JSON.parse(init.body) : null;
        calls.push({ url: String(url), method: init?.method || 'GET', body });
        const row = Array.isArray(body) ? body[0] : body;
        for (const col of missingColumns) {
            if (row && col in row) return new Response(JSON.stringify({ message: `Could not find the '${col}' column of 'user_notification_tokens' in the schema cache` }), { status: 400, headers: { 'content-type': 'application/json' } });
        }
        return new Response('[]', { status: init?.method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } });
    }
    return realFetch(url, init);
};
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => realSetInterval(...a).unref();
const { default: express } = await import('express');
const { storeFCMToken } = await import('../services/dailyPuzzleService.js');
const { registerFcmTokenHandler } = await import('../routes/dailyPuzzles.routes.js');
globalThis.setInterval = realSetInterval;

const app = express();
app.use(express.json());
app.post('/register-fcm-token', registerFcmTokenHandler);
const server = http.createServer(app);
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); globalThis.fetch = realFetch; });

const good = { userEmail: 'u@example.test', fcmToken: 'x'.repeat(150), platform: 'android' };
const post = async (extra) => {
    calls.length = 0;
    const r = await realFetch(base + '/register-fcm-token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...good, ...extra }) });
    return r.status;
};
const upserts = () => calls.filter((c) => c.method === 'POST' && c.url.includes('user_notification_tokens')).map((c) => c.body);
const row = () => [].concat(upserts().at(-1))[0];

test('storeFCMToken writes the install id and language when given', async () => {
    missingColumns = new Set();
    calls.length = 0;
    const r = await storeFCMToken('u@example.test', 'uid', 'tok', 'android', 'de', 'inst-abc12345');
    assert.equal(r.success, true);
    assert.equal(row().install_id, 'inst-abc12345');
    assert.equal(row().language, 'de');
});

test('storeFCMToken without an install id keeps the old row shape (an old app never overwrites a stored id)', async () => {
    missingColumns = new Set();
    calls.length = 0;
    await storeFCMToken('u@example.test', 'uid', 'tok', 'android', null, null);
    assert.ok(!('install_id' in row()));
    assert.ok(!('language' in row()));
});

test('a database without the install_id column still registers the token (and keeps language)', async () => {
    missingColumns = new Set(['install_id']);
    calls.length = 0;
    const r = await storeFCMToken('u@example.test', 'uid', 'tok', 'android', 'fr', 'inst-abc12345');
    assert.equal(r.success, true);
    assert.ok(!('install_id' in row()));
    assert.equal(row().language, 'fr');
});

test('a database with neither new column still registers the token', async () => {
    missingColumns = new Set(['install_id', 'language']);
    const r = await storeFCMToken('u@example.test', 'uid', 'tok', 'android', 'fr', 'inst-abc12345');
    assert.equal(r.success, true);
    assert.ok(!('install_id' in row()) && !('language' in row()));
});

test('POST /register-fcm-token stores installId and the locale-derived language', async () => {
    missingColumns = new Set();
    assert.equal(await post({ installId: 'inst-abc12345', language: 'de-DE' }), 200);
    assert.equal(row().install_id, 'inst-abc12345');
    assert.equal(row().language, 'de');
    assert.equal(await post({ installId: 'inst-abc12345', language: 'xx-YY' }), 200);
    assert.equal(row().language, 'en', 'an unsupported language is English');
});

test('a malformed installId is ignored, registration still succeeds', async () => {
    missingColumns = new Set();
    for (const installId of ['', 'a', 'has space and @', 'x'.repeat(65), 12345, { a: 1 }, ['inst-abc12345']]) {
        assert.equal(await post({ installId }), 200, JSON.stringify(installId));
        assert.ok(!('install_id' in row()), JSON.stringify(installId));
    }
});

test('storeFCMToken writes notifications_enabled only when the app said true or false', async () => {
    missingColumns = new Set();
    calls.length = 0;
    await storeFCMToken('u@example.test', 'uid', 'tok', 'android', null, null, false);
    assert.equal(row().notifications_enabled, false);
    await storeFCMToken('u@example.test', 'uid', 'tok', 'android', null, null, true);
    assert.equal(row().notifications_enabled, true);
    await storeFCMToken('u@example.test', 'uid', 'tok', 'android', null, null, null);
    assert.ok(!('notifications_enabled' in row()), 'an older app leaves the stored value untouched');
});

test('a database without the notifications_enabled column still registers the token and keeps the install id', async () => {
    missingColumns = new Set(['notifications_enabled']);
    const r = await storeFCMToken('u@example.test', 'uid', 'tok', 'android', 'fr', 'inst-abc12345', false);
    assert.equal(r.success, true);
    assert.ok(!('notifications_enabled' in row()));
    assert.equal(row().install_id, 'inst-abc12345');
});

test('POST /register-fcm-token stores notificationsEnabled only when it is a boolean', async () => {
    missingColumns = new Set();
    assert.equal(await post({ notificationsEnabled: false }), 200);
    assert.equal(row().notifications_enabled, false);
    for (const v of ['false', 0, 1, null, 'yes', {}]) {
        assert.equal(await post({ notificationsEnabled: v }), 200);
        assert.ok(!('notifications_enabled' in row()), JSON.stringify(v));
    }
});

test('S7 storeFCMToken itself ignores a notifications flag that is not a real boolean', async () => {
    missingColumns = new Set();
    for (const v of ['false', 'true', 0, 1, 'yes', {}, []]) {
        calls.length = 0;
        await storeFCMToken('u@example.test', 'uid', 'tok', 'android', null, null, v);
        assert.ok(!('notifications_enabled' in row()), JSON.stringify(v));
    }
});
