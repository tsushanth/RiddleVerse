// Puts every Firestore SDK call behind the gateway (utils/firestoreGateway.js): refuses the call at once while the breaker
// is open or the day's budget is used up, gives it a deadline, counts the documents it read or wrote, classifies and
// observes its failure (also when the caller swallows the error: the streak job once burned the free quota unseen), and
// rethrows the SDK's own error unchanged. Wraps the promise-returning methods on the Firestore classes once, at startup.
import { isFirestoreQuotaError, reportFirestoreQuota } from './failureReporter.js';
import { gateway as defaultGateway, FirestoreDegradedError, isDegraded } from './firestoreGateway.js';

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
        let out;
        try { gw.before(kind); } catch (e) { return Promise.reject(e); }
        try { out = orig.apply(this, args); } catch (e) { gw.failed(kind, e); throw e; }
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
