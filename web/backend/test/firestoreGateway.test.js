// Every Firestore call goes through one gateway: a quota error or an outage opens a circuit breaker so no further call is
// made (no retry storm, no spend), a call that does not answer is cut off at a deadline, and a self-imposed daily budget
// stops reads and writes at 80% of the free quota. Fakes only: nothing real is contacted.
import { test } from 'node:test';
import assert from 'node:assert/strict';

console.warn = () => {};
const { createGateway, classify, pacificDay, pacificDayStart, withFeature, featureLabel, essential, FREE_LIMITS, FirestoreDegradedError } = await import('../utils/firestoreGateway.js');
const { installFirestoreQuotaGuard } = await import('../utils/firestoreQuotaGuard.js');

const quota = () => Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 });
const unavailable = () => Object.assign(new Error('14 UNAVAILABLE: No connection established'), { code: 14 });
const deadlineErr = () => Object.assign(new Error('4 DEADLINE_EXCEEDED'), { code: 4 });

function clock(start = Date.parse('2026-11-28T18:00:00Z')) { const c = { t: start, now: () => c.t, tick: (ms) => { c.t += ms; } }; return c; }

/** Fake SDK classes whose behaviour the test scripts, with a call counter that proves whether the SDK was reached. */
function fakeSdk(gw, deadlines) {
  const sdk = { calls: 0, getImpl: async () => ({ exists: true }), setImpl: async () => ({}), queryImpl: async () => ({ size: 3 }), commitImpl: async () => [{}, {}] };
  class DocumentReference {
    async get() { sdk.calls += 1; return sdk.getImpl(); }
    async set() { sdk.calls += 1; return sdk.setImpl(); }
    async delete() { sdk.calls += 1; return {}; }
  }
  class Query { async get() { sdk.calls += 1; return sdk.queryImpl(); } }
  class WriteBatch { async commit() { sdk.calls += 1; return sdk.commitImpl(); } }
  installFirestoreQuotaGuard({ DocumentReference, Query, WriteBatch }, () => {}, { gateway: gw, deadlines });
  sdk.doc = new DocumentReference(); sdk.query = new Query(); sdk.batch = new WriteBatch();
  return sdk;
}

test('errors are classified: quota, unavailable, deadline; anything else is not an availability problem', () => {
  assert.equal(classify(quota()), 'quota');
  assert.equal(classify(Object.assign(new Error('x'), { code: 'RESOURCE_EXHAUSTED' })), 'quota');
  assert.equal(classify(unavailable()), 'unavailable');
  assert.equal(classify(deadlineErr()), 'deadline');
  assert.equal(classify(new FirestoreDegradedError('timeout')), 'deadline');
  assert.equal(classify(new FirestoreDegradedError('breaker')), 'breaker');
  assert.equal(classify(new FirestoreDegradedError('budget')), 'budget');
  assert.equal(classify(Object.assign(new Error('7 PERMISSION_DENIED'), { code: 7 })), null);
  assert.equal(classify(null), null);
});

test('a quota error opens the breaker at once: the next calls are refused without reaching the SDK', async () => {
  const c = clock(); const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  sdk.getImpl = async () => { throw quota(); };
  await assert.rejects(sdk.doc.get(), /RESOURCE_EXHAUSTED/);
  assert.equal(sdk.calls, 1);
  for (let i = 0; i < 50; i++) await assert.rejects(sdk.doc.get(), (e) => e.firestoreDegraded === 'breaker' && e.quotaSkip === true);
  assert.equal(sdk.calls, 1, 'no retry storm: the SDK was not called again');
  assert.equal(gw.snapshot().breaker.reads.state, 'open');
  assert.equal(gw.snapshot().refused.breaker, 50);
});

test('after the open window ONE probe goes through; success closes the breaker, failure reopens it for twice as long', async () => {
  const c = clock(); const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  const events = []; gw.on((e, d) => events.push([e, d.reason ?? d.group]));
  sdk.getImpl = async () => { throw quota(); };
  await assert.rejects(sdk.doc.get());
  const first = gw.config.quotaOpenMs;
  c.tick(first + 1);
  await assert.rejects(sdk.doc.get(), /RESOURCE_EXHAUSTED/);          // the probe reaches the SDK and fails
  assert.equal(sdk.calls, 2);
  c.tick(first + 1);                                                    // twice as long now: still open
  await assert.rejects(sdk.doc.get(), (e) => e.firestoreDegraded === 'breaker');
  assert.equal(sdk.calls, 2);
  c.tick(first + 1);
  sdk.getImpl = async () => ({ exists: true });
  assert.deepEqual(await sdk.doc.get(), { exists: true });             // probe succeeds
  assert.equal(gw.snapshot().breaker.reads.state, 'closed');
  assert.deepEqual(events.map((e) => e[0]), ['breaker_open', 'breaker_open', 'breaker_close']);
});

test('only one probe at a time while half-open', async () => {
  const c = clock(); const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  sdk.getImpl = async () => { throw quota(); };
  await assert.rejects(sdk.doc.get());
  c.tick(gw.config.quotaOpenMs + 1);
  let release; sdk.getImpl = () => new Promise((r) => { release = r; });
  const probe = sdk.doc.get();
  await assert.rejects(sdk.doc.get(), (e) => e.firestoreDegraded === 'breaker');
  release({ exists: true }); await probe;
  assert.equal(sdk.calls, 2);
});

test('unavailable and deadline errors open the breaker only after 3 in a row; a success resets the run', async () => {
  const c = clock(); const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  sdk.getImpl = async () => { throw unavailable(); };
  await assert.rejects(sdk.doc.get()); await assert.rejects(sdk.doc.get());
  assert.equal(gw.snapshot().breaker.reads.state, 'closed');
  sdk.getImpl = async () => ({}); await sdk.doc.get();
  sdk.getImpl = async () => { throw deadlineErr(); };
  await assert.rejects(sdk.doc.get()); await assert.rejects(sdk.doc.get());
  assert.equal(gw.snapshot().breaker.reads.state, 'closed');
  await assert.rejects(sdk.doc.get());
  assert.equal(gw.snapshot().breaker.reads.state, 'open');
  assert.equal(gw.snapshot().breaker.reads.reason, 'deadline');
});

test('a call that never answers is cut off at the deadline and counts toward the breaker', async () => {
  const gw = createGateway(); const sdk = fakeSdk(gw, { reads: 15 });
  sdk.getImpl = () => new Promise(() => {});
  for (let i = 0; i < 3; i++) await assert.rejects(sdk.doc.get(), (e) => e.firestoreDegraded === 'timeout' && e.timeout === true);
  assert.equal(gw.snapshot().errors.deadline, 3);
  assert.equal(gw.snapshot().breaker.reads.state, 'open');
});

test('a read breaker does not stop writes: the two quotas are separate', async () => {
  const c = clock(); const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  sdk.getImpl = async () => { throw quota(); };
  await assert.rejects(sdk.doc.get());
  assert.deepEqual(await sdk.doc.set(), {});
  sdk.setImpl = async () => { throw quota(); };
  await assert.rejects(sdk.doc.set());
  await assert.rejects(sdk.doc.delete(), (e) => e.firestoreDegraded === 'breaker'); // deletes share the writes breaker
});

test('reads are counted by document: a query counts its size, a batch its writes', async () => {
  const gw = createGateway(); const sdk = fakeSdk(gw);
  await sdk.doc.get(); await sdk.query.get(); await sdk.doc.set(); await sdk.batch.commit(); await sdk.doc.delete();
  const s = gw.snapshot();
  assert.equal(s.thisMachine.reads, 1 + 3);
  assert.equal(s.thisMachine.writes, 1 + 2);
  assert.equal(s.thisMachine.deletes, 1);
});

test('the self-imposed budget stops reads at 80% of the free quota and writes at 80% of theirs, separately', async () => {
  const gw = createGateway(); const sdk = fakeSdk(gw);
  gw.setShared({ others: { reads: FREE_LIMITS.reads * 0.8 - 1, writes: 0, deletes: 0 } });
  await sdk.doc.get();                                                 // read number budget: allowed
  await assert.rejects(sdk.doc.get(), (e) => e.firestoreDegraded === 'budget');
  await sdk.doc.set();                                                 // writes have their own budget
  gw.setShared({ others: { reads: 0, writes: FREE_LIMITS.writes * 0.8, deletes: 0 } });
  await assert.rejects(sdk.doc.set(), (e) => e.firestoreDegraded === 'budget');
  assert.equal(sdk.calls, 2);
  assert.equal(gw.snapshot().refused.budget, 2);
});

test('Cloud Monitoring\'s figure (all clients, including the Android SDK) counts toward the budget while it is fresh', async () => {
  const c = clock(); const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  gw.setObserved({ reads: 41_000, writes: 100, at: c.now() });
  await assert.rejects(sdk.doc.get(), (e) => e.firestoreDegraded === 'budget');
  c.tick(31 * 60_000);                                                  // stale figure is ignored
  assert.deepEqual(await sdk.doc.get(), { exists: true });
  gw.setObserved({ reads: 41_000, at: c.now() });
  gw.setObserved({ reads: 41_000, at: c.now() });
  await assert.rejects(sdk.doc.get(), (e) => e.firestoreDegraded === 'budget');
});

test('threshold events fire once each at 50, 80 and 100% of reads and writes, and not again', () => {
  const gw = createGateway(); const got = []; gw.on((e, d) => e === 'threshold' && got.push(`${d.kind}:${d.level}`));
  gw.setObserved({ reads: 25_000 }); gw.setObserved({ reads: 25_500 });
  gw.setObserved({ reads: 40_100, writes: 10_000 });
  gw.setObserved({ reads: 50_000, writes: 16_000 });
  gw.setObserved({ reads: 50_100, writes: 20_000 });
  assert.deepEqual(got, ['reads:50', 'reads:80', 'writes:50', 'reads:100', 'writes:80', 'writes:100']);
});

test('counters restart at midnight Pacific, and a quota breaker from yesterday gets a probe', async () => {
  const c = clock(Date.parse('2026-11-29T07:50:00Z')); // 23:50 PST on the 28th
  const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  assert.equal(gw.snapshot().day, '2026-11-28');
  await sdk.doc.get();
  sdk.getImpl = async () => { throw quota(); };
  await assert.rejects(sdk.doc.get());
  assert.equal(gw.snapshot().breaker.reads.state, 'open');
  c.tick(20 * 60_000);                                                  // 00:10 PST on the 29th
  sdk.getImpl = async () => ({ exists: true });
  await sdk.doc.get();
  const s = gw.snapshot();
  assert.equal(s.day, '2026-11-29');
  assert.equal(s.breaker.reads.state, 'closed');
  assert.equal(s.thisMachine.reads, 1);
  assert.equal(pacificDay(Date.parse('2026-11-29T08:00:00Z')), '2026-11-29');
  assert.equal(pacificDayStart(Date.parse('2026-11-28T18:00:00Z')), Date.parse('2026-11-28T08:00:00Z'));
  assert.equal(pacificDayStart(Date.parse('2026-07-01T18:00:00Z')), Date.parse('2026-07-01T07:00:00Z'));
});

test('reads are attributed to the route or job that made them; ids never become labels', async () => {
  const gw = createGateway(); const sdk = fakeSdk(gw);
  await withFeature('GET /get-user-rewards-badges', () => sdk.doc.get());
  await withFeature('GET /get-user-rewards-badges', () => sdk.doc.get());
  await sdk.doc.get();
  const f = Object.fromEntries(gw.snapshot().features.map((x) => [x.feature, x.reads]));
  assert.deepEqual(f, { 'GET /get-user-rewards-badges': 2, background: 1 });
  assert.equal(featureLabel('get', '/fetch-next-puzzle-ios/math/someone@example.com?x=1'), 'GET /fetch-next-puzzle-ios/math/:id');
  assert.equal(featureLabel('POST', '/api/leaderboard/puzzle/123456'), 'POST /api/leaderboard/puzzle/:id');
});

test('allows() lets optional work skip a read without touching the SDK', async () => {
  const gw = createGateway(); const sdk = fakeSdk(gw);
  assert.equal(gw.allows('reads'), true);
  sdk.getImpl = async () => { throw quota(); };
  await assert.rejects(sdk.doc.get());
  assert.equal(gw.allows('reads'), false);
  assert.equal(gw.allows('writes'), true);
});

test('the last seconds of a day are flushed under that day, not dropped when the clock rolls', async () => {
  const c = clock(Date.parse('2026-11-29T07:59:30Z'));               // 23:59:30 PST on the 28th
  const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  for (let i = 0; i < 5; i++) await sdk.doc.get();
  c.tick(60_000);                                                      // 00:00:30 PST on the 29th, nothing counted since
  const { day, counters } = gw.counters();
  assert.equal(day, '2026-11-28');
  assert.equal(counters.reads, 5);
});

test('essential reads are not shed by the budget, but an open breaker still refuses them', async () => {
  const c = clock(); const gw = createGateway({ now: c.now }); const sdk = fakeSdk(gw);
  gw.setShared({ others: { reads: FREE_LIMITS.reads * 0.9, writes: 0, deletes: 0 } });
  await assert.rejects(sdk.doc.get(), (e) => e.firestoreDegraded === 'budget');
  assert.deepEqual(await essential(() => sdk.doc.get()), { exists: true });
  gw.setShared({ others: { reads: FREE_LIMITS.reads * 0.9, writes: FREE_LIMITS.writes * 0.9, deletes: 0 } });
  await assert.rejects(essential(() => sdk.doc.set()), (e) => e.firestoreDegraded === 'budget');   // only reads are exempt
  sdk.getImpl = async () => { throw quota(); };
  await assert.rejects(essential(() => sdk.doc.get()), /RESOURCE_EXHAUSTED/);
  await assert.rejects(essential(() => sdk.doc.get()), (e) => e.firestoreDegraded === 'breaker');
});
