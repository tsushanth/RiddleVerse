// The one gateway every Firestore access passes through (installed on the SDK classes by firestoreQuotaGuard.js, so the
// ~40 call sites need no change). Firestore holds bookkeeping only (player counters, rewards, topics, ranking caches):
// puzzles are served without it. So a quota error, an outage or a slow answer must cost a feature, never a screen.
//
//   classify   RESOURCE_EXHAUSTED / UNAVAILABLE / DEADLINE_EXCEEDED, our own deadline, breaker and budget refusals
//   breaker    a quota error opens it at once; unavailable/deadline errors open it after 3 in a row. While open every
//              call is refused instantly (no SDK call, no retry storm, no read spent). After the open window ONE probe is
//              let through (half-open): success closes it, failure re-opens it for twice as long (cap 60 min).
//   budget     we stop at 80% of the free daily quota (reads and writes counted apart), leaving headroom for the app's
//              own direct reads/writes that this server cannot see. Counts are per machine; the shared total (other
//              machines, Cloud Monitoring's figure for all clients) is fed in with setShared()/setObserved().
//   counters   reads/writes/deletes per day (Pacific time, the quota's day) and per feature (route), plus error classes.
//   events     breaker_open, breaker_close, threshold (50/80/100% of reads or writes, once per day each): the monitoring
//              layer turns them into alerts and Supabase rows. This module does no I/O of its own.
import { AsyncLocalStorage } from 'node:async_hooks';

export const FREE_LIMITS = Object.freeze({ reads: 50_000, writes: 20_000, deletes: 20_000 });
export const THRESHOLDS = Object.freeze([0.5, 0.8, 1.0]);

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };

export const DEFAULTS = Object.freeze({
  budgetFraction: num(process.env.FIRESTORE_BUDGET_FRACTION, 0.8),
  quotaOpenMs: 60_000,               // first open window after a quota error; doubles on every failed probe
  outageOpenMs: 30_000,              // first open window after repeated unavailable/deadline errors
  maxOpenMs: 30 * 60_000,            // a failed probe costs no quota, so probing every 30 min at worst is cheap
  outageThreshold: 3,                // consecutive unavailable/deadline errors that open the breaker
  probeTimeoutMs: 15_000,            // a half-open probe that never answers is given up after this
  observedFreshMs: 30 * 60_000,      // Cloud Monitoring figure older than this is ignored
  maxFeatures: 40,
});

export class FirestoreDegradedError extends Error {
  constructor(reason, detail = '') {
    super(`Firestore ${reason === 'budget' ? 'daily budget used up' : reason === 'breaker' ? 'circuit breaker open' : reason}${detail ? `: ${detail}` : ''}`);
    this.name = 'FirestoreDegradedError';
    this.firestoreDegraded = reason;   // 'breaker' | 'budget' | 'timeout'
    this.quotaSkip = reason !== 'timeout'; // keeps utils/firestoreBestEffort.isFirestoreUnavailable() true
    if (reason === 'timeout') this.timeout = true;
  }
}
export const isDegraded = (e) => Boolean(e?.firestoreDegraded);

/** Provenance: set on an error that came out of the Firestore SDK (or our own refusal), so that a quota or unavailable error from
 *  ANY other library (another Google API's "Quota exceeded", a different gRPC service with code 8 or 14) is not taken for Firestore. */
export const FIRESTORE_ORIGIN = Symbol.for('riddleverse.firestoreOrigin');
export function markFirestoreError(err) {
  if (err && typeof err === 'object' && !err[FIRESTORE_ORIGIN]) {
    try { Object.defineProperty(err, FIRESTORE_ORIGIN, { value: true, enumerable: false, configurable: true }); } catch { /* frozen error: leave it */ }
  }
  return err;
}
export const isFirestoreOrigin = (e) => Boolean(e?.[FIRESTORE_ORIGIN] || e?.firestoreDegraded);

/** 'quota' | 'unavailable' | 'deadline' | 'breaker' | 'budget' | null (any other error: not an availability problem). */
export function classify(err) {
  if (!err) return null;
  if (err.firestoreDegraded === 'breaker') return 'breaker';
  if (err.firestoreDegraded === 'budget') return 'budget';
  if (err.firestoreDegraded === 'timeout') return 'deadline';   // only our own deadline: a bare `timeout` flag from another library is not Firestore
  const code = err.code;
  const msg = String(err.message || err.details || '');
  // Structure only (gRPC code, status name). A bare "Quota exceeded" is NOT enough: other Google APIs say that too. Whether the error
  // is Firestore's is a separate question, answered by provenance (markFirestoreError / isFirestoreOrigin).
  if (code === 8 || code === 'RESOURCE_EXHAUSTED' || /RESOURCE_EXHAUSTED/.test(msg)) return 'quota';
  if (code === 14 || code === 'UNAVAILABLE' || /^\d+ UNAVAILABLE\b/.test(msg)) return 'unavailable';
  if (code === 4 || code === 'DEADLINE_EXCEEDED' || /DEADLINE_EXCEEDED/.test(msg)) return 'deadline';
  return null;
}

/** The quota's day: Pacific time, resets at midnight PT. -> 'YYYY-MM-DD' */
const pacificFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }); // built once: refusal() calls this on every Firestore call
export function pacificDay(ms = Date.now()) {
  return pacificFormat.format(new Date(ms));
}

/** Start of the Pacific day containing ms, as epoch ms (for the Cloud Monitoring query window). */
export function pacificDayStart(ms = Date.now()) {
  const day = pacificDay(ms);
  // Midnight PT is 07:00 or 08:00 UTC depending on DST; find the one that formats back to the same day at 00:00.
  for (const h of [7, 8]) {
    const t = Date.parse(`${day}T${String(h).padStart(2, '0')}:00:00Z`);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', hour12: false }).format(new Date(t)));
    if (pacificDay(t) === day && hour % 24 === 0) return t;
  }
  return Date.parse(`${day}T08:00:00Z`);
}

const als = new AsyncLocalStorage();
const essentialAls = new AsyncLocalStorage();
/**
 * Runs fn with its Firestore READS exempt from the 80% budget (never from the breaker, the deadline or the counters). For the few
 * reads that keep core play intact (a player's puzzle position being migrated to Supabase); everything else is shed at the budget.
 */
export const essential = (fn) => essentialAls.run(true, fn);
/** Runs fn with a feature label (route or job) that the counters are attributed to. */
export const withFeature = (feature, fn) => als.run({ feature: String(feature).slice(0, 60), degraded: false }, fn);
/** Starts a feature scope for the rest of the current async flow (an Express middleware after the body parsers). */
export const enterFeature = (feature) => { const st = { feature: String(feature).slice(0, 60), degraded: false }; als.enterWith(st); return st; };
export const currentStore = () => als.getStore();
export const currentFeature = () => als.getStore()?.feature || 'background';

/** 'GET /fetch-next-puzzle-ios/math' -> 'GET /fetch-next-puzzle-ios/math'; ids and emails collapse to ':id'. No query, no user content. */
export function featureLabel(method, path) {
  const segs = String(path || '/').split('?')[0].split('/').filter(Boolean).slice(0, 4)
    .map((s) => (s.length > 24 || /\d|@/.test(s) ? ':id' : s));
  return `${String(method || 'GET').toUpperCase()} /${segs.join('/')}`;
}

const zero = () => ({ reads: 0, writes: 0, deletes: 0 });
const newBreaker = () => ({ state: 'closed', reason: null, openUntil: 0, opens: 0, lastOpenedAt: 0, consecutive: 0, probeAt: 0, windowMs: 0 });
const group = (kind) => (kind === 'reads' ? 'reads' : 'writes');

export function createGateway(opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const now = opts.now || Date.now;
  const listeners = [];
  const emit = (event, detail) => { for (const l of listeners) { try { l(event, detail); } catch { /* a listener must never break a request */ } } };

  const s = {
    day: pacificDay(now()),
    local: zero(),
    features: new Map(),          // feature -> {reads, writes, deletes, refused, errors}
    errors: { quota: 0, unavailable: 0, deadline: 0 },
    refused: { breaker: 0, budget: 0 },
    others: zero(),               // other machines' counts (from the shared store); this machine is `local`
    observed: null,               // {reads, writes, deletes, at, localAtObserved}  Cloud Monitoring, all clients
    breakers: { reads: newBreaker(), writes: newBreaker() }, // deletes share the writes breaker: the quotas are separate, the failures are not
    fired: new Set(),             // 'reads:50', ...  alerts already raised today
    previous: [],                 // yesterday's counters, kept when the day rolls until they have been flushed under their own day
    dirty: false,
  };

  function buildCounters() {
    const c = { reads: s.local.reads, writes: s.local.writes, deletes: s.local.deletes, quota_errors: s.errors.quota, unavailable_errors: s.errors.unavailable,
      deadline_errors: s.errors.deadline, refused_breaker: s.refused.breaker, refused_budget: s.refused.budget, breaker_opens: s.breakers.reads.opens + s.breakers.writes.opens };
    for (const [name, f] of s.features) c[`feature:${name}`] = f.reads + f.writes + f.deletes;
    return { day: s.day, counters: c };
  }

  function rollDay() {
    const d = pacificDay(now());
    if (d === s.day) return;
    // Keep yesterday's counts for the next flush, whoever touches the gateway first after midnight (a request, the flush timer, shutdown).
    const prev = buildCounters();
    if (Object.values(prev.counters).some((v) => v > 0)) { s.previous.push(prev); if (s.previous.length > 3) s.previous.shift(); }
    s.day = d; s.local = zero(); s.features = new Map(); s.errors = { quota: 0, unavailable: 0, deadline: 0 };
    s.refused = { breaker: 0, budget: 0 }; s.others = zero(); s.observed = null; s.fired = new Set(); s.dirty = true;
    // A quota breaker opened yesterday is stale: the quota has just reset. Let one probe through.
    for (const b of Object.values(s.breakers)) if (b.reason === 'quota') b.openUntil = Math.min(b.openUntil, now());
  }

  /** Best estimate of today's total for one counter, across machines and (when fresh) every client. */
  function total(kind) {
    const fromServers = s.others[kind] + s.local[kind];
    const o = s.observed;
    if (o && now() - o.at < cfg.observedFreshMs) {
      return Math.max(fromServers, o[kind] + (s.local[kind] - o.localAtObserved[kind]));
    }
    return fromServers;
  }
  const limit = (kind) => FREE_LIMITS[kind];
  const budget = (kind) => Math.floor(limit(kind) * cfg.budgetFraction);

  function checkThresholds() {
    for (const kind of ['reads', 'writes']) {
      const frac = total(kind) / limit(kind);
      for (const t of THRESHOLDS) {
        const key = `${kind}:${Math.round(t * 100)}`;
        if (frac >= t && !s.fired.has(key)) {
          s.fired.add(key); s.dirty = true;
          emit('threshold', { kind, level: Math.round(t * 100), used: total(kind), limit: limit(kind), day: s.day });
        }
      }
    }
  }

  function open(g, reason) {
    const b = s.breakers[g];
    const base = reason === 'quota' ? cfg.quotaOpenMs : cfg.outageOpenMs;
    const windowMs = Math.min(cfg.maxOpenMs, b.state === 'closed' ? base : Math.max(base, b.windowMs * 2));
    const wasClosed = b.state === 'closed';
    b.state = 'open'; b.reason = reason; b.windowMs = windowMs; b.openUntil = now() + windowMs;
    b.probeAt = 0; b.consecutive = 0; b.lastOpenedAt = now(); b.opens += 1; s.dirty = true;
    emit('breaker_open', { group: g, reason, openForMs: windowMs, reopened: !wasClosed, reads: total('reads'), writes: total('writes') });
  }
  function close(g) {
    const b = s.breakers[g];
    if (b.state === 'closed') return;
    const reason = b.reason;
    b.state = 'closed'; b.reason = null; b.openUntil = 0; b.consecutive = 0; b.probeAt = 0; b.windowMs = 0; s.dirty = true;
    emit('breaker_close', { group: g, reason });
  }

  function featureStats(feature) {
    let f = s.features.get(feature);
    if (!f) {
      if (s.features.size >= cfg.maxFeatures) feature = 'other';
      f = s.features.get(feature) || { reads: 0, writes: 0, deletes: 0, refused: 0, errors: 0 };
      s.features.set(feature, f);
    }
    return f;
  }

  const gw = {
    on(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    config: cfg,

    /** Why a call of this kind would be refused right now ('breaker' | 'budget'), or null. No side effects. */
    refusal(kind, at = now()) {
      rollDay();
      const b = s.breakers[group(kind)];
      if (b.state === 'open') return at < b.openUntil ? 'breaker' : null;           // window over: a probe may go
      if (b.state === 'half-open') return at - b.probeAt < cfg.probeTimeoutMs ? 'breaker' : null;
      if (kind === 'reads' && essentialAls.getStore()) return null; // essential reads are not shed by the budget, only by an open breaker
      return total(kind) >= budget(kind) ? 'budget' : null;
    },
    /** Optional-work gate for code that can skip a Firestore read without calling the SDK: true = go ahead. */
    allows(kind = 'reads') { return gw.refusal(kind) === null; },

    /** Records a call that was refused before reaching the SDK (also used by firestoreRead, which checks first). */
    noteRefused(why, feature = currentFeature()) {
      s.refused[why] += 1; s.dirty = true; featureStats(feature).refused += 1;
      const st = currentStore(); if (st) st.degraded = true;
    },

    /** Throws FirestoreDegradedError when the call must not be made. kind: 'reads' | 'writes' | 'deletes'. */
    before(kind, feature = currentFeature()) {
      const why = gw.refusal(kind);
      const b = s.breakers[group(kind)];
      if (why) {
        gw.noteRefused(why, feature);
        throw new FirestoreDegradedError(why, why === 'breaker' ? b.reason : kind);
      }
      if (b.state !== 'closed') { b.state = 'half-open'; b.probeAt = now(); return { probe: true }; } // this call is the probe
      return { probe: false };
    },

    /** A call finished: count it (n documents) and close the breaker if this was the probe. */
    succeeded(kind, n = 1, feature = currentFeature()) {
      rollDay();
      const c = Math.max(0, Math.floor(n));
      s.local[kind] += c; featureStats(feature)[kind] += c; s.dirty = true;
      const b = s.breakers[group(kind)];
      b.consecutive = 0;
      if (b.state === 'half-open') close(group(kind));
      checkThresholds();
    },

    /** A call failed: classify it and trip the breaker when it is an availability problem. Returns the class. */
    failed(kind, err, feature = currentFeature()) {
      rollDay();
      const cls = classify(err);
      if (cls === 'breaker' || cls === 'budget') return cls;
      if (!cls) {                                                // Firestore answered (permission denied, not found...): it is reachable
        if (s.breakers[group(kind)].state === 'half-open') close(group(kind));
        else s.breakers[group(kind)].consecutive = 0;
        return cls;
      }
      s.errors[cls] += 1; featureStats(feature).errors += 1; s.dirty = true;
      const st = currentStore(); if (st) st.degraded = true;   // the request that hit it was degraded, whatever it answers
      const g = group(kind);
      const b = s.breakers[g];
      if (b.state === 'half-open') { open(g, cls); return cls; }
      if (cls === 'quota') { open(g, 'quota'); return cls; }
      b.consecutive += 1;
      if (b.consecutive >= cfg.outageThreshold && b.state === 'closed') open(g, cls);
      return cls;
    },

    /** Other machines' totals and which alerts have fired, from the shared store. */
    setShared({ others, fired } = {}) {
      rollDay();
      if (others) s.others = { ...zero(), ...others };
      if (fired) for (const k of fired) s.fired.add(k);
      checkThresholds();
    },
    /** Cloud Monitoring's figure for the whole project (every client, including the Android SDK). */
    setObserved({ reads = 0, writes = 0, deletes = 0, at = now() } = {}) {
      rollDay();
      s.observed = { reads, writes, deletes, at, localAtObserved: { ...s.local } };
      checkThresholds();
    },

    isDirty: () => s.dirty,
    markClean: () => { s.dirty = false; },
    markDirty: () => { s.dirty = true; },
    /** What this machine would write to the shared store. */
    counters() { return buildCounters(); },   // today's counts as this process has them; no roll here (see drainPrevious)
    /** Rolls the day if the clock has passed midnight Pacific. The flush timer calls it, so yesterday is kept even when nothing else touches the gateway. */
    tick() { rollDay(); },
    /** Yesterday's counters (one entry per rolled day not yet flushed), removed from the gateway. */
    drainPrevious() { const p = s.previous; s.previous = []; return p; },
    /** Puts drained counters back (the flush failed), oldest first. */
    restorePrevious(list) { s.previous = [...list, ...s.previous].slice(-3); s.dirty = true; },
    firedAlerts: () => [...s.fired],

    isOpen(kind = 'reads') { rollDay(); return s.breakers[group(kind)].state !== 'closed'; },

    snapshot() {
      rollDay();
      const part = (kind) => ({ used: total(kind), serverOnly: s.others[kind] + s.local[kind], limit: limit(kind), budget: budget(kind),
        pct: Math.round((total(kind) / limit(kind)) * 1000) / 10 });
      const feats = [...s.features.entries()].sort((a, c) => (c[1].reads + c[1].writes) - (a[1].reads + a[1].writes)).slice(0, 15)
        .map(([name, f]) => ({ feature: name, ...f }));
      return {
        day: s.day,
        breaker: Object.fromEntries(Object.entries(s.breakers).map(([g, b]) => [g, { state: b.state, reason: b.reason, openUntil: b.openUntil ? new Date(b.openUntil).toISOString() : null,
          opens: b.opens, lastOpenedAt: b.lastOpenedAt ? new Date(b.lastOpenedAt).toISOString() : null }])),
        reads: part('reads'), writes: part('writes'), deletes: part('deletes'),
        thisMachine: { ...s.local },
        observed: s.observed ? { reads: s.observed.reads, writes: s.observed.writes, deletes: s.observed.deletes, at: new Date(s.observed.at).toISOString() } : null,
        errors: { ...s.errors }, refused: { ...s.refused }, features: feats, alertsFiredToday: [...s.fired],
      };
    },
    _reset() {
      s.day = pacificDay(now()); s.local = zero(); s.features = new Map(); s.errors = { quota: 0, unavailable: 0, deadline: 0 };
      s.refused = { breaker: 0, budget: 0 }; s.others = zero(); s.observed = null; s.fired = new Set(); s.dirty = false;
      s.breakers = { reads: newBreaker(), writes: newBreaker() };
    },
  };
  return gw;
}

/** The process-wide gateway. */
export const gateway = createGateway();
