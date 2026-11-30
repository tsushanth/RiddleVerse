import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { pageHitRow } from '../services/pageHits.js';
import { createPuzzleMonitoringRouters } from '../routes/puzzleMonitoring.routes.js';
import {
    validatePayload, createLimiter, toRows, EVENT_TYPES, WEB_PLAY_EVENT_TYPES, WEB_CHALLENGE_EVENT_TYPES,
} from '../services/puzzleMonitoring.js';

// Web "Challenge a friend" events (frontend flag VITE_CHALLENGE_LINKS, off by default). The allow-list must be live before a client
// sends them: an unknown event type fails the whole batch.
const NOW = 1_800_000_000_000;
const NAMES = ['web_play_challenge_created', 'web_play_challenge_opened', 'web_play_challenge_completed'];
const ev = (type, over = {}) => ({ type, puzzleType: 'sudoku', sessionId: 's1', ts: NOW, ...over });
const pay = (events, platform = 'web') => ({ installId: 'abc', platform, appVersion: 'web-play', events });

test('the three names are accepted, and the existing five web_play names are unchanged', () => {
    assert.deepEqual([...WEB_CHALLENGE_EVENT_TYPES].sort(), [...NAMES].sort());
    assert.deepEqual([...WEB_PLAY_EVENT_TYPES].sort(), ['web_play_cta', 'web_play_complete', 'web_play_start', 'web_play_telegram', 'web_play_view'].sort());
    for (const n of NAMES) assert.ok(EVENT_TYPES.has(n), n);
});

test('each maps to puzzle_type = slug (or daily) with a whitelisted channel and nothing else', () => {
    for (const [type, channel] of [['web_play_challenge_created', 'share'], ['web_play_challenge_opened', 'link'], ['web_play_challenge_completed', 'beat']]) {
        for (const puzzleType of ['sudoku', 'daily', 'wordguess']) {
            const v = validatePayload(pay([ev(type, { puzzleType, channel, durationMs: 123456, score: 9, difficulty: 'hard', seconds: 161, seed: 5, n: 30 })]), NOW);
            assert.ok(v, `${type} ${puzzleType}`);
            const row = v.events[0];
            assert.equal(row.event_type, type);
            assert.equal(row.puzzle_type, puzzleType);
            assert.equal(row.channel, channel);
            assert.equal(row.session_id, 's1');
            // the link's own values and every other client field are dropped
            assert.equal(row.duration_ms, null); assert.equal(row.score, null); assert.equal(row.difficulty, null);
            assert.equal(row.moves, null); assert.equal(row.hints_used, null); assert.equal(row.mistakes, null); assert.equal(row.error_message, null);
            assert.deepEqual(Object.keys(row).sort(), ['channel', 'difficulty', 'duration_ms', 'error_message', 'event_ts', 'event_type', 'hints_used', 'mistakes', 'moves', 'puzzle_type', 'score', 'session_id']);
            assert.equal('seconds' in row || 'seed' in row || 'n' in row, false);
        }
    }
});

test('channel must be a short [a-z0-9_] label, otherwise it is stored as null (the event itself is kept)', () => {
    for (const channel of ['Share', 'has space', 'x'.repeat(25), '<script>', '', 5, null, undefined, {}]) {
        const v = validatePayload(pay([ev('web_play_challenge_opened', { channel })]), NOW);
        assert.ok(v);
        assert.equal(v.events[0].channel, null, String(channel));
    }
    assert.equal(validatePayload(pay([ev('web_play_challenge_opened', { channel: 'x'.repeat(24) })]), NOW).events[0].channel, 'x'.repeat(24));
});

test('web only: the same events from an android payload, or for puzzle_type app, or with a bad slug, are rejected', () => {
    for (const n of NAMES) {
        assert.equal(validatePayload(pay([ev(n)], 'android'), NOW), null, n);
        assert.equal(validatePayload(pay([ev(n, { puzzleType: 'app' })]), NOW), null, n);
        assert.equal(validatePayload(pay([ev(n, { puzzleType: 'Sudoku' })]), NOW), null, n);
        assert.equal(validatePayload(pay([ev(n, { puzzleType: '../x' })]), NOW), null, n);
    }
});

test('rows are anonymous: the signed-in uid is never attached', () => {
    const v = validatePayload(pay([ev('web_play_challenge_created', { channel: 'copy' })]), NOW);
    const rows = toRows(v, 'uid-123', 'other');
    assert.equal(rows[0].user_id, null);
    assert.equal(rows[0].platform, 'web');
    assert.equal(rows[0].install_id, 'abc');
    assert.equal(rows[0].traffic, 'other');
});

test('deploy order: before this allow-list exists a batch holding one of these names fails as a whole (so it ships first, flag off)', () => {
    const batch = pay([ev('web_play_view'), ev('web_play_challenge_created', { channel: 'share' })]);
    assert.ok(validatePayload(batch, NOW)); // with the allow-list
    // what an older server does: its allow-list lacks the three names
    const legacy = new Set([...EVENT_TYPES].filter((t) => !NAMES.includes(t)));
    assert.equal(batch.events.every((e) => legacy.has(e.type)), false); // an old server would 400 the whole batch
    assert.equal(pay([ev('web_play_view')]).events.every((e) => legacy.has(e.type)), true); // existing traffic is unaffected either way
});

test('legacy payloads validate exactly as before (corpus)', () => {
    const corpus = [
        pay([{ type: 'web_play_view', puzzleType: 'sudoku', sessionId: 's', ts: NOW }]),
        pay([{ type: 'web_play_complete', puzzleType: 'trail', difficulty: 'hard', durationMs: 4000, sessionId: 's', ts: NOW }]),
        pay([{ type: 'web_play_telegram', puzzleType: 'index', channel: 'web_index', sessionId: 's', ts: NOW }]),
        { installId: 'i', platform: 'android', appVersion: '189', events: [{ type: 'complete', puzzleType: 'sudoku', difficulty: 'Medium', durationMs: 9000, score: 3 }, { type: 'share_sent', puzzleType: 'sudoku', channel: 'whatsapp' }] },
        { installId: 'i', platform: 'android', events: [{ type: 'daily_solved', puzzleType: 'app', daysSinceInstall: 4, score: 3 }, { type: 'push_opened', puzzleType: 'app', channel: 'cmp1' }] },
    ];
    const golden = [
        [{ event_ts: new Date(NOW).toISOString(), event_type: 'web_play_view', puzzle_type: 'sudoku', difficulty: null, session_id: 's', duration_ms: null, score: null, moves: null, hints_used: null, mistakes: null, error_message: null }],
        [{ event_ts: new Date(NOW).toISOString(), event_type: 'web_play_complete', puzzle_type: 'trail', difficulty: 'hard', session_id: 's', duration_ms: 4000, score: null, moves: null, hints_used: null, mistakes: null, error_message: null }],
        [{ channel: 'web_index', event_ts: new Date(NOW).toISOString(), event_type: 'web_play_telegram', puzzle_type: 'index', difficulty: null, session_id: 's', duration_ms: null, score: null, moves: null, hints_used: null, mistakes: null, error_message: null }],
        [{ event_ts: null, event_type: 'complete', puzzle_type: 'sudoku', difficulty: 'Medium', session_id: null, duration_ms: 9000, score: 3, moves: null, hints_used: null, mistakes: null, error_message: null },
            { event_ts: null, event_type: 'share_sent', puzzle_type: 'sudoku', difficulty: null, session_id: null, duration_ms: null, score: null, moves: null, hints_used: null, mistakes: null, error_message: null, channel: 'whatsapp' }],
        [{ event_ts: null, event_type: 'daily_solved', puzzle_type: 'app', difficulty: null, session_id: null, duration_ms: null, score: 3, moves: null, hints_used: null, mistakes: null, error_message: null, days_since_install: 4 },
            { event_ts: null, event_type: 'push_opened', puzzle_type: 'app', difficulty: null, session_id: null, duration_ms: null, score: null, moves: null, hints_used: null, mistakes: null, error_message: null, channel: 'cmp1' }],
    ];
    corpus.forEach((p, i) => assert.deepEqual(validatePayload(p, NOW).events, golden[i], `payload ${i}`));
});

test('ingest end to end: a challenge event is stored as an anonymous web row, even with a bearer token', async () => {
    const inserted = [];
    const client = { from: () => ({ insert: async (rows) => { inserted.push(...rows); return { error: null }; } }), rpc: async () => ({ data: {}, error: null }) };
    const { ingest } = createPuzzleMonitoringRouters({
        getClient: () => client, now: () => NOW, limiter: createLimiter({ now: () => NOW }),
        verifyBearerToken: async () => ({ uid: 'u1' }), isAdmin: async () => false,
    });
    const app = express();
    app.use('/api/puzzle-events', ingest);
    const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        const post = (body) => fetch(`${base}/api/puzzle-events`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer x' }, body: JSON.stringify(body) });
        const r = await post(pay([ev('web_play_challenge_completed', { puzzleType: 'daily', channel: 'beat' })]));
        assert.equal(r.status, 202);
        assert.equal(inserted.length, 1);
        assert.equal(inserted[0].user_id, null);
        assert.equal(inserted[0].puzzle_type, 'daily');
        assert.equal(inserted[0].channel, 'beat');
        assert.equal((await post(pay([ev('web_play_challenge_completed', { channel: 'beat' })], 'android'))).status, 400);
        assert.equal((await post(pay([ev('web_play_challenge_nope')]))).status, 400);
    } finally { server.close(); }
});

test('the server already counts an opened challenge link as share_open with channel "challenge", and stores none of the link values', () => {
    const req = (query) => ({ method: 'GET', headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/120' }, query });
    const q = { src: 'share', utm_source: 'challenge', utm_medium: 'web_challenge', utm_campaign: 'sudoku', cv: '1', c: '161', s: '123456789', d: '2' };
    const game = pageHitRow(req(q), { kind: 'game', slug: 'sudoku' });
    assert.deepEqual(game, { install_id: 'server', platform: 'web', app_version: 'server', event_type: 'share_open', puzzle_type: 'sudoku', channel: 'challenge' });
    const daily = pageHitRow(req({ ...q, utm_campaign: 'daily', n: '30', s: undefined, d: undefined }), { kind: 'daily' });
    assert.equal(daily.event_type, 'share_open'); assert.equal(daily.puzzle_type, 'daily'); assert.equal(daily.channel, 'challenge');
    assert.ok(!JSON.stringify([game, daily]).includes('161') && !JSON.stringify(game).includes('123456789'));
    // privacy headers still win
    assert.equal(pageHitRow({ ...req(q), headers: { ...req(q).headers, dnt: '1' } }, { kind: 'game', slug: 'sudoku' }), null);
    assert.equal(pageHitRow({ ...req(q), headers: { ...req(q).headers, 'sec-gpc': '1' } }, { kind: 'game', slug: 'sudoku' }), null);
});
