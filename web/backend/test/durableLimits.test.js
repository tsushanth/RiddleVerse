import test from 'node:test';
import assert from 'node:assert/strict';
import { createDurableLimits, rateKey, windowStart } from '../services/durableLimits.js';
import { createGenerateRiddleGuard } from '../middleware/generateRiddleGuard.js';
import { createGameCreationGuard } from '../middleware/gameCreationGuard.js';
import { trustedClientIp, limiterAddress } from '../services/clientAddress.js';

/** Fake of rv_rate_take with the same rule as the SQL: add the cost only while the total stays at or under the limit. */
function fakeStore() {
    const rows = new Map();
    const calls = [];
    const rpc = async (name, args) => {
        calls.push([name, args]);
        if (rpc.down) return { data: null, error: new Error('db down') };
        if (name !== 'rv_rate_take') return { data: 0, error: null };
        const id = `${args.p_scope}|${args.p_key}|${args.p_window_start}`;
        const used = rows.get(id) || 0;
        if (args.p_cost > args.p_limit || used + args.p_cost > args.p_limit) return { data: [{ allowed: false, used }], error: null };
        rows.set(id, used + args.p_cost);
        return { data: [{ allowed: true, used: used + args.p_cost }], error: null };
    };
    return { rpc, rows, calls };
}
const quiet = () => {};
const mkRes = () => ({ statusCode: 200, body: undefined, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
async function run(guard, req) { const res = mkRes(); let nexted = false; await guard(req, res, () => { nexted = true; }); return { res, nexted }; }
const genBody = (over = {}) => ({ topic: 'Space', format: 'Q&A', numPuzzles: 3, userId: 'kid@example.com', ...over });
const genReq = (over = {}) => ({ body: genBody(), headers: {}, ip: '1.2.3.4', ...over });

test('durable layer: limit holds across a restart (a new guard instance sharing the store)', async () => {
    const store = fakeStore();
    const env = { RATE_STORE_MODE: 'enforce', GENERATE_RIDDLE_DAILY_CAP: '2', GENERATE_RIDDLE_IP_PER_HOUR: '100', GENERATE_RIDDLE_USER_PER_HOUR: '100' };
    const mk = () => createGenerateRiddleGuard({ env, durable: createDurableLimits({ env, rpc: store.rpc, log: quiet }) });
    let g = mk();
    assert.equal((await run(g, genReq({ body: genBody({ userId: 'a' }), ip: '1.1.1.1' }))).nexted, true);
    assert.equal((await run(g, genReq({ body: genBody({ userId: 'b' }), ip: '2.2.2.2' }))).nexted, true);
    g = mk(); // deploy: in-memory counters are empty again
    const { res, nexted } = await run(g, genReq({ body: genBody({ userId: 'c' }), ip: '3.3.3.3' }));
    assert.equal(nexted, false);
    assert.equal(res.statusCode, 429);
    assert.match(res.body.error, /very busy today/);
    assert.ok(Number(res.headers['Retry-After']) >= 1);
});

test('without the durable layer the same restart hands out a fresh allowance (the old behaviour)', async () => {
    const env = { RATE_STORE_MODE: 'off', GENERATE_RIDDLE_DAILY_CAP: '2' };
    const mk = () => createGenerateRiddleGuard({ env });
    let g = mk();
    await run(g, genReq({ body: genBody({ userId: 'a' }), ip: '1.1.1.1' }));
    await run(g, genReq({ body: genBody({ userId: 'b' }), ip: '2.2.2.2' }));
    g = mk();
    assert.equal((await run(g, genReq({ body: genBody({ userId: 'c' }), ip: '3.3.3.3' }))).nexted, true);
});

test('per-user and per-address hourly limits are durable', async () => {
    const store = fakeStore();
    const env = { RATE_STORE_MODE: 'enforce', GENERATE_RIDDLE_USER_PER_HOUR: '1', GENERATE_RIDDLE_IP_PER_HOUR: '2' };
    const mk = () => createGenerateRiddleGuard({ env, durable: createDurableLimits({ env, rpc: store.rpc, log: quiet }) });
    let g = mk();
    assert.equal((await run(g, genReq({ body: genBody({ userId: 'u1' }) }))).nexted, true);
    g = mk();
    const user = await run(g, genReq({ body: genBody({ userId: 'u1' }) }));
    assert.equal(user.res.statusCode, 429);
    assert.match(user.res.body.error, /several puzzles/);
    assert.equal((await run(g, genReq({ body: genBody({ userId: 'u2' }) }))).nexted, true);
    g = mk();
    const ip = await run(g, genReq({ body: genBody({ userId: 'u3' }) }));
    assert.equal(ip.res.statusCode, 429);
    assert.match(ip.res.body.error, /your network/);
});

test('report mode (the default): would-refuse is logged, the request goes ahead', async () => {
    const store = fakeStore();
    const logs = [];
    const env = { GENERATE_RIDDLE_DAILY_CAP: '1' };
    const mk = () => createGenerateRiddleGuard({ env, durable: createDurableLimits({ env, rpc: store.rpc, log: (m) => logs.push(m) }) });
    await run(mk(), genReq({ body: genBody({ userId: 'a' }), ip: '1.1.1.1' }));
    const second = await run(mk(), genReq({ body: genBody({ userId: 'b' }), ip: '2.2.2.2' }));
    assert.equal(second.nexted, true);
    assert.ok(logs.some((l) => l.includes('would refuse') && l.includes('gen:all')));
});

test('store down: enforce fails closed with 503, report fails open', async () => {
    const store = fakeStore(); store.rpc.down = true;
    const enforceEnv = { RATE_STORE_MODE: 'enforce' };
    const closed = await run(createGenerateRiddleGuard({ env: enforceEnv, durable: createDurableLimits({ env: enforceEnv, rpc: store.rpc, log: quiet }) }), genReq());
    assert.equal(closed.nexted, false);
    assert.equal(closed.res.statusCode, 503);
    const reportEnv = {};
    const open = await run(createGenerateRiddleGuard({ env: reportEnv, durable: createDurableLimits({ env: reportEnv, rpc: store.rpc, log: quiet }) }), genReq());
    assert.equal(open.nexted, true);
});

test('kill switch refuses paid actions without touching the store, in any mode', async () => {
    const store = fakeStore();
    for (const mode of ['off', 'report', 'enforce']) {
        const env = { RATE_STORE_MODE: mode, LLM_SPEND_DISABLED: '1' };
        const { res, nexted } = await run(createGenerateRiddleGuard({ env, durable: createDurableLimits({ env, rpc: store.rpc, log: quiet }) }), genReq());
        assert.equal(nexted, false);
        assert.equal(res.statusCode, 503);
    }
    assert.equal(store.calls.length, 0);
});

test('requests with missing fields use no durable quota', async () => {
    const store = fakeStore();
    const env = { RATE_STORE_MODE: 'enforce' };
    const { nexted } = await run(createGenerateRiddleGuard({ env, durable: createDurableLimits({ env, rpc: store.rpc, log: quiet }) }), genReq({ body: { topic: 'x' } }));
    assert.equal(nexted, true);
    assert.equal(store.calls.length, 0);
});

test('keys sent to the store are hashed, not the raw address or uid', async () => {
    const store = fakeStore();
    const env = { RATE_STORE_MODE: 'enforce' };
    await run(createGenerateRiddleGuard({ env, durable: createDurableLimits({ env, rpc: store.rpc, log: quiet }) }), genReq({ ip: '9.8.7.6' }));
    const keys = store.calls.filter(([n]) => n === 'rv_rate_take').map(([, a]) => a.p_key);
    assert.ok(keys.every((k) => k === 'all' || /^h:[0-9a-f]{32}$/.test(k)));
    assert.ok(!keys.some((k) => k.includes('9.8.7.6') || k.includes('kid@example.com')));
    assert.equal(rateKey('x', {}), rateKey('x', {}));
    assert.notEqual(rateKey('x', {}), rateKey('x', { RATE_KEY_SECRET: 'other' }));
});

test('game creation: durable USD budget and hourly limits, kill switch, free actions not metered', async () => {
    const store = fakeStore();
    const env = { RATE_STORE_MODE: 'enforce', GAME_CREATION_DAILY_BUDGET_USD: '1.25', GAME_CREATION_KEY_PER_HOUR: '50', GAME_CREATION_IP_PER_HOUR: '50' };
    const mk = () => createGameCreationGuard({ env, log: quiet, durable: createDurableLimits({ env, rpc: store.rpc, log: quiet }) });
    const post = (path, userId) => ({ method: 'POST', path, headers: {}, body: { userId }, ip: '5.5.5.5' });
    assert.equal((await run(mk(), post('/generate', 'a'))).nexted, true);   // 0.8
    const second = await run(mk(), post('/generate', 'b'));                  // restart, 1.6 > 1.25
    assert.equal(second.res.statusCode, 429);
    assert.equal(second.res.body.code, 'creation_busy');
    assert.equal((await run(mk(), post('/x1/tweak', 'c'))).nexted, true);    // 0.4 fits (0.8 + 0.4 = 1.2 of 1.25)
    const callsBefore = store.calls.length;
    assert.equal((await run(mk(), post('/save', 'a'))).nexted, true);        // free: no store call
    assert.equal(store.calls.length, callsBefore);
    const killEnv = { ...env, LLM_SPEND_DISABLED: '1' };
    const killed = await run(createGameCreationGuard({ env: killEnv, log: quiet, durable: createDurableLimits({ env: killEnv, rpc: store.rpc, log: quiet }) }), post('/generate', 'z'));
    assert.equal(killed.res.statusCode, 503);
});

test('game creation: store down fails closed for paid actions in enforce mode', async () => {
    const store = fakeStore(); store.rpc.down = true;
    const env = { RATE_STORE_MODE: 'enforce' };
    const g = createGameCreationGuard({ env, log: quiet, durable: createDurableLimits({ env, rpc: store.rpc, log: quiet }) });
    const { res, nexted } = await run(g, { method: 'POST', path: '/generate', headers: {}, body: { userId: 'a' }, ip: '5.5.5.5' });
    assert.equal(nexted, false);
    assert.equal(res.statusCode, 503);
    // reads are not paid actions
    assert.equal((await run(g, { method: 'GET', path: '/mine', headers: {}, body: {}, ip: '5.5.5.5' })).nexted, true);
});

test('windowStart aligns to the window', () => {
    assert.equal(windowStart(Date.parse('2026-11-30T10:42:11Z'), 3600e3).toISOString(), '2026-11-30T10:00:00.000Z');
    assert.equal(windowStart(Date.parse('2026-11-30T10:42:11Z'), 86400e3).toISOString(), '2026-11-30T00:00:00.000Z');
});

// ---- client address ----
const cfEdge = '172.69.10.20';
test('address: Fly-Client-IP is used and X-Forwarded-For never is', () => {
    const req = { headers: { 'fly-client-ip': '203.0.113.9', 'x-forwarded-for': '6.6.6.6, 7.7.7.7' }, ip: '172.16.0.1' };
    assert.equal(trustedClientIp(req, {}), '203.0.113.9');
    assert.equal(trustedClientIp({ headers: { 'x-forwarded-for': '6.6.6.6' }, ip: '172.16.0.1' }, {}), '172.16.0.1');
});

test('address: behind Cloudflare the player address from CF-Connecting-IP is used', () => {
    assert.equal(trustedClientIp({ headers: { 'fly-client-ip': cfEdge, 'cf-connecting-ip': '198.51.100.7' }, ip: cfEdge }, {}), '198.51.100.7');
    assert.equal(trustedClientIp({ headers: { 'fly-client-ip': '2606:4700::1234', 'cf-connecting-ip': '198.51.100.7' } }, {}), '198.51.100.7');
});

test('address: CF-Connecting-IP from a direct (non-Cloudflare) connection is ignored', () => {
    const req = { headers: { 'fly-client-ip': '203.0.113.9', 'cf-connecting-ip': '198.51.100.7' }, ip: '203.0.113.9' };
    assert.equal(trustedClientIp(req, {}), '203.0.113.9');
});

test('address: garbage CF-Connecting-IP falls back to the Cloudflare edge address; legacy switch restores req.ip', () => {
    assert.equal(trustedClientIp({ headers: { 'fly-client-ip': cfEdge, 'cf-connecting-ip': 'not-an-ip' } }, {}), cfEdge);
    assert.equal(trustedClientIp({ headers: { 'fly-client-ip': '203.0.113.9' }, ip: '172.16.0.1' }, { CLIENT_IP_SOURCE: 'legacy' }), '172.16.0.1');
});

test('address: IPv6 is limited by /64 and IPv4-mapped addresses are unwrapped', () => {
    const a = limiterAddress({ headers: { 'fly-client-ip': '2001:db8:1:2:aaaa:bbbb:cccc:dddd' } }, {});
    const b = limiterAddress({ headers: { 'fly-client-ip': '2001:db8:1:2::1' } }, {});
    const c = limiterAddress({ headers: { 'fly-client-ip': '2001:db8:1:3::1' } }, {});
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.equal(limiterAddress({ headers: { 'fly-client-ip': '::ffff:203.0.113.9' } }, {}), '203.0.113.9');
});

test('limiters: two players behind one Cloudflare edge get separate per-address limits', async () => {
    const env = { GENERATE_RIDDLE_IP_PER_HOUR: '1' };
    const g = createGenerateRiddleGuard({ env });
    const via = (player, uid) => genReq({ body: genBody({ userId: uid }), ip: cfEdge, headers: { 'fly-client-ip': cfEdge, 'cf-connecting-ip': player } });
    assert.equal((await run(g, via('198.51.100.1', 'u1'))).nexted, true);
    assert.equal((await run(g, via('198.51.100.2', 'u2'))).nexted, true);
    assert.equal((await run(g, via('198.51.100.1', 'u3'))).res.statusCode, 429);
});

test('limiters: a spoofed CF-Connecting-IP on a direct call does not give a fresh bucket', async () => {
    const env = { GENERATE_RIDDLE_IP_PER_HOUR: '1' };
    const g = createGenerateRiddleGuard({ env });
    const direct = (spoof, uid) => genReq({ body: genBody({ userId: uid }), ip: '203.0.113.9', headers: { 'fly-client-ip': '203.0.113.9', 'cf-connecting-ip': spoof } });
    assert.equal((await run(g, direct('1.1.1.1', 'u1'))).nexted, true);
    assert.equal((await run(g, direct('2.2.2.2', 'u2'))).res.statusCode, 429);
});

test('telemetry ingest: the per-address limiter is keyed on the player, not the Cloudflare edge', async () => {
    const { default: express } = await import('express');
    const { createPuzzleMonitoringRouters } = await import('../routes/puzzleMonitoring.routes.js');
    const keys = [];
    const { ingest } = createPuzzleMonitoringRouters({ limiter: { take: (k) => { keys.push(k); return false; } } });
    const app = express();
    app.set('trust proxy', 1);
    app.use('/api/puzzle-events', ingest);
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
        const url = `http://127.0.0.1:${server.address().port}/api/puzzle-events`;
        const send = (headers) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
        await send({ 'fly-client-ip': '172.69.0.5', 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '6.6.6.6' });
        await send({ 'fly-client-ip': '203.0.113.9', 'cf-connecting-ip': '198.51.100.8' });
        assert.deepEqual(keys, ['ip:198.51.100.7', 'ip:203.0.113.9']);
    } finally { await new Promise((r) => server.close(r)); }
});
