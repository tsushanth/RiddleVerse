// Firestore only holds bookkeeping and small per-player documents; puzzles are served without it. When the free daily
// quota is used up the SDK keeps retrying a rejected read for many seconds, longer than the app waits, so a request
// that can do without the answer gets a deadline, and after a quota rejection such reads are skipped for a while.
import { readQuotaRejectedAt } from './firestoreQuotaGuard.js';
import { gateway, FirestoreDegradedError, classify, currentStore, markFirestoreError, isFirestoreOrigin } from './firestoreGateway.js';

export const READ_DEADLINE_MS = 4000;
export const SKIP_AFTER_QUOTA_MS = 60_000;

const unavailable = (message, extra) => Object.assign(new Error(message), extra);

/** Runs read() with a deadline. Rejects at once, without calling it, shortly after a read was refused for quota. */
export async function firestoreRead(read, { timeoutMs = READ_DEADLINE_MS, now = Date.now } = {}) {
    if (now() - readQuotaRejectedAt() < SKIP_AFTER_QUOTA_MS) {
        throw unavailable('Firestore read skipped: quota used up', { quotaSkip: true });
    }
    // The breaker is open or today's read budget is used up (utils/firestoreGateway.js): do not even start the read.
    const why = gateway.refusal('reads', now());
    if (why) { gateway.noteRefused(why); throw new FirestoreDegradedError(why); }
    let timer;
    try {
        return await Promise.race([
            read(),
            new Promise((_, reject) => { timer = setTimeout(() => reject(unavailable('Firestore read timed out', { timeout: true, firestoreDegraded: 'timeout' })), timeoutMs); }),
        ]);
    } catch (e) {
        throw markFirestoreError(e); // whatever read() throws came from Firestore: this helper only wraps Firestore reads
    } finally {
        clearTimeout(timer);
    }
}

/**
 * True for Firestore being unavailable: quota, outage, deadline, or our own breaker/budget refusal. Needs PROVENANCE: the error came
 * out of the Firestore SDK (marked by the guard) or from firestoreRead, or is one of our own refusals. Another library's
 * "Quota exceeded" or gRPC code 8/14 is not Firestore and stays a real error with its failure report.
 */
export const isFirestoreUnavailable = (e) => Boolean(e?.quotaSkip || e?.firestoreDegraded
    || (isFirestoreOrigin(e) && ['quota', 'unavailable', 'deadline'].includes(classify(e))));

/**
 * For a handler's catch block. When the error is Firestore being unavailable (quota, outage, deadline, open breaker, budget)
 * answer instead of failing: with a `fallback` body the request still succeeds (200, `degraded: true`: reads the app can do
 * without); without one the answer is 503 `{degraded: true}` with Retry-After (a write that did not happen). Neither is
 * reported as a server failure: the breaker and budget alerts already say so. Returns true when it answered.
 */
export function answerDegraded(res, err, fallback) {
    if (!isFirestoreUnavailable(err) || res.headersSent) return false;
    res.locals.failureReported = true;
    const st = currentStore(); if (st) st.degraded = true;
    if (fallback !== undefined) { res.status(200).json({ ...fallback, degraded: true }); return true; }
    res.set('Retry-After', '60').status(503).json({ success: false, degraded: true, error: 'Temporarily unavailable, please try again later' });
    return true;
}

const seen = new Set();
const MAX_SEEN = 5000;

/** Creates a player's bookkeeping document if it is missing. Reads it at most once per process. */
export async function ensureUserDoc(ref, id, defaults, opts) {
    if (seen.has(id)) return;
    const doc = await firestoreRead(() => ref.get(), opts);
    if (!doc.exists) await ref.set(defaults);
    if (seen.size >= MAX_SEEN) seen.clear();
    seen.add(id);
}
