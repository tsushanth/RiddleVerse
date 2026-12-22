// Every express-rate-limit limiter is keyed on the player's address (rateLimitKey), not req.ip. Behind Cloudflare + Fly, req.ip
// is a Cloudflare edge address shared by everyone at that location, so one busy location could fill a bucket for all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { rateLimitKey } from '../services/clientAddress.js';

const CF_EDGE = '172.69.0.5'; // inside 172.64.0.0/13

async function withApp(fn, { max = 1 } = {}) {
    const app = express();
    app.set('trust proxy', 1);
    app.use(rateLimit({ windowMs: 60_000, max, keyGenerator: rateLimitKey, standardHeaders: false, legacyHeaders: false }));
    app.get('/', (req, res) => res.json({ key: rateLimitKey(req) }));
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    const url = `http://127.0.0.1:${server.address().port}/`;
    const get = (headers = {}) => fetch(url, { headers });
    try { await fn(get); } finally { await new Promise((r) => server.close(r)); }
}

test('rateLimitKey: two players behind one Cloudflare edge get separate buckets', async () => {
    await withApp(async (get) => {
        const via = (player) => get({ 'fly-client-ip': CF_EDGE, 'cf-connecting-ip': player });
        assert.equal((await via('198.51.100.1')).status, 200);
        assert.equal((await via('198.51.100.2')).status, 200); // a different player, same edge: own bucket
        assert.equal((await via('198.51.100.1')).status, 429); // the first player's bucket is full
    });
});

test('rateLimitKey: no CF-Connecting-IP falls back to req.ip', async () => {
    assert.equal(rateLimitKey({ ip: '203.0.113.20', headers: {} }), '203.0.113.20');
    await withApp(async (get) => {
        const r = await get({ 'x-forwarded-for': '203.0.113.21' }); // trust proxy 1: req.ip is the last hop
        assert.equal((await r.json()).key, '203.0.113.21');
    }, { max: 10 });
    // Through Fly without Cloudflare's header: the Fly-Client-IP address, which Fly's proxy sets.
    assert.equal(rateLimitKey({ ip: '10.0.0.1', headers: { 'fly-client-ip': CF_EDGE } }), CF_EDGE);
});

test('rateLimitKey: a malformed CF-Connecting-IP is ignored', async () => {
    for (const bad of ['not-an-ip', '1.2.3.4, 5.6.7.8', '999.1.1.1', '', '<script>']) {
        assert.equal(rateLimitKey({ ip: CF_EDGE, headers: { 'fly-client-ip': CF_EDGE, 'cf-connecting-ip': bad } }), CF_EDGE, bad);
    }
    await withApp(async (get) => {
        assert.equal((await get({ 'fly-client-ip': CF_EDGE, 'cf-connecting-ip': 'garbage-1' })).status, 200);
        assert.equal((await get({ 'fly-client-ip': CF_EDGE, 'cf-connecting-ip': 'garbage-2' })).status, 429); // no fresh bucket
    });
});

test('rateLimitKey: a forged CF-Connecting-IP on a direct (non-Cloudflare) call does not get a fresh bucket', async () => {
    await withApp(async (get) => {
        assert.equal((await get({ 'fly-client-ip': '203.0.113.9', 'cf-connecting-ip': '1.1.1.1' })).status, 200);
        assert.equal((await get({ 'fly-client-ip': '203.0.113.9', 'cf-connecting-ip': '2.2.2.2' })).status, 429);
    });
});

test('rateLimitKey: IPv6 players are keyed by /64', () => {
    const k = (ip) => rateLimitKey({ headers: { 'fly-client-ip': CF_EDGE, 'cf-connecting-ip': ip } });
    assert.equal(k('2001:db8:1:2::1'), k('2001:db8:1:2:ffff::9'));
    assert.notEqual(k('2001:db8:1:2::1'), k('2001:db8:1:3::1'));
});

test('every file that builds an express-rate-limit limiter keys it on the player address', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const offenders = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === 'test' || name === 'public' || name.startsWith('.')) continue;
            const p = path.join(dir, name);
            if (statSync(p).isDirectory()) { walk(p); continue; }
            if (!name.endsWith('.js')) continue;
            const src = readFileSync(p, 'utf8');
            if (!src.includes("from 'express-rate-limit'")) continue;
            const calls = (src.match(/\brateLimit\(/g) || []).length;
            const keyed = (src.match(/keyGenerator/g) || []).length;
            if (keyed < 1 || !/rateLimitKey|limiterAddress/.test(src) || (keyed < calls && !src.includes('rateLimit(opts)'))) offenders.push(path.relative(root, p));
        }
    };
    walk(root);
    assert.deepEqual(offenders, []);
});
