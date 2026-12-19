import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendEachInBatches, deactivateTokens, FCM_MULTICAST_MAX } from '../services/fcmBatch.js';
import { fakeMessaging } from './helpers/fakeSupabase.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(here, '..');

test('splits into calls of at most 500 tokens and adds up the results', async () => {
    const fm = fakeMessaging({ failToken: (t) => (t === 'tok-3' ? 'messaging/registration-token-not-registered' : t === 'tok-700' ? 'messaging/internal-error' : null) });
    const tokens = Array.from({ length: 1201 }, (_, i) => `tok-${i}`);
    const res = await sendEachInBatches(fm.messaging(), { notification: { title: 'T', body: 'B' } }, tokens);
    assert.deepEqual(fm.batches.map((b) => b.tokens.length), [500, 500, 201]);
    assert.ok(fm.batches.every((b) => b.tokens.length <= FCM_MULTICAST_MAX));
    assert.equal(fm.batches[0].notification.title, 'T');
    assert.equal(res.successCount, 1199);
    assert.equal(res.failureCount, 2);
    assert.deepEqual(res.errorCodes, { 'messaging/registration-token-not-registered': 1, 'messaging/internal-error': 1 });
    assert.deepEqual(res.deadTokens, ['tok-3'], 'only dead-token codes are returned for deactivation');
});

test('a chunk that throws counts as failed and later chunks still go', async () => {
    let calls = 0;
    const messaging = {
        async sendEachForMulticast(msg) {
            calls++;
            if (calls === 1) throw Object.assign(new Error('quota'), { code: 'messaging/quota-exceeded' });
            return { successCount: msg.tokens.length, failureCount: 0, responses: msg.tokens.map(() => ({ success: true })) };
        },
    };
    const res = await sendEachInBatches(messaging, {}, Array.from({ length: 600 }, (_, i) => `t${i}`));
    assert.equal(calls, 2);
    assert.equal(res.successCount, 100);
    assert.equal(res.failureCount, 500);
    assert.deepEqual(res.errorCodes, { 'messaging/quota-exceeded': 500 });
});

test('dry run is passed through and empty or blank tokens are skipped', async () => {
    const fm = fakeMessaging();
    const res = await sendEachInBatches(fm.messaging(), { data: { a: '1' } }, ['a', '', '  ', null, 'b'], { dryRun: true });
    assert.equal(fm.batches.length, 0);
    assert.deepEqual(fm.dryRuns[0].tokens, ['a', 'b']);
    assert.equal(res.successCount, 2);
    const none = await sendEachInBatches(fm.messaging(), {}, []);
    assert.equal(none.successCount, 0);
});

test('deactivateTokens sets rows inactive in chunks and never throws', async () => {
    const updates = [];
    const db = { from: (t) => ({ update: (row) => ({ in: async (col, list) => { updates.push({ t, row, col, n: list.length }); return { error: null }; } }) }) };
    const n = await deactivateTokens(db, Array.from({ length: 450 }, (_, i) => `d${i}`).concat(['d0']));
    assert.equal(n, 450);
    assert.deepEqual(updates.map((u) => u.n), [200, 200, 50]);
    assert.ok(updates.every((u) => u.t === 'user_notification_tokens' && u.col === 'fcm_token' && u.row.is_active === false));
    const broken = { from: () => ({ update: () => ({ in: async () => { throw new Error('down'); } }) }) };
    assert.equal(await deactivateTokens(broken, ['x'], { error() {} }), 1);
});

// firebase-admin 13 (the version in package-lock.json) has no messaging().sendMulticast: a call throws
// "sendMulticast is not a function" at send time. Keep it out of the code for good.
test('no backend source calls the removed sendMulticast, sendAll or sendToDevice', () => {
    const offenders = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (['node_modules', 'test', 'frontend_old'].includes(e.name)) continue;
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else if (/\.(m?js|ts)$/.test(e.name)) {
                const src = fs.readFileSync(p, 'utf8');
                if (/\.(sendMulticast|sendAll|sendToDevice|sendToDeviceGroup|sendToTopic|sendToCondition)\s*\(/.test(src)) offenders.push(path.relative(backend, p));
            }
        }
    };
    walk(backend);
    assert.deepEqual(offenders, []);
});
