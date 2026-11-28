// The server only starts listening after startup validation returns. It must not wait on Firestore (a throttled or slow
// Firestore held every cold start) or spend a read of the free quota on every boot. Fakes only.
import test from 'node:test';
import assert from 'node:assert/strict';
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
const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response('[{"count":1}]', { status: 200, headers: { 'content-type': 'application/json' } });
const firebase = await import('../config/firebaseAdmin.js');
const { validateConnections } = await import('../services/startupValidation.js');
test.after(() => { globalThis.fetch = realFetch; });

test('boot validation makes no Firestore call, so a hung or used-up Firestore cannot hold the server from listening', async () => {
    let calls = 0;
    Object.defineProperty(firebase.db, 'collection', { configurable: true, value: () => { calls += 1; return { limit: () => ({ get: () => new Promise(() => {}) }) }; } });
    const t0 = Date.now();
    const r = await validateConnections();
    assert.equal(calls, 0);
    assert.ok(Date.now() - t0 < 2000);
    assert.equal(r.firebase, true);
    assert.deepEqual(r.errors.filter((e) => /Firebase/.test(e)), []);
});
