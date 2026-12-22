// Ground truth for Firestore use, for EVERY client: reads Google Cloud Monitoring's built-in Firestore metrics
// (firestore.googleapis.com/document/{read,write,delete}_count). These include the Android SDK's direct reads and writes, which
// this server cannot see, and reading them costs no Firestore quota. The result is shared through the usage reporter, so each
// machine's budget and the 50/80/100% alerts use it.
//
// Cost: the Monitoring API charges read calls per time series returned ($0.50 per million after the first million a month per
// billing account, cloud.google.com/stackdriver/pricing, fetched 2026-11-28). We ask for ONE aggregated series per metric per
// poll: 3 series per poll, one poll per 10 minutes while a machine is running = at most about 13,000 series a month. Free.
// Needs: the service account in FIREBASE_SERVICE_ACCOUNT_KEY to hold roles/monitoring.viewer (free). Without it the status is
// 'forbidden', one alert a day says what to grant, and the server's own counters keep working alone.
// timeSeries.list also needs billing on the project. The Firebase project has none on purpose (free tier only), and Google answers
// 403 "requires billing to be enabled" even with the role held. That is a known, accepted state, not a failure: status
// 'billing_disabled', one log line, no failure report, retried once a day (2026-12-21: it had sent ~90 reports a day).
import { pacificDayStart, pacificDay } from '../utils/firestoreGateway.js';

export const METRICS = Object.freeze({
  reads: 'firestore.googleapis.com/document/read_count',
  writes: 'firestore.googleapis.com/document/write_count',
  deletes: 'firestore.googleapis.com/document/delete_count',
});

const num = (v) => { const n = Number(v?.int64Value ?? v?.doubleValue ?? 0); return Number.isFinite(n) ? n : 0; };

/** Sum of the one aggregated point per series that a day-long alignment period returns. */
export function sumSeries(body) {
  let total = 0;
  for (const ts of body?.timeSeries || []) for (const p of ts.points || []) total += num(p.value);
  return total;
}

export function buildUrl(projectId, metricType, startMs, endMs) {
  const period = Math.max(60, Math.ceil((endMs - startMs) / 1000));
  const q = new URLSearchParams({
    filter: `metric.type="${metricType}"`,
    'interval.startTime': new Date(startMs).toISOString(),
    'interval.endTime': new Date(endMs).toISOString(),
    'aggregation.alignmentPeriod': `${period}s`,
    'aggregation.perSeriesAligner': 'ALIGN_SUM',
    'aggregation.crossSeriesReducer': 'REDUCE_SUM',
  });
  return `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(projectId)}/timeSeries?${q}`;
}

export function createMonitor({
  projectId, getAccessToken, fetchFn = fetch, usage, alertOnce = () => {}, now = Date.now,
  pollMs = 10 * 60_000, retryMs = 60 * 60_000, billingRetryMs = 24 * 60 * 60_000, timeoutMs = 10_000, log = console,
} = {}) {
  const st = { status: projectId && getAccessToken ? 'never' : 'not configured', lastAttemptAt: 0, lastOkAt: 0, lastError: null, last: null, polls: 0, seriesRequested: 0 };
  let inflight = null;

  async function poll() {
    if (!projectId || !getAccessToken) return null;
    st.lastAttemptAt = now(); st.polls += 1;
    try {
      const token = await getAccessToken();
      const end = now(); const start = pacificDayStart(end);
      const out = {};
      for (const [kind, type] of Object.entries(METRICS)) {
        st.seriesRequested += 1;
        const res = await fetchFn(buildUrl(projectId, type, start, end), { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) });
        if (res.status === 403 || res.status === 401) {
          const body = await res.text().catch(() => '');
          if (res.status === 403 && /requires billing|billing to be enabled|BILLING_DISABLED/i.test(body)) {
            if (st.status !== 'billing_disabled') log.warn?.('[firestore-monitor] Cloud Monitoring needs billing on the project; monitor idle, retried daily');
            st.status = 'billing_disabled'; st.lastError = 'HTTP 403 billing disabled';
            return null;
          }
          st.status = 'forbidden'; st.lastError = `HTTP ${res.status}`;
          alertOnce('monitor_forbidden', 'firestore.monitor', 'Firestore usage monitor cannot read Cloud Monitoring: grant the Firebase service account the Monitoring Viewer role (free) to count the app\'s own reads and writes',
            { http: String(res.status) });
          return null;
        }
        if (!res.ok) throw new Error(`Monitoring API HTTP ${res.status}`);
        out[kind] = sumSeries(await res.json());
      }
      st.status = 'ok'; st.lastOkAt = now(); st.lastError = null; st.last = { ...out, day: pacificDay(end) };
      await usage?.saveObserved(pacificDay(end), out);
      return out;
    } catch (e) {
      st.status = 'error'; st.lastError = String(e?.message || e).slice(0, 120);
      return null;
    }
  }

  return {
    poll,
    /** Cheap enough for a hot path (a timestamp compare): starts a poll when one is due. */
    maybeTick() {
      if (inflight || st.status === 'not configured') return;
      const wait = st.status === 'billing_disabled' ? billingRetryMs : st.status === 'forbidden' ? retryMs : pollMs;
      if (now() - st.lastAttemptAt < wait) return;
      inflight = poll().finally(() => { inflight = null; });
    },
    status: () => ({ ...st, lastOkAt: st.lastOkAt ? new Date(st.lastOkAt).toISOString() : null, lastAttemptAt: st.lastAttemptAt ? new Date(st.lastAttemptAt).toISOString() : null }),
  };
}
