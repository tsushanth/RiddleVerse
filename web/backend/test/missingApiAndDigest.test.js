// Missing routes, the JSON 404 for unknown API paths, the new-game digest log row, and script escaping. Supabase and FCM
// are faked: no message is ever sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';

process.env.DOCKER_BUILD = 'true';
process.env.SUPABASE_URL = 'http://supabase.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
delete process.env.FAILURE_REPORTER_KEY;
console.log = () => {};
console.error = () => {};
console.warn = () => {};

const tables = {
    custom_leaderboard: [{ parentsetid: 'riddle-1', userid: 'patricia@example.test', score: 7, timetaken: 4000 }],
    puzzle_sets: [{ id: 'riddle-1', name: 'Set', creator: 'patricia@example.test' }],
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.startsWith('http://supabase.test')) {
        const rows = tables[new URL(u).pathname.split('/').pop()] || [];
        return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('http://127.0.0.1')) return realFetch(url, init);
    throw new Error('unexpected outbound request in test');
};

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => realSetInterval(...a).unref();
const { default: express } = await import('express');
const { default: scoring } = await import('../routes/scoring.routes.js');
const { default: leaderboard } = await import('../routes/leaderboard.routes.js');
const { default: endpoints } = await import('../routes/puzzleEndpoints.routes.js');
const { createMissingApiRouter } = await import('../middleware/missingApi.js');
const { remixDigestService, digestLogId, fetchActiveTokens, TOKEN_MAX } = await import('../services/remixDigestService.js');
const { jsLiteral } = await import('../utils/jsLiteral.js');
globalThis.setInterval = realSetInterval;

const app = express();
app.use('/', endpoints);
app.use('/api', endpoints);
app.use('/', scoring);
app.use('/api/leaderboard', leaderboard);
app.use(createMissingApiRouter());
app.get('*', (req, res) => res.type('html').send('<html>web app</html>'));
const server = http.createServer(app);
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); globalThis.fetch = realFetch; });
const get = async (p, headers = {}, method = 'GET') => {
    const r = await realFetch(base + p, { method, headers });
    return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() };
};

test('the daily completion screen\'s leaderboard path serves the shape the app parses', async () => {
    const r = await get('/api/puzzle-leaderboard/riddle-1');
    assert.equal(r.status, 200);
    const body = JSON.parse(r.text);
    assert.equal(body.totalPlayers, 1);
    assert.equal(body.statistics.totalCompletions, 1);
    const [p] = body.topPlayers;
    assert.deepEqual([p.rank, p.score, p.timeTaken, p.badgeIcon, typeof p.userId, p.playerName], [1, 7, 4000, '🥇', 'string', 'patr***']);
});

test('the web game leaderboard path exists', async () => {
    const r = await get('/api/leaderboard/game/riddle-1');
    assert.equal(r.status, 200);
    assert.equal(JSON.parse(r.text).leaderboard[0].displayName, 'patr***');
});

test('retired and unknown API paths answer JSON errors, never 200 HTML', async () => {
    const retired = await get('/generate-user-puzzles-with-notifications?email=x');
    assert.equal(retired.status, 410);
    for (const [p, m] of [['/api/nope', 'GET'], ['/api/force-generate-with-path-management', 'POST'], ['/get-daily-puzzle', 'GET']]) {
        const r = await get(p, {}, m);
        assert.equal(r.status, 404, p);
        assert.match(r.type, /json/);
    }
    const page = await get('/play-something-else');
    assert.equal(page.status, 200);
    assert.match(page.type, /html/);
});

test('/leaderboard: JSON for the apps, the web page for a browser', async () => {
    for (const headers of [{}, { accept: '*/*' }, { accept: 'application/json' }]) {
        assert.match((await get('/leaderboard', headers)).type, /json/);
    }
    const browser = await get('/leaderboard', { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' });
    assert.match(browser.type, /html/);
});

test('server.js mounts the missing-path router just before the web page catch-all', () => {
    const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
    const missing = src.indexOf('app.use(createMissingApiRouter());');
    const catchAll = src.indexOf('app.get("*"');
    assert.ok(missing > 0 && catchAll > missing);
    assert.doesNotMatch(src.slice(missing, catchAll), /app\.(get|post|use)\(['"]\/api/);
});

function fakeDb({ claimError = null, tokens = ['t1', 't2', 't3'], active = 20956, optOuts = [], optOutError = null } = {}) {
    const writes = [];
    const deactivated = [];
    const tokenQuery = [];
    const chain = (result, log = []) => { let res = result; const q = { select: () => q, gte: () => q, order: (...a) => { log.push(['order', ...a]); return q; }, eq: () => q, limit: (n) => { log.push(['limit', n]); return q; }, range: (a, b) => { log.push(['range', a, b]); res = typeof result === 'function' ? result(a, b) : result; return q; }, then: (ok) => Promise.resolve(res).then(ok) }; return q; };
    return {
        writes, deactivated, tokenQuery,
        from(table) {
            if (table === 'custom_games') return chain({ data: [{ id: 'g', title: 'T', creator_name: 'maker@example.test' }], error: null });
            if (table === 'push_opt_outs') return chain((a, b) => (optOutError ? { data: null, error: optOutError } : { data: optOuts.slice(a, b + 1), error: null }));
            if (table === 'user_notification_tokens') return Object.assign(chain((a, b) => ({ data: tokens.slice(a, b + 1).map((fcm_token) => ({ fcm_token, user_id: `u-${fcm_token}` })), error: null, count: a === 0 ? active : null }), tokenQuery), {
                update: (row) => ({ in: async (col, list) => { deactivated.push({ row, col, list }); return { error: null }; } }),
            });
            return {
                insert: async (row) => { writes.push(['insert', row]); return { error: claimError }; },
                update: (row) => ({ eq: async (col, id) => { writes.push(['update', row, id]); return { error: null }; } }),
            };
        },
    };
}
const COLUMNS = ['id', 'user_email', 'notification_type', 'title', 'body', 'data', 'sent_at', 'success', 'error_message', 'fcm_response'];
function fakeFcm() {
    const sent = [];
    return { sent, messaging: () => ({ sendEachForMulticast: async (m) => { sent.push(m); return { successCount: m.tokens.length - 1, failureCount: 1, responses: [{ success: false, error: { code: 'messaging/registration-token-not-registered' } }] }; } }) };
}

test('digest: logs one row with real columns, records delivery, keeps the same audience', async () => {
    const db = fakeDb();
    const fcm = fakeFcm();
    const now = new Date('2026-01-02T18:00:00Z');
    await remixDigestService.sendDigest({ db, messaging: fcm.messaging, now, report: () => {} });
    assert.equal(fcm.sent.length, 1);
    assert.deepEqual(fcm.sent[0].tokens, ['t1', 't2', 't3']);
    assert.doesNotMatch(fcm.sent[0].notification.body, /@/);
    const [[, inserted], [, updated, id]] = db.writes;
    for (const row of [inserted, updated]) assert.deepEqual(Object.keys(row).filter((k) => !COLUMNS.includes(k)), []);
    assert.equal(id, digestLogId(now));
    assert.equal(inserted.id, id);
    assert.equal(updated.success, true);
    assert.deepEqual(updated.fcm_response, { sent: 2, failed: 1, error_codes: { 'messaging/registration-token-not-registered': 1 }, deactivated: 1 });
    // The dead token (the first one, which the fake FCM rejects) is set inactive so the next digest does not target it again.
    assert.equal(db.deactivated.length, 1);
    assert.deepEqual(db.deactivated[0].list, ['t1']);
    assert.equal(db.deactivated[0].row.is_active, false);
    // Freshest tokens first, read in pages of 1,000 (one short page here, so one request).
    assert.deepEqual(db.tokenQuery.find((c) => c[0] === 'order').slice(1, 2), ['last_used']);
    assert.deepEqual(db.tokenQuery.filter((c) => c[0] === 'range'), [['range', 0, 999]]);
    assert.deepEqual([updated.data.targeted, updated.data.active_tokens, updated.data.state, updated.data.opted_out_skipped], [3, 20956, 'done', 0]);
});

test('digest: reaches the 1,000 freshest devices only (no opt-outs)', async () => {
    assert.equal(TOKEN_MAX, 1000);
    const all = Array.from({ length: 2500 }, (_, i) => `tok${i}`);
    const db = fakeDb({ tokens: all, active: 2500 });
    const fcm = fakeFcm();
    await remixDigestService.sendDigest({ db, messaging: fcm.messaging, now: new Date('2026-01-03T18:00:00Z'), report: () => {} });
    assert.deepEqual(db.tokenQuery.filter((c) => c[0] === 'range'), [['range', 0, 999]]);
    const sentTo = fcm.sent.flatMap((m) => m.tokens);
    assert.deepEqual(sentTo, all.slice(0, 1000));
    assert.equal(fcm.sent.length, 2); // FCM takes 500 per call
    const [, [, updated]] = db.writes;
    assert.deepEqual([updated.data.targeted, updated.data.active_tokens], [1000, 2500]);
});

test('digest: opted-out devices and accounts are skipped before the 1,000 cap, which fills from the next freshest', async () => {
    const all = Array.from({ length: 2500 }, (_, i) => `tok${i}`);
    // tok0..tok4 off by device; tok5's account off; tok2000 is outside the first 1,000 anyway.
    const optOuts = [
        ...['tok0', 'tok1', 'tok2', 'tok3', 'tok4', 'tok2000'].map((subject) => ({ subject_kind: 'token', subject })),
        { subject_kind: 'user', subject: 'u-tok5' },
    ];
    const db = fakeDb({ tokens: all, active: 2500, optOuts });
    const fcm = fakeFcm();
    await remixDigestService.sendDigest({ db, messaging: fcm.messaging, now: new Date('2026-01-04T18:00:00Z'), report: () => {} });
    const sentTo = fcm.sent.flatMap((m) => m.tokens);
    assert.equal(sentTo.length, 1000);
    assert.deepEqual(sentTo, all.slice(6, 1006));
    for (const t of ['tok0', 'tok4', 'tok5', 'tok2000']) assert.ok(!sentTo.includes(t), t);
    // A second page is read only to fill the slots the opt-outs freed.
    assert.deepEqual(db.tokenQuery.filter((c) => c[0] === 'range'), [['range', 0, 999], ['range', 1000, 1999]]);
    const [, [, updated]] = db.writes;
    assert.deepEqual([updated.data.targeted, updated.data.active_tokens, updated.data.opted_out_skipped], [1000, 2500, 6]);
});

test('digest: every device opted out sends nothing', async () => {
    const db = fakeDb({ optOuts: ['t1', 't2', 't3'].map((subject) => ({ subject_kind: 'token', subject })) });
    const fcm = fakeFcm();
    await remixDigestService.sendDigest({ db, messaging: fcm.messaging, now: new Date('2026-01-05T18:00:00Z'), report: () => {} });
    assert.equal(fcm.sent.length, 0);
    assert.equal(db.writes.length, 0);
});

test('digest: unreadable opt-outs send nothing and report', async () => {
    const db = fakeDb({ optOutError: { message: 'boom' } });
    const fcm = fakeFcm();
    const reports = [];
    await remixDigestService.sendDigest({ db, messaging: fcm.messaging, now: new Date('2026-01-06T18:00:00Z'), report: (k, e) => reports.push(e.message) });
    assert.equal(fcm.sent.length, 0);
    assert.equal(db.writes.length, 0);
    assert.deepEqual(reports, ['opt-out query failed; digest not sent']);
});

test('token paging: a higher cap reads every page once, so raising TOKEN_MAX later reaches every device', async () => {
    const all = Array.from({ length: 2500 }, (_, i) => `tok${i}`);
    const db = fakeDb({ tokens: all, active: 2500 });
    const { rows, count, error } = await fetchActiveTokens(db, { max: 200000 });
    assert.equal(error, null);
    assert.equal(count, 2500);
    assert.deepEqual(rows.map((r) => r.fcm_token), all);
    assert.deepEqual(db.tokenQuery.filter((c) => c[0] === 'range'), [['range', 0, 999], ['range', 1000, 1999], ['range', 2000, 2999]]);
});

test('digest: a day already claimed, or an unwritable log, sends nothing', async () => {
    for (const code of ['23505', '42501']) {
        const fcm = fakeFcm();
        const reports = [];
        await remixDigestService.sendDigest({ db: fakeDb({ claimError: { code, message: 'x' } }), messaging: fcm.messaging, now: new Date(), report: (f) => reports.push(f) });
        assert.equal(fcm.sent.length, 0);
        assert.equal(reports.length, code === '23505' ? 0 : 1);
    }
});

test('digest log id: a uuid, one per UTC day', () => {
    assert.match(digestLogId(new Date('2026-01-02T00:00:01Z')), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(digestLogId(new Date('2026-01-02T00:00:01Z')), digestLogId(new Date('2026-01-02T23:59:59Z')));
    assert.notEqual(digestLogId(new Date('2026-01-02T12:00:00Z')), digestLogId(new Date('2026-01-03T12:00:00Z')));
});

test('jsLiteral: a value cannot leave its string or its script element', () => {
    for (const evil of ["';alert(1);//", '</script><script>alert(1)</script>', 'a\\', 'line\u2028break', ['a', 'b']]) {
        const lit = jsLiteral(evil);
        assert.doesNotMatch(lit, /<|\u2028|\u2029/);
        assert.equal(new Function(`return ${lit};`)(), String(evil));
    }
});

test('no raw query value is interpolated into an inline script', () => {
    const files = ['../server.js', '../routes/gameCreation.routes.js'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
    for (const src of files) assert.doesNotMatch(src, /(__VB_\w+|CHAT_ID|URL_USER_ID|GAME_ID|PLATFORM|API_BASE)\s*=\s*'\$\{/);
    // A string replacement would expand "$'" and friends from the injected values.
    for (const src of files) assert.doesNotMatch(src, /\.replace\([^,\n]+,\s*(headScript|snippet)\b/);
});
