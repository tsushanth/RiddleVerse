// Only Firestore's own errors are taken for Firestore being unavailable. Another Google API's "Quota exceeded", or another gRPC
// service's code 8 or 14, that reaches the global handler stays a 500 with its failure report; it must not turn into a quiet
// 503 "degraded" or be blamed on Firestore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeFakeSdk } from './helpers/fakeFirestoreSdk.js';

console.warn = () => {}; console.error = () => {};
const { errorHandler } = await import('../middleware/errorHandler.js');
const { answerDegraded, isFirestoreUnavailable, firestoreRead } = await import('../utils/firestoreBestEffort.js');
const { createGateway } = await import('../utils/firestoreGateway.js');
const { installFirestoreQuotaGuard, _resetReadQuotaForTests } = await import('../utils/firestoreQuotaGuard.js');

const handle = (err) => {
  const out = { headers: {}, locals: {} };
  const res = { locals: out.locals, headersSent: false, set(k, v) { out.headers[k] = v; return res; }, status(c) { out.status = c; return res; }, json(b) { out.body = b; return res; } };
  errorHandler(err, { method: 'GET', path: '/x' }, res, () => {});
  return out;
};
const otherApiQuota = () => Object.assign(new Error('Quota exceeded for quota metric \'Generate Content API requests\' and limit \'GenerateContent request limit per minute\' of service \'generativelanguage.googleapis.com\''), { statusCode: 429 });
const otherGrpc8 = () => Object.assign(new Error('Resource has been exhausted'), { code: 8 });
const otherGrpc14 = () => Object.assign(new Error('14 UNAVAILABLE: other service down'), { code: 14 });

test('another API\'s "Quota exceeded" reaches the handler as a failure, not as Firestore being degraded', () => {
  const r = handle(otherApiQuota());
  assert.notEqual(r.status, 503);
  assert.ok(r.status >= 400);
  assert.notEqual(r.body.degraded, true);
});

test('another gRPC service\'s code 8 or 14 is not Firestore either', () => {
  for (const e of [otherGrpc8(), otherGrpc14()]) {
    const r = handle(e);
    assert.equal(r.status, 500, e.message);
    assert.notEqual(r.body.degraded, true);
    assert.equal(isFirestoreUnavailable(e), false);
  }
});

test('answerDegraded leaves another library\'s error alone', () => {
  const res = { locals: {}, headersSent: false, set() { return res; }, status() { return res; }, json() { return res; } };
  assert.equal(answerDegraded(res, otherGrpc8()), false);
  assert.equal(answerDegraded(res, otherApiQuota()), false);
});

test('the same errors coming out of the Firestore SDK are Firestore being degraded: 503, marked degraded', async () => {
  const gw = createGateway(); const sdk = makeFakeSdk();
  installFirestoreQuotaGuard(sdk.classes, () => {}, { gateway: gw });
  for (const make of [() => Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 }), () => Object.assign(new Error('14 UNAVAILABLE: No connection established'), { code: 14 })]) {
    gw._reset();
    sdk.net.fail = make;
    const err = await sdk.doc().get().catch((e) => e);
    const r = handle(err);
    assert.equal(r.status, 503);
    assert.equal(r.body.degraded, true);
    assert.equal(r.headers['Retry-After'], '60');
  }
});

test('an error thrown by a firestoreRead callback is Firestore\'s; the same error thrown elsewhere is not', async () => {
  _resetReadQuotaForTests();                          // earlier tests refused a read for quota; firestoreRead would skip
  const e = otherGrpc8();
  assert.equal(isFirestoreUnavailable(e), false);
  const caught = await firestoreRead(async () => { throw e; }, { timeoutMs: 50 }).catch((x) => x);
  assert.equal(caught, e);
  assert.equal(isFirestoreUnavailable(caught), true);
});

test('our own refusals (open breaker, used-up budget) are Firestore degraded wherever they surface', async () => {
  const gw = createGateway(); const sdk = makeFakeSdk();
  installFirestoreQuotaGuard(sdk.classes, () => {}, { gateway: gw });
  sdk.net.fail = () => Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 });
  await sdk.doc().get().catch(() => {});
  const refused = await sdk.doc().get().catch((e) => e);
  assert.equal(refused.firestoreDegraded, 'breaker');
  assert.equal(handle(refused).status, 503);
});
