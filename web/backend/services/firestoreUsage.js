// Measures and alerts on Firestore use WITHOUT touching Firestore: the gateway's counters are written to the Supabase table
// firestore_usage_daily (one row per day, scope and counter; at most one batched upsert a minute per process, only when
// something changed; never per request), read back every two minutes to learn the other machines' totals, and pushed as daily
// gauges to the existing app-failure-reporter usage dashboard. Alerts go through the existing failure reporter (which emails
// and dedupes): one per threshold per day (50, 80, 100% of reads or writes) and one per breaker opening.
//
// The messages are fixed text WITHOUT digits on purpose: the reporter collapses digits when it fingerprints a message, so
// "50%" and "80%" would be one email per hour instead of two.
import crypto from 'node:crypto';
import { gateway as defaultGateway, FREE_LIMITS } from '../utils/firestoreGateway.js';

// Which threshold crossings are EMAILED. 50% is informational only: before the boot-read fix a normal day was 22,000 to 28,000 reads, i.e.
// 44-56% of the free quota, so a 50% email would have fired on a normal day. It is still recorded (daily gauges firestore.reads_pct and
// firestore.writes_pct in the reporter's Usage table, and the firestore_usage_summary view) as the daily digest line; only 80% and 100% email.
// 80% = 40,000 reads / 16,000 writes: a pre-fix normal day peaked at 28,000, so it does not trip it. Re-tune once the post-fix volume is measured.
export const ALERT_LEVELS = Object.freeze([80, 100]);
/** Breaker alerts: at most one email per breaker (reads / writes) per 6 hours, however often it flaps (shared across machines and restarts). */
export const BREAKER_ALERT_COOLDOWN_MS = 6 * 3_600_000;
/** ...unless the breaker stayed CLOSED for this long before opening again: that is a second, distinct outage, and it emails even inside the cool-down. */
export const BREAKER_RECOVERY_MS = 15 * 60_000;
const WORDS = { 50: 'half of', 80: 'four fifths of', 100: 'all of' };
const TAIL = {
  50: 'nothing is degraded yet',
  80: 'optional features degrade from here (the server stops its own Firestore calls to leave room for the app)',
  100: 'optional features stay degraded until the quota resets at midnight Pacific',
};
/** Alert text for a threshold event. Exported for the tests. */
export function thresholdMessage(kind, level) {
  return `Firestore daily ${kind} are at ${WORDS[level]} the free quota: ${TAIL[level]}`;
}
const BREAKER_REASON = { quota: 'the free quota ran out', unavailable: 'Firestore is unreachable', deadline: 'Firestore is too slow to answer' };
export function breakerMessage(group, reason) {
  return `Firestore circuit breaker opened for ${group} because ${BREAKER_REASON[reason] || 'of errors'}: optional features are degraded, puzzles are still served`;
}

const PRUNE_AFTER_DAYS = 14;
const SHARED_SCOPES = new Set(['monitor', 'alerts']);

/** The Supabase side. `supabase` is the service-role client the backend already uses. */
const PAGE = 1000;
export function createSupabaseUsageStore(supabase) {
  const T = 'firestore_usage_daily';
  const missing = (error) => error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message || ''));
  return {
    async upsert(day, scope, counters) {
      const rows = Object.entries(counters).map(([counter, value]) => ({ day, scope, counter, value: Math.round(value), updated_at: new Date().toISOString() }));
      if (!rows.length) return;
      const { error } = await supabase.from(T).upsert(rows, { onConflict: 'day,scope,counter' });
      if (error) throw Object.assign(new Error(`usage upsert failed: ${error.message}`), { tableMissing: missing(error) });
    },
    /**
     * The rows a machine needs, read in pages: PostgREST caps one response at max-rows (1000 by default), and every process start adds a
     * scope, so one big unordered query would be cut at random. Only the counters the budget needs (reads, writes, deletes per scope) and the
     * small 'monitor' and 'alerts' scopes are fetched, each ordered and paged until a short page.
     */
    async loadDay(day) {
      const page = async (apply) => {
        const out = [];
        for (let from = 0; from < 50_000; from += PAGE) {
          const q = apply(supabase.from(T).select('scope,counter,value,updated_at').eq('day', day)).order('scope').order('counter').range(from, from + PAGE - 1);
          const { data, error } = await q;
          if (error) throw Object.assign(new Error(`usage load failed: ${error.message}`), { tableMissing: missing(error) });
          out.push(...(data || []));
          if (!data || data.length < PAGE) break;
        }
        return out;
      };
      const [totals, shared] = await Promise.all([page((q) => q.in('counter', ['reads', 'writes', 'deletes'])), page((q) => q.in('scope', ['monitor', 'alerts']))]);
      return [...totals.filter((r) => r.scope !== 'monitor' && r.scope !== 'alerts'), ...shared];
    },
    /** Only the alert flags and timestamps of one day (for the breaker cool-down across midnight). */
    async loadAlerts(day) {
      const { data, error } = await supabase.from(T).select('scope,counter,value,updated_at').eq('day', day).eq('scope', 'alerts').limit(500);
      if (error) throw Object.assign(new Error(`usage load failed: ${error.message}`), { tableMissing: missing(error) });
      return data || [];
    },
    async prune(beforeDay) {
      const { error } = await supabase.from(T).delete().lt('day', beforeDay);
      if (error) throw new Error(`usage prune failed: ${error.message}`);
    },
  };
}

const dayMinus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export function createUsageReporter({
  gateway = defaultGateway, store, report = () => {}, pushUsage = async () => {}, log = console,
  scope = `${process.env.FLY_MACHINE_ID || 'local'}.${crypto.randomBytes(2).toString('hex')}`,
  now = Date.now, flushMs = 60_000, refreshMs = 120_000, usageMs = 10 * 60_000, retryAfterErrorMs = 60 * 60_000,
} = {}) {
  let disabledUntil = 0, lastUsagePush = 0, lastPrune = '', timers = [], warnedAt = 0, flushing = null;
  const pendingRows = new Map();   // 'alerts' scope counters to write at the next flush: flags (1) and breaker alert times (epoch seconds)
  const breakerAlertAt = { reads: 0, writes: 0 }; // ms; the latest breaker alert, from this process or (via refresh) any machine
  const breakerClosedAt = { reads: 0, writes: 0 }; // ms; the latest time a breaker closed (recovered), likewise
  let flagsDay = '';
  const flagsToday = new Set();   // every flag under scope 'alerts' (threshold alerts and one-off notices), loaded by refresh()

  const warn = (what, e) => { if (now() - warnedAt > 3_600_000) { warnedAt = now(); log.warn(`[firestore-usage] ${what}: ${e?.message || e}`); } };
  const guard = async (what, fn) => {
    if (!store || now() < disabledUntil) return undefined;
    try { return await fn(); } catch (e) {
      if (e?.tableMissing) disabledUntil = now() + retryAfterErrorMs; // migration not applied yet: stay quiet, try again in an hour
      warn(what, e); return undefined;
    }
  };

  const onEvent = (event, d) => {
    try {
      if (event === 'breaker_open') {
        // A failed probe re-opens the breaker: that is the same episode, not a new one. And an episode that flaps (open, closed, open)
        // must not email every time: one email per breaker per cool-down, whichever machine raised the last one.
        const g = d.group;
        const coolDownOver = now() - breakerAlertAt[g] >= BREAKER_ALERT_COOLDOWN_MS;
        const recoveredSinceAlert = breakerClosedAt[g] > breakerAlertAt[g] && now() - breakerClosedAt[g] >= BREAKER_RECOVERY_MS;
        if (!d.reopened && (coolDownOver || recoveredSinceAlert)) {
          breakerAlertAt[g] = now();
          pendingRows.set(`breaker_${g}_at`, Math.floor(now() / 1000));
          report(`firestore.breaker.${g}`, new Error(breakerMessage(g, d.reason)), { group: g, reason: d.reason });
        }
        void flush();
      } else if (event === 'breaker_close') {
        breakerClosedAt[d.group] = now();
        pendingRows.set(`breaker_${d.group}_closed_at`, Math.floor(now() / 1000));
        void flush();
      } else if (event === 'threshold') {
        if (!ALERT_LEVELS.includes(d.level)) { void flush(); return; }     // 50%: the daily gauges carry it, no email
        report(`firestore.usage.${d.kind}`, new Error(thresholdMessage(d.kind, d.level)), { kind: d.kind, level: String(d.level), day: d.day });
        pendingRows.set(`alert_${d.kind}_${d.level}`, 1);
        void flush();
      }
    } catch { /* alerting must never break a request */ }
  };

  /** Writes this process's counters (and any new alert flags) if anything changed. Never throws. */
  let rerun = false;
  function flush() {
    if (flushing) { rerun = true; return flushing; }   // asked again while writing: write once more afterwards, so a flag raised meanwhile is not left for the next timer tick
    flushing = (async () => {
      let wrote = false;
      do { rerun = false; wrote = (await flushOnce()) || wrote; } while (rerun);
      return wrote;
    })().finally(() => { flushing = null; });
    return flushing;
  }

  async function flushOnce() {
    gateway.tick();                                   // roll the day even if no Firestore call has happened since midnight
    const prev = gateway.drainPrevious();             // yesterday's last counts, still to be written under yesterday's date
    const dirty = gateway.isDirty();
    if (!dirty && !pendingRows.size && !prev.length) return false;
    const { day, counters } = gateway.counters();
    gateway.markClean();
    const idle = Object.values(counters).every((v) => !v);   // a new day with nothing counted yet: no rows to write
    const ok = await guard('flush', async () => {
      for (const p of prev) await store.upsert(p.day, scope, p.counters);
      if (!idle) await store.upsert(day, scope, counters);
      if (pendingRows.size) { const rows = Object.fromEntries(pendingRows); await store.upsert(day, 'alerts', rows); for (const k of Object.keys(rows)) pendingRows.delete(k); }
      return true;
    });
    if (!ok) { gateway.restorePrevious(prev); gateway.markDirty(); }
    return Boolean(ok);
  }

  const noteBreakerAlert = (r) => {
    let m = /^breaker_(reads|writes)_at$/.exec(r.counter);
    if (m) breakerAlertAt[m[1]] = Math.max(breakerAlertAt[m[1]], Number(r.value) * 1000);
    m = /^breaker_(reads|writes)_closed_at$/.exec(r.counter);
    if (m) breakerClosedAt[m[1]] = Math.max(breakerClosedAt[m[1]], Number(r.value) * 1000);
  };

  /** Learns the other machines' totals, Cloud Monitoring's figure and today's alert flags. Never throws. */
  async function refresh() {
    const day = gateway.snapshot().day;
    const rows = await guard('refresh', () => store.loadDay(day));
    if (!rows) return false;
    if (day !== flagsDay) { flagsDay = day; flagsToday.clear(); }
    const others = { reads: 0, writes: 0, deletes: 0 };
    const monitor = {}; let monitorAt = 0; const fired = [];
    for (const r of rows) {
      if (r.scope === 'monitor') { monitor[r.counter] = Number(r.value); monitorAt = Math.max(monitorAt, Date.parse(r.updated_at) || 0); continue; }
      if (r.scope === 'alerts') { flagsToday.add(r.counter); noteBreakerAlert(r); const m = /^alert_(reads|writes)_(\d+)$/.exec(r.counter); if (m) fired.push(`${m[1]}:${m[2]}`); continue; }
      if (r.scope === scope || SHARED_SCOPES.has(r.scope)) continue;
      if (r.counter in others) others[r.counter] += Number(r.value);
    }
    gateway.setShared({ others, fired });
    // The cool-down must hold across midnight Pacific: yesterday's breaker alert times too.
    if (typeof store.loadAlerts === 'function') {
      const yesterday = await guard('refresh alerts', () => store.loadAlerts(dayMinus(day, 1)));
      for (const r of yesterday || []) noteBreakerAlert(r);
    }
    if (monitorAt && 'reads' in monitor) gateway.setObserved({ reads: monitor.reads || 0, writes: monitor.writes || 0, deletes: monitor.deletes || 0, at: monitorAt });
    return true;
  }

  /** One notice per day across all machines (e.g. 'the monitor lacks permission'): raised once, remembered in the shared table. */
  async function alertOnce(name, flow, message, ctx = {}) {
    const flag = `alert_${name}`;
    const d = gateway.snapshot().day;
    // A machine that just woke has not loaded today's flags yet: learn them first, or every cold start re-sends the notice.
    if (d !== flagsDay) await refresh();
    if (d !== flagsDay) { flagsDay = d; flagsToday.clear(); }
    if (flagsToday.has(flag)) return false;
    flagsToday.add(flag); pendingRows.set(flag, 1);
    try { report(flow, new Error(message), ctx); } catch { /* never throws */ }
    void flush();
    return true;
  }

  /** Cloud Monitoring's result goes to the shared store so every machine's budget sees it. */
  async function saveObserved(day, { reads, writes, deletes }) {
    gateway.setObserved({ reads, writes, deletes, at: now() });
    await guard('save monitor figure', () => store.upsert(day, 'monitor', { reads, writes, deletes }));
  }

  /** Daily gauges for the existing app-failure-reporter dashboard (its /v1/usage endpoint), at most every usageMs. */
  async function pushGauges(force = false) {
    if (!force && now() - lastUsagePush < usageMs) return false;
    lastUsagePush = now();
    const s = gateway.snapshot();
    try {
      await pushUsage([
        { metric: 'firestore.reads', value: s.reads.used, day: s.day }, { metric: 'firestore.writes', value: s.writes.used, day: s.day },
        { metric: 'firestore.reads_pct', value: s.reads.pct, day: s.day }, { metric: 'firestore.writes_pct', value: s.writes.pct, day: s.day },
        { metric: 'firestore.refused', value: s.refused.breaker + s.refused.budget, day: s.day },
        { metric: 'firestore.breaker_opens', value: s.breaker.reads.opens + s.breaker.writes.opens, day: s.day },
      ]);
    } catch (e) { warn('usage push', e); }
    return true;
  }

  async function tick() {
    await flush(); await refresh(); await pushGauges();
    const day = gateway.snapshot().day;
    if (lastPrune !== day) { lastPrune = day; await guard('prune', () => store.prune(dayMinus(day, PRUNE_AFTER_DAYS))); }
  }

  return {
    scope, onEvent, flush, refresh, saveObserved, alertOnce, pushGauges, tick,
    start() {
      gateway.on(onEvent);
      timers.push(setInterval(() => void flush(), flushMs), setInterval(() => void tick(), refreshMs));
      for (const t of timers) t.unref?.();
      void refresh();
    },
    stop() { for (const t of timers) clearInterval(t); timers = []; },
  };
}

export { FREE_LIMITS };
