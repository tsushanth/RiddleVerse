// Provider behaviour: pacing under the provider's rate limit, timeouts, retries that cannot double-send, 4xx handling,
// and the bounce rule as a rate with a minimum sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createResendMailer } from '../services/updateNudge/resend.js';
import { stopReason, summarize } from '../services/updateNudge/campaign.js';
import { nudgeConfig } from '../services/updateNudge/config.js';
import { NOW, ENV, cfg, world, fakeMailer, run } from './helpers/nudgeKit.js';

const MAIL = { to: 'person@mail.test', from: 'f', subject: 's', text: 't', html: 'h', headers: {}, idempotencyKey: 'update_nudge_1-' + 'a'.repeat(32) };
const reply = (status, headers = {}, body = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => body });

// ---------- pacing ----------

test('the default pace stays under 2 requests a second, and the environment cannot go faster without a documented limit', () => {
    const min = (extra) => nudgeConfig({ ...ENV, UPDATE_NUDGE_SEND_DELAY_MS: '0', ...extra }).sendDelayMs;
    assert.ok(min({}) >= 500, `default delay ${min({})} ms`);
    assert.equal(nudgeConfig({ ...ENV, UPDATE_NUDGE_SEND_DELAY_MS: undefined }).sendDelayMs, 600);
    assert.equal(min({ UPDATE_NUDGE_PROVIDER_RPS: '10' }), 600, 'a higher rate with no note is ignored');
    assert.equal(min({ UPDATE_NUDGE_PROVIDER_RPS: '10', UPDATE_NUDGE_PROVIDER_LIMIT_NOTE: 'Resend plan limit 10 requests per second, checked 2026-11-29' }), 200);
    assert.equal(min({ UPDATE_NUDGE_PROVIDER_RPS: '1' }), 1100);
    assert.equal(min({ UPDATE_NUDGE_PROVIDER_RPS: '0' }), 600);
    assert.equal(nudgeConfig({ ...ENV, UPDATE_NUDGE_SEND_DELAY_MS: '5000' }).sendDelayMs, 5000, 'slower is always allowed');
    assert.equal(nudgeConfig({ ...ENV, UPDATE_NUDGE_SEND_DELAY_MS: '50' }).sendDelayMs, 600, 'faster than the floor is not');
});

test('the run waits the configured delay after every mail', async () => {
    const w = world(100);
    const sleeps = [];
    const r = await run(w, { size: 12, sleep: async (ms) => { sleeps.push(ms); }, config: cfg({ UPDATE_NUDGE_SEND_DELAY_MS: undefined }) });
    assert.equal(r.sent, 12);
    assert.equal(sleeps.filter((ms) => ms >= 600).length, 12);
});

// ---------- transport ----------

test('the mail carries an idempotency key, and a request timeout is set', async () => {
    const calls = [];
    const mailer = createResendMailer({ apiKey: 'k', fetchImpl: async (url, init) => { calls.push(init); return reply(200, {}, { id: 'r_1' }); } });
    assert.deepEqual(await mailer.send(MAIL), { id: 'r_1' });
    assert.equal(calls[0].headers['Idempotency-Key'], MAIL.idempotencyKey);
    assert.ok(calls[0].signal, 'a timeout signal is passed to fetch');
    assert.ok(!('idempotencyKey' in JSON.parse(calls[0].body)));
});

test('a request that hangs is cut off and counted as a soft failure', async () => {
    const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'TimeoutError' }))));
    const mailer = createResendMailer({ apiKey: 'k', fetchImpl: hang, timeoutMs: 20, maxAttempts: 1, sleep: async () => {} });
    await assert.rejects(mailer.send(MAIL), (err) => { assert.equal(err.hard, false); assert.equal(err.code, 'timeout'); return true; });
});

test('429, 5xx and network errors are retried a bounded number of times with the same idempotency key', async () => {
    for (const failure of [() => reply(429, { 'retry-after': '2' }), () => reply(503), () => { throw new Error('socket hang up'); }]) {
        const keysSeen = [];
        const sleeps = [];
        let n = 0;
        const mailer = createResendMailer({ apiKey: 'k', sleep: async (ms) => { sleeps.push(ms); }, fetchImpl: async (url, init) => { n++; keysSeen.push(init.headers['Idempotency-Key']); return failure(); } });
        await assert.rejects(mailer.send(MAIL), (err) => err.hard === false);
        assert.equal(n, 3, 'three attempts, no more');
        assert.deepEqual([...new Set(keysSeen)], [MAIL.idempotencyKey]);
        assert.equal(sleeps.length, 2);
    }
});

test('a retry-after is honoured but capped, and a retry that works returns the id', async () => {
    const sleeps = [];
    let n = 0;
    const mailer = createResendMailer({ apiKey: 'k', sleep: async (ms) => { sleeps.push(ms); }, fetchImpl: async () => (++n === 1 ? reply(429, { 'retry-after': '3' }) : n === 2 ? reply(429, { 'retry-after': '999' }) : reply(200, {}, { id: 'r_7' })) });
    assert.deepEqual(await mailer.send(MAIL), { id: 'r_7' });
    assert.deepEqual(sleeps, [3000, 10000]);
});

test('nothing is retried without an idempotency key, and a 4xx is never retried', async () => {
    let n = 0;
    const noKey = createResendMailer({ apiKey: 'k', sleep: async () => {}, fetchImpl: async () => { n++; return reply(503); } });
    await assert.rejects(noKey.send({ ...MAIL, idempotencyKey: undefined }));
    assert.equal(n, 1);
    n = 0;
    const four = createResendMailer({ apiKey: 'k', sleep: async () => {}, fetchImpl: async () => { n++; return reply(422); } });
    await assert.rejects(four.send(MAIL), (err) => { assert.equal(err.hard, true); assert.equal(err.status, 422); return true; });
    assert.equal(n, 1);
});

// ---------- provider refusals ----------

test('a provider 422 is not a bounce: the person is marked failed, the run halts, and no one else is tried', async () => {
    const w = world(300);
    const mailer = fakeMailer({ failWith: () => Object.assign(new Error('x'), { hard: true, status: 422, code: 'http_422' }) });
    let attempts = 0;
    const counting = { send: async (m) => { attempts++; return mailer.send(m); } };
    const r = await run(w, { mailer: counting });
    assert.equal(r.stopped, 'provider_rejected');
    assert.equal(attempts, 1);
    const rows = w.db.store.update_nudge_ledger.filter((x) => x.arm === 'send');
    assert.deepEqual(rows.map((x) => [x.state, x.error_code, x.bounced_at ?? null]), [['failed', 'http_422', null]]);
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'halted');
});

test('a provider 401 or 403 halts the run without writing anything against the person', async () => {
    for (const status of [401, 403]) {
        const w = world(300);
        let attempts = 0;
        const mailer = { send: async () => { attempts++; throw Object.assign(new Error('x'), { hard: true, status, code: `http_${status}` }); } };
        const r = await run(w, { mailer });
        assert.equal(r.stopped, 'provider_auth', String(status));
        assert.equal(attempts, 1);
        assert.equal(w.db.store.update_nudge_ledger.filter((x) => x.arm === 'send').length, 0, 'the person is left unsent and untouched');
        assert.equal(w.db.store.update_nudge_campaigns[0].halted_reason, 'provider_auth');
    }
});

test('the person is passed an idempotency key made of the campaign and their hash', async () => {
    const w = world(50);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 5 });
    const rows = w.db.store.update_nudge_ledger.filter((x) => x.arm === 'send');
    assert.deepEqual(mailer.sent.map((m) => m.idempotencyKey).sort(), rows.map((x) => `update_nudge_1-${x.email_hash}`).sort());
});

// ---------- bounce rule ----------

test('the bounce rule is a rate with a minimum sample, not a count', () => {
    const stats = (bounced, attempted) => ({ complained: 0, bounced, attempted, bounceRate: attempted ? bounced / attempted : 0 });
    assert.equal(stopReason(stats(5, 5000), 0.02), null, '5 bounces in 5000 is 0.1 percent');
    assert.equal(stopReason(stats(9, 40), 0.02), null, 'under the minimum sample of 50 nothing is judged mid-run');
    assert.equal(stopReason(stats(1, 49), 0.02), null);
    assert.equal(stopReason(stats(1, 50), 0.02), null, '2 percent is not more than 2 percent');
    assert.equal(stopReason(stats(2, 50), 0.02), 'bounce_rate');
    assert.equal(stopReason(stats(2, 100), 0.02), null);
    assert.equal(stopReason(stats(3, 100), 0.02), 'bounce_rate');
    assert.equal(stopReason(stats(2, 40), 0.02, true), 'bounce_rate', 'a finished wave is judged with no minimum');
    assert.equal(stopReason(stats(0, 0), 0.02, true), null);
    assert.equal(stopReason({ ...stats(0, 100), complained: 1 }, 0.02), 'complaint');
    assert.equal(stopReason(stats(2, 100), 0.01), 'bounce_rate', 'a stricter limit applies');
});

test('the environment can only make the bounce limit stricter', () => {
    const rate = (v) => nudgeConfig({ ...ENV, UPDATE_NUDGE_MAX_BOUNCE_RATE: v }).maxBounceRate;
    assert.equal(rate('0.5'), 0.02);
    assert.equal(rate('0.01'), 0.01);
    assert.equal(rate('-1'), 0.02);
    assert.equal(rate('abc'), 0.02);
    assert.equal(nudgeConfig(ENV).maxBounceRate, 0.02);
});

test('the hold-out share can only be raised from 10 percent, up to 50', () => {
    const pct = (v) => nudgeConfig({ ...ENV, UPDATE_NUDGE_HOLDOUT_PERCENT: v }).holdoutPercent;
    assert.deepEqual([pct('0'), pct('5'), pct('10'), pct('30'), pct('80'), pct(undefined)], [10, 10, 10, 30, 50, 10]);
});

test('summaries count mails that were never confirmed', () => {
    const rows = [{ arm: 'send', state: 'sent' }, { arm: 'send', state: 'sending' }, { arm: 'send', state: 'bounced', bounced_at: NOW.toISOString() }, { arm: 'send', state: 'failed' }];
    const s = summarize(rows);
    assert.deepEqual([s.sent, s.unconfirmed, s.attempted, s.failed, s.bounced], [2, 1, 3, 1, 1]);
    assert.ok(Math.abs(s.bounceRate - 1 / 3) < 1e-9);
});

test('the pace is kept after a mail the provider refused softly too', async () => {
    const w = world(100);
    const sleeps = [];
    let calls = 0;
    const mailer = { async send() { calls++; if (calls % 3 === 0) throw Object.assign(new Error('x'), { hard: false, code: 'timeout' }); return { id: `m${calls}` }; } };
    const r = await run(w, { mailer, size: 9, sleep: async (ms) => { sleeps.push(ms); }, config: cfg({ UPDATE_NUDGE_SEND_DELAY_MS: undefined }) });
    assert.deepEqual([r.sent, r.failed], [6, 3]);
    assert.equal(sleeps.filter((ms) => ms >= 600).length, 9, 'one pause after every mail that was tried');
});
