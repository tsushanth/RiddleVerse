// Firestore use is measured and alerted on without touching Firestore: counters are batched into one Supabase table (at most
// one write a minute per process, none per request), machines see each other's totals, each threshold and each breaker opening
// raises one alert, and a missing table or a failing Supabase never breaks anything. Fakes only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

console.warn = () => {};
const { createGateway, FREE_LIMITS } = await import('../utils/firestoreGateway.js');
const { createUsageReporter, createSupabaseUsageStore, thresholdMessage, breakerMessage, BREAKER_ALERT_COOLDOWN_MS, BREAKER_RECOVERY_MS } = await import('../services/firestoreUsage.js');
const { installFirestoreQuotaGuard } = await import('../utils/firestoreQuotaGuard.js');

const quota = () => Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 });
function clock(start = Date.parse('2026-11-28T18:00:00Z')) { const c = { t: start, now: () => c.t, tick: (ms) => { c.t += ms; } }; return c; }

/** In-memory stand-in for the firestore_usage_daily table. */
function fakeStore(c) {
  const rows = new Map();
  const st = { upserts: 0, loads: 0, prunes: 0, fail: null, rows };
  st.upsert = async (day, scope, counters) => {
    if (st.fail) throw st.fail; st.upserts += 1;
    for (const [counter, value] of Object.entries(counters)) rows.set(`${day}|${scope}|${counter}`, { day, scope, counter, value, updated_at: new Date(c.now()).toISOString() });
  };
  st.loadDay = async (day) => { if (st.fail) throw st.fail; st.loads += 1; return [...rows.values()].filter((r) => r.day === day); };
  st.loadAlerts = async (day) => [...rows.values()].filter((r) => r.day === day && r.scope === 'alerts');
  st.prune = async () => { st.prunes += 1; };
  return st;
}
/** One "machine": its own gateway and reporter on the shared store and clock. */
function machine(c, store, name, reports) {
  const gw = createGateway({ now: c.now });
  const rep = createUsageReporter({ gateway: gw, store, scope: name, now: c.now, report: (flow, err, ctx) => reports.push({ flow, message: err.message, ctx }), pushUsage: async () => {}, log: { warn() {} } });
  gw.on(rep.onEvent);
  class Ref { async get() { return machine.impl(); } async set() { return {}; } }
  installFirestoreQuotaGuard({ DocumentReference: Ref }, () => {}, { gateway: gw });
  return { gw, rep, ref: new Ref() };
}
machine.impl = async () => ({ exists: true });

test('counters are written in batches, never per request, and an idle process writes nothing', async () => {
  const c = clock(); const store = fakeStore(c); const m = machine(c, store, 'm1', []);
  for (let i = 0; i < 100; i++) await m.ref.get();
  assert.equal(store.upserts, 0);
  assert.equal(await m.rep.flush(), true);
  assert.equal(store.upserts, 1);
  assert.equal(store.rows.get('2026-11-28|m1|reads').value, 100);
  assert.equal(await m.rep.flush(), false);
  assert.equal(store.upserts, 1);
  await m.ref.get(); await m.rep.flush();
  assert.equal(store.rows.get('2026-11-28|m1|reads').value, 101);
});

test('a machine learns what the others spent and its budget uses the combined total', async () => {
  const c = clock(); const store = fakeStore(c); const a = machine(c, store, 'a', []); const b = machine(c, store, 'b', []);
  b.gw.setShared({ others: { reads: 0 } });
  store.rows.set('2026-11-28|b|reads', { day: '2026-11-28', scope: 'b', counter: 'reads', value: 39_999, updated_at: new Date(c.now()).toISOString() });
  await a.rep.refresh();
  assert.equal(a.gw.snapshot().reads.used, 39_999);
  await a.ref.get();                                                     // the 40,000th read of the day: allowed
  await assert.rejects(a.ref.get(), (e) => e.firestoreDegraded === 'budget');
});

test('80% and 100% of reads and writes each raise one alert (50% does not email), and the breaker opening raises one; no digits in any text', async () => {
  const c = clock(); const store = fakeStore(c); const reports = []; const m = machine(c, store, 'm1', reports);
  for (const [r, w] of [[25_000, 0], [40_000, 10_000], [50_000, 16_000], [50_000, 20_000]]) m.gw.setObserved({ reads: r, writes: w, at: c.now() });
  const msgs = reports.filter((r) => r.flow.startsWith('firestore.usage')).map((r) => r.message);
  assert.equal(msgs.length, 4);
  assert.equal(new Set(msgs).size, 4, 'one distinct text per kind and level');
  for (const m2 of msgs) assert.doesNotMatch(m2, /\d/, 'digits are collapsed by the reporter, which would merge the levels');
  assert.deepEqual(msgs[0], thresholdMessage('reads', 80));
  const m2b = machine(c, store, 'm2', reports);                        // the first machine is over its budget already
  machine.impl = async () => { throw quota(); };
  await assert.rejects(m2b.ref.get());
  for (let i = 0; i < 20; i++) await assert.rejects(m2b.ref.get());
  machine.impl = async () => ({ exists: true });
  const breaker = reports.filter((r) => r.flow.startsWith('firestore.breaker'));
  assert.equal(breaker.length, 1, 'refused calls do not raise more alerts');
  assert.equal(breaker[0].message, breakerMessage('reads', 'quota'));
  assert.doesNotMatch(breaker[0].message, /\d/);
});

test('a second machine does not repeat an alert the first already raised today', async () => {
  const c = clock(); const store = fakeStore(c); const ra = []; const rb = [];
  const a = machine(c, store, 'a', ra); const b = machine(c, store, 'b', rb);
  a.gw.setObserved({ reads: 40_500, at: c.now() });
  await a.rep.flush();
  assert.equal(ra.length, 1);
  await b.rep.refresh();                                                 // learns the alert flag and the figure
  b.gw.setObserved({ reads: 41_000, at: c.now() });
  assert.equal(rb.length, 0);
});

test('Supabase failing or the table missing never throws, and is not retried for an hour', async () => {
  const c = clock(); const store = fakeStore(c); const m = machine(c, store, 'm1', []);
  await m.ref.get();
  store.fail = Object.assign(new Error('relation does not exist'), { tableMissing: true });
  assert.equal(await m.rep.flush(), false);
  assert.equal(m.gw.isDirty(), true, 'the counts are kept and written later');
  store.fail = null; c.tick(30 * 60_000);
  assert.equal(await m.rep.flush(), false, 'still within the hour');
  c.tick(31 * 60_000);
  assert.equal(await m.rep.flush(), true);
  assert.equal(store.rows.get('2026-11-28|m1|reads').value, 1);
});

test('Cloud Monitoring\'s figure is saved for every machine and counts toward their budgets', async () => {
  const c = clock(); const store = fakeStore(c); const a = machine(c, store, 'a', []); const b = machine(c, store, 'b', []);
  await a.rep.saveObserved('2026-11-28', { reads: 41_000, writes: 10, deletes: 0 });
  await b.rep.refresh();
  assert.equal(b.gw.snapshot().observed.reads, 41_000);
  await assert.rejects(b.ref.get(), (e) => e.firestoreDegraded === 'budget');
});

test('daily gauges go to the reporter dashboard at most every ten minutes', async () => {
  const c = clock(); const store = fakeStore(c); let pushes = 0, last;
  const gw = createGateway({ now: c.now });
  const rep = createUsageReporter({ gateway: gw, store, now: c.now, pushUsage: async (items) => { pushes += 1; last = items; }, log: { warn() {} } });
  await rep.pushGauges(); await rep.pushGauges(); c.tick(11 * 60_000); await rep.pushGauges();
  assert.equal(pushes, 2);
  assert.deepEqual(last.map((i) => i.metric).sort(), ['firestore.breaker_opens', 'firestore.reads', 'firestore.reads_pct', 'firestore.refused', 'firestore.writes', 'firestore.writes_pct']);
});

test('the Supabase store upserts on (day, scope, counter) and tolerates a missing table', async () => {
  const calls = [];
  const supa = (error) => ({ from: (t) => ({ upsert: async (rows, o) => { calls.push([t, rows, o]); return { error }; }, select: () => { const q = { eq: () => q, in: () => q, order: () => q, range: () => q, limit: () => q, then: (res) => res({ data: [], error }) }; return q; }, delete: () => ({ lt: async () => ({ error }) }) }) });
  await createSupabaseUsageStore(supa(null)).upsert('2026-11-28', 'm1', { reads: 3.4, writes: 1 });
  assert.equal(calls[0][0], 'firestore_usage_daily');
  assert.deepEqual(calls[0][2], { onConflict: 'day,scope,counter' });
  assert.deepEqual(calls[0][1].map((r) => [r.counter, r.value]), [['reads', 3], ['writes', 1]]);
  await assert.rejects(createSupabaseUsageStore(supa({ code: '42P01', message: 'relation "firestore_usage_daily" does not exist' })).loadDay('2026-11-28'), (e) => e.tableMissing === true);
});

test('measuring never reads or writes Firestore', () => {
  for (const f of ['../services/firestoreUsage.js', '../utils/firestoreGateway.js', '../routes/firestoreUsage.routes.js']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /firebaseAdmin|firebase-admin|\.collection\(|\.firestore\(/, f);
  }
  assert.ok(FREE_LIMITS.reads === 50_000 && FREE_LIMITS.writes === 20_000);
});

test('a normal day does not alert: 28,000 reads (the busiest pre-fix day) and 25,000 (50%) email nothing, but the daily gauge carries the percentage', async () => {
  const c = clock(); const store = fakeStore(c); const reports = []; let gauges;
  const gw = createGateway({ now: c.now });
  const rep = createUsageReporter({ gateway: gw, store, now: c.now, report: (f, e) => reports.push([f, e.message]), pushUsage: async (i) => { gauges = i; }, log: { warn() {} } });
  gw.on(rep.onEvent);
  gw.setObserved({ reads: 25_000, writes: 9_000, at: c.now() }); gw.setObserved({ reads: 28_000, writes: 9_500, at: c.now() });
  assert.deepEqual(reports, []);
  await rep.pushGauges(true);
  assert.equal(gauges.find((g) => g.metric === 'firestore.reads_pct').value, 56);
  gw.setObserved({ reads: 40_000, at: c.now() });
  assert.equal(reports.length, 1);
  assert.equal(reports[0][1], thresholdMessage('reads', 80));
});

/** Opens the read breaker with a quota error, closes it with a successful probe. */
async function episode(c, m) {
  machine.impl = async () => { throw quota(); };
  await assert.rejects(m.ref.get());
  c.tick(m.gw.config.quotaOpenMs + 1);
  machine.impl = async () => ({ exists: true });
  await m.ref.get();                                                 // probe succeeds: closed
}

test('a breaker that flaps sends one email, but a second outage after a full recovery emails again (even inside the six hours)', async () => {
  const c = clock(); const store = fakeStore(c); const reports = []; const m = machine(c, store, 'm1', reports);
  const breaker = () => reports.filter((r) => r.flow === 'firestore.breaker.reads').length;
  for (let i = 0; i < 4; i++) await episode(c, m);                    // four episodes back to back: it never stayed closed
  assert.equal(m.gw.snapshot().breaker.reads.opens, 4);
  assert.equal(breaker(), 1);
  c.tick(5 * 60_000); await episode(c, m);
  assert.equal(breaker(), 1, 'closed for only five minutes: still the same flapping');
  c.tick(BREAKER_RECOVERY_MS + 1); await episode(c, m);
  assert.equal(breaker(), 2, 'closed for a full recovery interval, then down again: a distinct outage');
  c.tick(BREAKER_ALERT_COOLDOWN_MS + 1); await episode(c, m);
  assert.equal(breaker(), 3, 'and after the cool-down in any case');
});

test('a failed probe re-opens the breaker without a new email', async () => {
  const c = clock(); const store = fakeStore(c); const reports = []; const m = machine(c, store, 'm1', reports);
  machine.impl = async () => { throw quota(); };
  await assert.rejects(m.ref.get());
  for (let i = 0; i < 3; i++) { c.tick(31 * 60_000); await assert.rejects(m.ref.get()); }   // each probe fails and re-opens it
  machine.impl = async () => ({ exists: true });
  assert.ok(m.gw.snapshot().breaker.reads.opens >= 4);
  assert.equal(reports.filter((r) => r.flow === 'firestore.breaker.reads').length, 1);
});

test('the cool-down holds across machines, restarts and midnight Pacific', async () => {
  const c = clock(Date.parse('2026-11-29T07:55:00Z'));                // 23:55 PST
  const store = fakeStore(c); const ra = []; const rb = []; const rc = [];
  const a = machine(c, store, 'a', ra);
  await episode(c, a); await a.rep.flush();
  assert.equal(ra.length, 1);
  const b = machine(c, store, 'b', rb);                               // another machine, or the same one after a restart
  await b.rep.refresh(); await episode(c, b);
  assert.equal(rb.filter((r) => r.flow.startsWith('firestore.breaker')).length, 0);
  c.tick(10 * 60_000);                                                // 00:05 PST: a new Pacific day, closed for only ten minutes
  const d = machine(c, store, 'd', rc);
  await d.rep.refresh(); await episode(c, d);
  assert.equal(rc.filter((r) => r.flow.startsWith('firestore.breaker')).length, 0, 'yesterday\'s alert time is still honoured');
});

test('the Supabase store pages its reads: more than 1000 scopes are not cut off, and the monitor and alert rows are always found', async () => {
  const day = '2026-11-28'; const MAXROWS = 1000;
  const all = [];
  for (let i = 0; i < 2600; i++) for (const counter of ['reads', 'writes', 'deletes']) all.push({ day, scope: `m${String(i).padStart(4, '0')}`, counter, value: 1, updated_at: '2026-11-28T18:00:00Z' });
  for (let i = 0; i < 2600; i++) all.push({ day, scope: `m${String(i).padStart(4, '0')}`, counter: 'feature:GET /x', value: 1, updated_at: '2026-11-28T18:00:00Z' });
  all.push({ day, scope: 'monitor', counter: 'reads', value: 41_000, updated_at: '2026-11-28T18:00:00Z' });
  all.push({ day, scope: 'alerts', counter: 'alert_reads_80', value: 1, updated_at: '2026-11-28T18:00:00Z' });
  // A PostgREST stand-in: filters, ordering and a hard cap of 1000 rows per response, whatever range is asked for.
  const query = (rows) => {
    const q = { _rows: rows, _from: 0, _to: Infinity,
      select() { return q; }, eq(c, v) { q._rows = q._rows.filter((r) => r[c] === v); return q; },
      in(c, vs) { q._rows = q._rows.filter((r) => vs.includes(r[c])); return q; },
      order(c) { q._rows = [...q._rows].sort((a, b) => String(a[c]).localeCompare(String(b[c]))); return q; },
      range(a, b) { q._from = a; q._to = b; return q; }, limit() { return q; },
      then(res) { res({ data: q._rows.slice(q._from, Math.min(q._to + 1, q._from + MAXROWS)), error: null }); } };
    return q;
  };
  const store = createSupabaseUsageStore({ from: () => query(all) });
  const rows = await store.loadDay(day);
  assert.equal(rows.filter((r) => r.counter === 'reads' && /^m\d{4}$/.test(r.scope)).length, 2600, 'every machine\'s read count');
  assert.equal(rows.some((r) => r.scope === 'monitor' && r.value === 41_000), true);
  assert.equal(rows.some((r) => r.scope === 'alerts'), true);
  assert.equal(rows.some((r) => r.counter.startsWith('feature:')), false, 'per-route counters are not needed and not loaded');
});

test('a recovery seen by one machine lets another machine email a second outage', async () => {
  const c = clock(); const store = fakeStore(c); const ra = []; const rb = [];
  const a = machine(c, store, 'a', ra); const b = machine(c, store, 'b', rb);
  await episode(c, a); await a.rep.flush();
  assert.equal(ra.length, 1);
  c.tick(BREAKER_RECOVERY_MS + 1);
  await b.rep.refresh(); await episode(c, b);
  assert.equal(rb.filter((r) => r.flow.startsWith('firestore.breaker')).length, 1);
});

test('midnight Pacific with no Firestore call afterwards: the flush timer still writes yesterday\'s last counts under yesterday', async () => {
  const c = clock(Date.parse('2026-11-29T07:59:30Z'));                // 23:59:30 PST on the 28th
  const store = fakeStore(c); const m = machine(c, store, 'm1', []);
  for (let i = 0; i < 5; i++) await m.ref.get();                      // counted, not yet flushed (the minute timer had not fired)
  assert.equal(store.upserts, 0);
  c.tick(60_000);                                                      // 00:00:30 on the 29th; nobody touches Firestore or the gateway
  await m.rep.flush();                                                 // what the timer (or shutdown) calls
  assert.equal(store.rows.get('2026-11-28|m1|reads')?.value, 5);
  assert.equal([...store.rows.keys()].some((k) => k.startsWith('2026-11-29|m1|')), false, 'no empty rows for the new day');
});

test('a call after midnight rolls the day first: yesterday\'s counts are kept and flushed with today\'s', async () => {
  const c = clock(Date.parse('2026-11-29T07:59:30Z'));
  const store = fakeStore(c); const m = machine(c, store, 'm1', []);
  for (let i = 0; i < 5; i++) await m.ref.get();
  c.tick(60_000);
  await m.ref.get();                                                   // the first touch after midnight rolls the day
  await m.rep.flush();
  assert.equal(store.rows.get('2026-11-28|m1|reads').value, 5);
  assert.equal(store.rows.get('2026-11-29|m1|reads').value, 1);
});

test('yesterday\'s counts survive a failed flush and are written when Supabase is back', async () => {
  const c = clock(Date.parse('2026-11-29T07:59:30Z'));
  const store = fakeStore(c); const m = machine(c, store, 'm1', []);
  for (let i = 0; i < 4; i++) await m.ref.get();
  c.tick(60_000);
  store.fail = new Error('supabase down');
  assert.equal(await m.rep.flush(), false);
  store.fail = null; c.tick(61 * 60_000);                              // past the hour the reporter waits after an error
  await m.rep.flush();
  assert.equal(store.rows.get('2026-11-28|m1|reads')?.value, 4);
});

test('shutdown flushes the counters on SIGINT as well as SIGTERM (Fly stops a machine with SIGINT by default)', () => {
  const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(src, /process\.on\('SIGTERM', shutdown\)/);
  assert.match(src, /process\.on\('SIGINT', shutdown\)/);
  assert.match(src, /firestoreUsage\?\.flush\(\)/);
});
