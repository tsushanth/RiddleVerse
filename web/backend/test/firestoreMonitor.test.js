// Ground truth for Firestore use comes from Cloud Monitoring (every client, including the Android SDK) at no Firestore cost:
// one aggregated series per metric, at most one poll every ten minutes, a missing permission is an alert and a status (not a
// failure), and the figure feeds the same budget and 50/80/100% alerts as the server's own counters. Fakes only.
import { test } from 'node:test';
import assert from 'node:assert/strict';

console.warn = () => {};
const { createGateway, pacificDayStart } = await import('../utils/firestoreGateway.js');
const { createUsageReporter } = await import('../services/firestoreUsage.js');
const { createMonitor, buildUrl, sumSeries, METRICS } = await import('../services/firestoreMonitor.js');

function clock(start = Date.parse('2026-11-28T18:00:00Z')) { const c = { t: start, now: () => c.t, tick: (ms) => { c.t += ms; } }; return c; }
const series = (n) => ({ timeSeries: [{ points: [{ value: { int64Value: String(n) } }] }] });

function setup({ figures = { reads: 12_345, writes: 678, deletes: 9 }, status = 200 } = {}) {
  const c = clock(); const urls = []; const reports = []; const rows = [];
  const gw = createGateway({ now: c.now });
  const store = { upsert: async (day, scope, counters) => { rows.push([day, scope, counters]); }, loadDay: async () => [], prune: async () => {} };
  const usage = createUsageReporter({ gateway: gw, store, now: c.now, report: (flow, err) => reports.push([flow, err.message]), pushUsage: async () => {}, log: { warn() {} } });
  gw.on(usage.onEvent);
  const env = { status, figures };
  const fetchFn = async (url, init) => {
    urls.push([url, init.headers.Authorization]);
    const kind = Object.entries(METRICS).find(([, t]) => url.includes(encodeURIComponent(t)) || decodeURIComponent(url).includes(t))[0];
    return new Response(JSON.stringify(series(env.figures[kind])), { status: env.status });
  };
  const monitor = createMonitor({ projectId: 'proj-1', getAccessToken: async () => 'tok', fetchFn, usage, alertOnce: usage.alertOnce, now: c.now });
  return { c, gw, usage, monitor, urls, reports, rows, env };
}

test('the query asks for one aggregated series per metric over the Pacific day so far', () => {
  const end = Date.parse('2026-11-28T18:00:00Z');
  const u = new URL(buildUrl('proj-1', METRICS.reads, pacificDayStart(end), end));
  assert.equal(u.pathname, '/v3/projects/proj-1/timeSeries');
  assert.equal(u.searchParams.get('filter'), 'metric.type="firestore.googleapis.com/document/read_count"');
  assert.equal(u.searchParams.get('interval.startTime'), '2026-11-28T08:00:00.000Z');
  assert.equal(u.searchParams.get('aggregation.perSeriesAligner'), 'ALIGN_SUM');
  assert.equal(u.searchParams.get('aggregation.crossSeriesReducer'), 'REDUCE_SUM');
  assert.equal(u.searchParams.get('aggregation.alignmentPeriod'), `${(end - pacificDayStart(end)) / 1000}s`);
  assert.equal(sumSeries({ timeSeries: [{ points: [{ value: { int64Value: '5' } }] }, { points: [{ value: { doubleValue: 2 } }] }] }), 7);
  assert.equal(sumSeries({}), 0);
});

test('a poll reads the three counters, shares them, and feeds the gateway budget', async () => {
  const s = setup({ figures: { reads: 41_000, writes: 678, deletes: 9 } });
  const out = await s.monitor.poll();
  assert.deepEqual(out, { reads: 41_000, writes: 678, deletes: 9 });
  assert.equal(s.urls.length, 3);
  assert.ok(s.urls.every(([, auth]) => auth === 'Bearer tok'));
  assert.deepEqual(s.rows.find((r) => r[1] === 'monitor'), ['2026-11-28', 'monitor', { reads: 41_000, writes: 678, deletes: 9 }]);
  assert.equal(s.gw.snapshot().reads.used, 41_000);
  assert.throws(() => s.gw.before('reads'), (e) => e.firestoreDegraded === 'budget');   // the app's own reads used the room the server needed
  assert.ok(s.reports.some(([f]) => f === 'firestore.usage.reads'), 'the 50% and 80% alerts fire from the monitor figure');
  assert.equal(s.monitor.status().status, 'ok');
});

test('polling is rate limited: at most one poll every ten minutes, three series each', async () => {
  const s = setup();
  s.monitor.maybeTick(); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  for (let i = 0; i < 100; i++) s.monitor.maybeTick();
  assert.equal(s.urls.length, 3);
  s.c.tick(9 * 60_000); s.monitor.maybeTick();
  assert.equal(s.urls.length, 3);
  s.c.tick(2 * 60_000); s.monitor.maybeTick(); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  assert.equal(s.urls.length, 6);
  // 6 polls an hour x 24 x 30 x 3 series = 12,960 series a month, against 1,000,000 free (pricing page, 2026-11-28)
  assert.ok(6 * 24 * 30 * 3 < 1_000_000 * 0.02);
});

test('without the Monitoring Viewer role: status forbidden, one alert a day that says what to grant, retried hourly', async () => {
  const s = setup({ status: 403 });
  assert.equal(await s.monitor.poll(), null);
  assert.equal(s.monitor.status().status, 'forbidden');
  await s.monitor.poll();
  const alerts = s.reports.filter(([f]) => f === 'firestore.monitor');
  assert.equal(alerts.length, 1);
  assert.match(alerts[0][1], /Monitoring Viewer/);
  assert.doesNotMatch(alerts[0][1], /\d/);
  assert.equal(s.gw.snapshot().observed, null, 'the server\'s own counters keep working alone');
  s.urls.length = 0; s.c.tick(11 * 60_000); s.monitor.maybeTick();
  assert.equal(s.urls.length, 0, 'forbidden is retried hourly, not every ten minutes');
  s.c.tick(60 * 60_000); s.monitor.maybeTick(); await new Promise((r) => setImmediate(r));
  assert.ok(s.urls.length >= 1);
});

test('a failing Monitoring API or token never throws and leaves the gateway alone', async () => {
  const c = clock(); const gw = createGateway({ now: c.now });
  const m = createMonitor({ projectId: 'p', getAccessToken: async () => { throw new Error('no token'); }, now: c.now, usage: { saveObserved: async () => {} } });
  assert.equal(await m.poll(), null);
  assert.equal(m.status().status, 'error');
  assert.equal(createMonitor({}).status().status, 'not configured');
  assert.equal(gw.snapshot().observed, null);
});

test('billing off on the project (Google 403 "requires billing"): no failure report, status billing_disabled, retried daily', async () => {
  const c = clock(); const urls = []; const reports = [];
  const gw = createGateway({ now: c.now });
  const store = { upsert: async () => {}, loadDay: async () => [], prune: async () => {} };
  const usage = createUsageReporter({ gateway: gw, store, now: c.now, report: (flow, err) => reports.push([flow, err.message]), pushUsage: async () => {}, log: { warn() {} } });
  const body = JSON.stringify({ error: { code: 403, message: 'This API method requires billing to be enabled. Please enable billing on project #1', status: 'PERMISSION_DENIED' } });
  const fetchFn = async (url) => { urls.push(url); return new Response(body, { status: 403 }); };
  const m = createMonitor({ projectId: 'proj-1', getAccessToken: async () => 'tok', fetchFn, usage, alertOnce: usage.alertOnce, now: c.now, log: { warn() {} } });
  assert.equal(await m.poll(), null);
  await new Promise((r) => setImmediate(r));
  assert.equal(m.status().status, 'billing_disabled');
  assert.equal(reports.length, 0);
  urls.length = 0; c.tick(2 * 60 * 60_000); m.maybeTick();
  assert.equal(urls.length, 0, 'not retried hourly');
  c.tick(23 * 60 * 60_000); m.maybeTick(); await new Promise((r) => setImmediate(r));
  assert.ok(urls.length >= 1);
});

test('a machine that just woke learns today\'s flags before sending a once-a-day notice', async () => {
  const c = clock(); const reports = [];
  const gw = createGateway({ now: c.now });
  const day = gw.snapshot().day;
  const store = { upsert: async () => {}, loadDay: async () => [{ scope: 'alerts', counter: 'alert_monitor_forbidden', value: 1, updated_at: new Date(c.now()).toISOString() }], prune: async () => {} };
  const usage = createUsageReporter({ gateway: gw, store, now: c.now, report: (flow, err) => reports.push([flow, err.message]), pushUsage: async () => {}, log: { warn() {} } });
  assert.equal(await usage.alertOnce('monitor_forbidden', 'firestore.monitor', 'x'), false);
  assert.equal(reports.length, 0, `already sent today (${day}) by another boot`);
});
