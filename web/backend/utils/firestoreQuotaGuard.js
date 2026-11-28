// Puts every Firestore SDK call behind the gateway (utils/firestoreGateway.js): refuses the call at once while the breaker
// is open or the day's budget is used up, gives it a deadline, counts the documents it read or wrote, classifies and
// observes its failure (also when the caller swallows the error: the streak job once burned the free quota unseen), and
// rethrows the SDK's own error unchanged. Wraps the promise-returning methods on the Firestore classes once, at startup.
//
// WHICH LAYER, AND WHY. In @google-cloud/firestore 7.11.6 (the locked version) the public operations call each other:
//   DocumentReference.get -> Firestore.getAll;  set/create/update/delete -> new WriteBatch().commit();  CollectionReference.add
//   -> DocumentReference.create -> WriteBatch.commit.  Only Query.get stands alone.
// We wrap the PUBLIC operations (what the app calls: get, set, update, create, delete, add, Query.get, getAll, commit,
// runTransaction, listCollections) and make the OUTERMOST one the only one that counts: a re-entrancy flag (AsyncLocalStorage)
// makes every nested call a plain pass-through. The alternative, wrapping the lowest-level RPC (Firestore.request /
// requestStream), would give exact counts but those are @private/@internal and one of them returns a raw stream whose documents
// would have to be counted from 'data' events; a minor SDK release can rename them. The public surface is stable, the
// documents read or written are in the results we already receive, and the outermost call is also the one the app waits on,
// so the deadline and the half-open probe sit at the right place.
//
// NOT wrapped, and not used by this server (a grep over web/backend is clean): Query.stream, onSnapshot, count()/aggregate queries,
// BulkWriter, recursiveDelete, collection groups' listeners, and Transaction.get/set (the transaction as a whole counts as one write).
// The update function of runTransaction runs OUTSIDE the re-entrancy flag, so the guarded calls made in it (doc.get, set) are counted
// and gated like any other. If one of the unwrapped APIs is ever used, wrap it here first.
import { AsyncLocalStorage } from 'node:async_hooks';
import { isFirestoreQuotaError, reportFirestoreQuota } from './failureReporter.js';
import { gateway as defaultGateway, FirestoreDegradedError, isDegraded, markFirestoreError } from './firestoreGateway.js';

const nested = new AsyncLocalStorage();

// method -> [quota counter, how many documents the answer counts for]
const size = (r) => (typeof r?.size === 'number' ? Math.max(1, r.size) : Array.isArray(r) ? Math.max(1, r.length) : 1);
const length = (r) => (Array.isArray(r) ? Math.max(1, r.length) : 1);
const SPEC = {
  DocumentReference: { get: ['reads', () => 1], set: ['writes', () => 1], update: ['writes', () => 1], create: ['writes', () => 1], delete: ['deletes', () => 1] },
  Query: { get: ['reads', size] },
  CollectionReference: { add: ['writes', () => 1] },
  WriteBatch: { commit: ['writes', length] },
  Firestore: { getAll: ['reads', length], listCollections: ['reads', () => 1], runTransaction: ['writes', () => 1] }, // a transaction is counted as one write
};

/** Deadlines: the SDK retries a refused or unreachable call for a minute or more, longer than anyone is waiting. */
export const DEADLINE_MS = { reads: 10_000, writes: 10_000, deletes: 10_000, txn: 20_000 };

const READS = new Set(['get', 'getAll']);
let readRejectedAt = -Infinity;
/** When a read was last refused for quota (ms), for callers that can skip an optional read. */
export const readQuotaRejectedAt = () => readRejectedAt;
export function _resetReadQuotaForTests() { readRejectedAt = -Infinity; defaultGateway._reset(); }

/**
 * classes: { DocumentReference, Query, ... } constructors; onQuota(flow) is called per quota rejection.
 * options.gateway: the gateway to use (tests pass their own); options.deadlines overrides DEADLINE_MS.
 */
export function installFirestoreQuotaGuard(classes, onQuota = reportFirestoreQuota, options = {}) {
  const gw = options.gateway || defaultGateway;
  const deadlines = { ...DEADLINE_MS, ...(options.deadlines || {}) };
  let wrapped = 0;
  for (const [cname, methods] of Object.entries(SPEC)) {
    const proto = classes?.[cname]?.prototype;
    if (!proto) continue;
    for (const [m, [kind, count]] of Object.entries(methods)) {
      const orig = Object.getOwnPropertyDescriptor(proto, m)?.value;
      if (typeof orig !== 'function' || orig.__quotaGuard) continue;
      const isTxn = m === 'runTransaction';
      const fn = function (...args) {
        if (nested.getStore()) return orig.apply(this, args);           // inside an outer guarded call: it counts, not us
        try { gw.before(kind); } catch (e) { return Promise.reject(e); }
        let out;
        if (isTxn && typeof args[0] === 'function') {            // the callback is the app's own code: its Firestore calls count
          const userFn = args[0];
          args = [function (...a) { return nested.exit(() => userFn.apply(this, a)); }, ...args.slice(1)];
        }
        try { out = nested.run(true, () => orig.apply(this, args)); } catch (e) { markFirestoreError(e); gw.failed(kind, e); throw e; }
        if (!out || typeof out.then !== 'function') return out;
        let timer;
        const deadline = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new FirestoreDegradedError('timeout', `${cname}.${m}`)), isTxn ? deadlines.txn : deadlines[kind]);
          timer.unref?.();
        });
        const settled = Promise.race([out, deadline]);
        settled.then(
          (r) => { clearTimeout(timer); gw.succeeded(kind, count(r)); },
          (e) => {
            clearTimeout(timer);
            if (isDegraded(e)) { gw.failed(kind, e); return; }
            markFirestoreError(e);                                       // provenance: this error came from the Firestore SDK
            const cls = gw.failed(kind, e);
            if (cls !== 'quota' && !isFirestoreQuotaError(e)) return;
            if (READS.has(m)) readRejectedAt = Date.now();
            try { onQuota(`${cname}.${m}`); } catch { /* never throw */ }
          },
        );
        out.then?.(undefined, () => {}); // the deadline may have won: the late failure of the SDK call is not an unhandled rejection
        return settled;
      };
      fn.__quotaGuard = true;
      Object.defineProperty(proto, m, { value: fn, writable: true, configurable: true });
      wrapped++;
    }
  }
  return wrapped;
}
