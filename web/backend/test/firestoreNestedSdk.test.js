// The real SDK's operations call each other (get -> getAll, set/create/update/delete/add -> commit). The gateway wraps the public
// operations and only the OUTERMOST one counts: one document read is one read, one write is one write, one quota episode opens
// the breaker once, and the half-open probe is not refused by its own inner call, so the breaker closes again for every kind of
// operation. The fake SDK in test/helpers mirrors @google-cloud/firestore 7.11.6's call structure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeFakeSdk } from './helpers/fakeFirestoreSdk.js';

console.warn = () => {};
const { createGateway } = await import('../utils/firestoreGateway.js');
const { installFirestoreQuotaGuard } = await import('../utils/firestoreQuotaGuard.js');

const quota = () => Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 });
const unavailable = () => Object.assign(new Error('14 UNAVAILABLE: No connection established'), { code: 14 });
function clock(start = Date.parse('2026-11-28T18:00:00Z')) { const c = { t: start, now: () => c.t, tick: (ms) => { c.t += ms; } }; return c; }
function setup() {
  const c = clock(); const gw = createGateway({ now: c.now }); const sdk = makeFakeSdk();
  installFirestoreQuotaGuard(sdk.classes, () => {}, { gateway: gw });
  return { c, gw, sdk };
}
const OPS = {
  'doc.get': (s) => s.doc().get(),
  'doc.set': (s) => s.doc().set({ a: 1 }),
  'doc.update': (s) => s.doc().update({ a: 1 }),
  'doc.create': (s) => s.doc().create({ a: 1 }),
  'doc.delete': (s) => s.doc().delete(),
  'collection.add': (s) => s.collection().add({ a: 1 }),
  'query.get': (s) => s.query().get(),
  'batch.commit': (s) => s.batch().set().set().commit(),
  'getAll': (s) => s.firestore.getAll(s.doc(), s.doc()),
};

test('the fake mirrors the SDK: one public call is several RPC layers', async () => {
  const { sdk } = setup();
  await sdk.doc().get(); await sdk.doc().set({}); await sdk.collection().add({});
  assert.deepEqual(sdk.net.rpcs, ['batchGetDocuments', 'commit', 'commit']);
});

test('one get, one set and one add count as 1 read and 2 writes, not 2 reads and 5 writes', async () => {
  const { gw, sdk } = setup();
  await sdk.doc().get(); await sdk.doc().set({}); await sdk.collection().add({});
  const m = gw.snapshot().thisMachine;
  assert.deepEqual([m.reads, m.writes, m.deletes], [1, 2, 0]);
});

test('a delete is one delete (not also a write); a query counts its documents; a batch counts its operations', async () => {
  const { gw, sdk } = setup();
  await sdk.doc().delete(); await sdk.query().get(); await sdk.batch().set().update().delete().commit(); await sdk.firestore.getAll(sdk.doc(), sdk.doc());
  const m = gw.snapshot().thisMachine;
  assert.deepEqual([m.reads, m.writes, m.deletes], [3 + 2, 3, 1]);
});

test('concurrent unrelated calls each count once: the re-entrancy flag does not leak between them', async () => {
  const { gw, sdk } = setup();
  await Promise.all([sdk.doc().get(), sdk.doc().set({}), sdk.doc().get(), sdk.collection().add({})]);
  const m = gw.snapshot().thisMachine;
  assert.deepEqual([m.reads, m.writes], [2, 2]);
});

test('one quota error is one breaker opening with the first window (60 s), one error and one failure count', async () => {
  const { c, gw, sdk } = setup();
  sdk.net.fail = quota;
  await assert.rejects(sdk.doc().set({}), /RESOURCE_EXHAUSTED/);
  const b = gw.snapshot().breaker.writes;
  assert.equal(b.opens, 1);
  assert.equal(Date.parse(b.openUntil) - c.now(), gw.config.quotaOpenMs);
  assert.equal(gw.snapshot().errors.quota, 1);
});

test('three unavailable errors in a row are needed to open the breaker, not two (calls count once, not per layer)', async () => {
  const { gw, sdk } = setup();
  sdk.net.fail = unavailable;
  await assert.rejects(sdk.doc().get()); await assert.rejects(sdk.doc().get());
  assert.equal(gw.snapshot().breaker.reads.state, 'closed');
  await assert.rejects(sdk.doc().get());
  assert.equal(gw.snapshot().breaker.reads.state, 'open');
  assert.equal(gw.snapshot().errors.unavailable, 3);
});

for (const [name, op] of Object.entries(OPS)) {
  test(`after a quota episode the breaker closes again for ${name}`, async () => {
    const { c, gw, sdk } = setup();
    const isRead = ['doc.get', 'query.get', 'getAll'].includes(name);
    const group = isRead ? 'reads' : 'writes';
    sdk.net.fail = quota;
    await assert.rejects(op(sdk), /RESOURCE_EXHAUSTED/);
    assert.equal(gw.snapshot().breaker[group].state, 'open');
    await assert.rejects(op(sdk), (e) => e.firestoreDegraded === 'breaker');
    sdk.net.fail = null; c.tick(gw.config.quotaOpenMs + 1);        // quota is back; the window is over
    await op(sdk);                                                    // the probe goes through, inner layers pass straight through
    assert.equal(gw.snapshot().breaker[group].state, 'closed');
    await op(sdk);                                                    // and ordinary traffic is served again
    assert.equal(gw.snapshot().refused.breaker, 1);
  });
}

test('the breaker closes again after a 3-outage episode for set (the writes breaker used to need a restart)', async () => {
  const { c, gw, sdk } = setup();
  sdk.net.fail = unavailable;
  for (let i = 0; i < 3; i++) await assert.rejects(sdk.doc().set({}));
  assert.equal(gw.snapshot().breaker.writes.state, 'open');
  sdk.net.fail = null; c.tick(gw.config.outageOpenMs + 1);
  await sdk.doc().set({});
  assert.equal(gw.snapshot().breaker.writes.state, 'closed');
});

test('exactly one probe is in flight; the others are refused until it answers', async () => {
  const { c, gw, sdk } = setup();
  sdk.net.fail = quota; await assert.rejects(sdk.doc().get());
  sdk.net.fail = null; c.tick(gw.config.quotaOpenMs + 1);
  let release; sdk.firestore.requestStream = () => new Promise((r) => { release = () => r({}); });
  const probe = sdk.doc().get();
  for (let i = 0; i < 5; i++) await assert.rejects(sdk.doc().get(), (e) => e.firestoreDegraded === 'breaker');
  assert.equal(gw.snapshot().breaker.reads.state, 'half-open');
  release(); await probe;
  assert.equal(gw.snapshot().breaker.reads.state, 'closed');
});

test('a probe that is answered with another error (permission denied) proves Firestore is reachable and closes the breaker', async () => {
  const { c, gw, sdk } = setup();
  sdk.net.fail = quota; await assert.rejects(sdk.doc().get());
  c.tick(gw.config.quotaOpenMs + 1);
  sdk.net.fail = () => Object.assign(new Error('7 PERMISSION_DENIED: Missing or insufficient permissions.'), { code: 7 });
  await assert.rejects(sdk.doc().get(), /PERMISSION_DENIED/);
  assert.equal(gw.snapshot().breaker.reads.state, 'closed');
});

test('Firestore calls made inside a transaction callback are counted like any other (the transaction itself is one write)', async () => {
  const { gw, sdk } = setup();
  await sdk.firestore.runTransaction(async () => { await sdk.doc().get(); await sdk.doc().get(); });
  const m = gw.snapshot().thisMachine;
  assert.deepEqual([m.reads, m.writes], [2, 1]);
});

test('a transaction callback\'s calls are refused while the breaker is open, like any other call', async () => {
  const { gw, sdk } = setup();
  sdk.net.fail = quota; await assert.rejects(sdk.doc().get());
  sdk.net.fail = null;
  await assert.rejects(sdk.firestore.runTransaction(async () => { await sdk.doc().get(); }), (e) => e.firestoreDegraded === 'breaker');
});
