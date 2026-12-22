// Music Match (services/musicMatch.js, routes/musicMatch.routes.js) against a fake Supabase and a fake fetch: no network.
// Deezer first by id, iTunes when Deezer has no preview or was skipped, tracks with neither left out, Deezer URLs cached only
// until shortly before they expire, the iTunes budget, stored rows parsed the way the phone reads them, and the routes.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createMusicMatch, parseStoredRound, deezerExpiry, createBudget, DEFAULT_TIME_LIMIT_MS } from '../services/musicMatch.js';
import { createMusicMatchRouter } from '../routes/musicMatch.routes.js';

const T0 = 1_797_900_000_000;
const exp = (msAhead) => Math.floor((T0 + msAhead) / 1000);
const dzUrl = (id, msAhead = 16 * 3600e3) => `https://cdnt-preview.dzcdn.net/api/1/1/${id}.mp3?hdnea=exp=${exp(msAhead)}~acl=/x~hmac=abc`;

function storedRow(id, questions, extra = {}) {
    return { puzzleid: id, difficulty: 'medium', question: JSON.stringify({ puzzleId: `music_${id}`, theme: 'Rock Quiz', description: 'Identify these songs', questions, ...extra }) };
}
const q = (n, title, artist, metadata) => ({ id: n, audioUrl: `https://uujjodxicvifmiwlimob.supabase.co/storage/v1/object/public/puzzle-audio/x/track_${n}.mp3`, answer: `${title} - ${artist}`, hint: `This song was performed by ${artist}`, metadata: { requestedTitle: title, requestedArtist: artist, ...metadata } });

function fakeSupabase(rows) {
    const calls = [];
    const from = (table) => {
        const f = {};
        const api = {
            select() { return api; },
            eq(k, v) { f[k] = v; return api; },
            order() { return api; },
            limit() { calls.push({ table, kind: 'ids', f: { ...f } }); return Promise.resolve({ data: rows.filter((r) => !f.difficulty || r.difficulty === f.difficulty).map((r) => ({ puzzleid: r.puzzleid })), error: null }); },
            async maybeSingle() { calls.push({ table, kind: 'row', f: { ...f } }); return { data: rows.find((r) => r.puzzleid === f.puzzleid) || null, error: null }; },
        };
        return api;
    };
    return { from, calls };
}

/** fetch double: routes by URL to handlers; records every URL. Unknown URLs fail the test. */
function fakeFetch(routes) {
    const urls = [];
    const fn = async (url) => {
        urls.push(String(url));
        for (const [re, reply] of routes) {
            if (re.test(String(url))) {
                const r = typeof reply === 'function' ? reply(String(url)) : reply;
                if (r instanceof Error) throw r;
                return new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json' } });
            }
        }
        throw new Error(`unexpected request ${url}`);
    };
    fn.urls = urls;
    return fn;
}

test('stored rows parse the way the phone reads them: both metadata shapes, answers once, the default time limit', () => {
    const row = storedRow('p1', [
        q(1, 'Love Will Tear Us Apart', 'Joy Division', { deezerId: 797434 }),
        q(2, 'Losing My Religion', 'R.E.M.', { source: 'itunes', sourceId: '439593478' }),
        q(3, 'Creep', 'Radiohead', { source: 'deezer', sourceId: '138547415' }),
        q(4, 'Creep', 'Radiohead', { source: 'deezer', sourceId: '138547415' }), // same answer text: the phone could not tell them apart
    ]);
    const r = parseStoredRound(row);
    assert.equal(r.tracks.length, 3);
    assert.deepEqual(r.tracks[0].ref, { deezerId: '797434', itunesId: null, title: 'Love Will Tear Us Apart', artist: 'Joy Division' });
    assert.deepEqual(r.tracks[1].ref, { deezerId: null, itunesId: '439593478', title: 'Losing My Religion', artist: 'R.E.M.' });
    assert.equal(r.tracks[2].ref.deezerId, '138547415');
    assert.equal(r.timeLimit, DEFAULT_TIME_LIMIT_MS);
    assert.equal(r.theme, 'Rock Quiz');
    assert.ok(!JSON.stringify(r).includes('supabase.co'), 'the stored audio copy is never passed on');
    // encoded twice, title/artist only in the answer
    const twice = { puzzleid: 'p2', question: JSON.stringify(JSON.stringify({ questions: [{ id: 1, answer: 'Song A - Band B' }], timeLimit: 120000 })) };
    const t = parseStoredRound(twice);
    assert.deepEqual(t.tracks[0].ref, { deezerId: null, itunesId: null, title: 'Song A', artist: 'Band B' });
    assert.equal(t.timeLimit, 120000);
    assert.equal(parseStoredRound({ question: 'not json' }), null);
    assert.equal(parseStoredRound({ question: '{"questions":[]}' }), null);
});

test('Deezer preview by id first; its URL is cached only until shortly before it expires', async () => {
    let now = T0;
    const fetchImpl = fakeFetch([[/api\.deezer\.com\/track\/797434/, () => ({ id: 797434, readable: true, preview: dzUrl('a', 30 * 60e3), link: 'https://www.deezer.com/track/797434' })]]);
    const mm = createMusicMatch({ supabase: fakeSupabase([]), fetchImpl, now: () => now });
    const ref = { deezerId: '797434', itunesId: null, title: 'Love Will Tear Us Apart', artist: 'Joy Division' };
    const c1 = await mm.clipFor(ref);
    assert.deepEqual(c1, { source: 'deezer', url: dzUrl('a', 30 * 60e3), link: 'https://www.deezer.com/track/797434' });
    now += 15 * 60e3; // 15 min later: still 15 min before expiry, beyond the 10 min margin
    await mm.clipFor(ref);
    assert.equal(fetchImpl.urls.length, 1, 'served from the cache');
    now += 6 * 60e3; // 9 min before expiry: inside the margin, looked up again
    await mm.clipFor(ref);
    assert.equal(fetchImpl.urls.length, 2);
    await mm.clipFor(ref, { fresh: true });
    assert.equal(fetchImpl.urls.length, 3, 'fresh ignores the cache');
    assert.equal(deezerExpiry(dzUrl('a', 60e3)), exp(60e3) * 1000);
    assert.equal(deezerExpiry('https://audio-ssl.itunes.apple.com/x.m4a'), null);
});

test('fallback: iTunes when Deezer has no preview, when the browser skipped Deezer, and none when neither has one', async () => {
    const fetchImpl = fakeFetch([
        [/api\.deezer\.com\/track\/1\b/, { id: 1, readable: true, preview: '' }],
        [/api\.deezer\.com\/track\/2\b/, { id: 2, readable: true, preview: dzUrl('b'), link: 'https://www.deezer.com/track/2' }],
        [/api\.deezer\.com\/track\/3\b/, { error: { type: 'DataException', message: 'no data', code: 800 } }],
        [/api\.deezer\.com\/search/, { data: [] }],
        [/itunes\.apple\.com\/search\?term=Song%20One/, { results: [{ kind: 'song', trackName: 'Song One (Remastered)', artistName: 'The Band', previewUrl: 'https://audio-ssl.itunes.apple.com/one.m4a', trackViewUrl: 'https://music.apple.com/us/album/x?i=11' }] }],
        [/itunes\.apple\.com\/search\?term=Song%20Two/, { results: [{ kind: 'song', trackName: 'Song Two', artistName: 'The Band', previewUrl: 'https://audio-ssl.itunes.apple.com/two.m4a', trackViewUrl: 'https://music.apple.com/us/album/x?i=22' }] }],
        [/itunes\.apple\.com\/search\?term=Song%20Three/, { results: [{ kind: 'song', trackName: 'Another Song', artistName: 'Someone Else', previewUrl: 'https://audio-ssl.itunes.apple.com/wrong.m4a', trackViewUrl: 'https://music.apple.com/x' }] }],
        [/itunes\.apple\.com\/lookup\?id=99/, { results: [{ kind: 'song', trackName: 'Song Four', artistName: 'The Band', previewUrl: 'https://audio-ssl.itunes.apple.com/four.m4a', trackViewUrl: 'https://music.apple.com/us/album/x?i=99' }] }],
    ]);
    const mm = createMusicMatch({ supabase: fakeSupabase([]), fetchImpl, now: () => T0 });
    // Deezer row with an empty preview -> iTunes search
    assert.deepEqual(await mm.clipFor({ deezerId: '1', title: 'Song One', artist: 'The Band' }), { source: 'itunes', url: 'https://audio-ssl.itunes.apple.com/one.m4a', link: 'https://music.apple.com/us/album/x?i=11' });
    // Deezer has one, but the browser could not play it -> iTunes
    const skipped = await mm.clipFor({ deezerId: '2', title: 'Song Two', artist: 'The Band' }, { skip: ['deezer'] });
    assert.equal(skipped.source, 'itunes');
    assert.equal(skipped.link, 'https://music.apple.com/us/album/x?i=22');
    assert.ok(!fetchImpl.urls.some((u) => /deezer\.com\/track\/2\b/.test(u)), 'Deezer not asked when skipped');
    // Deezer gone, iTunes only has an unrelated song -> no clip (never a wrong song)
    assert.equal(await mm.clipFor({ deezerId: '3', title: 'Song Three', artist: 'The Band' }), null);
    // stored iTunes track id -> lookup by id
    assert.equal((await mm.clipFor({ itunesId: '99', title: 'Song Four', artist: 'The Band' })).url, 'https://audio-ssl.itunes.apple.com/four.m4a');
});

test('iTunes lookups are cached and paced: past the budget the track is not marked missing, a later call succeeds', async () => {
    let now = T0;
    let calls = 0;
    const fetchImpl = fakeFetch([[/itunes\.apple\.com\/search/, () => { calls++; return { results: [{ kind: 'song', trackName: 'S', artistName: 'A', previewUrl: 'https://audio-ssl.itunes.apple.com/s.m4a', trackViewUrl: 'https://music.apple.com/s' }] }; }]]);
    const mm = createMusicMatch({ supabase: fakeSupabase([]), fetchImpl, now: () => now, itunesBudget: createBudget(1, 60000, () => now) });
    const ref = (t) => ({ title: t, artist: 'A' });
    assert.equal((await mm.clipFor({ ...ref('S') }, { skip: ['deezer'] })).source, 'itunes');
    assert.equal((await mm.clipFor({ ...ref('S') }, { skip: ['deezer'] })).source, 'itunes', 'cached: no second call');
    assert.equal(calls, 1);
    assert.equal(await mm.clipFor(ref('S two'), { skip: ['deezer'] }), null, 'budget spent: no call made');
    assert.equal(calls, 1);
    now += 61000;
    assert.equal((await mm.clipFor(ref('S two'), { skip: ['deezer'] })).source, 'itunes', 'not cached as a miss');
    assert.equal(calls, 2);
});

test('a round keeps the tracks that have a clip, mixes sources, and tries another stored puzzle when too few play', async () => {
    const rows = [
        storedRow('bad', [q(1, 'Gone', 'Nobody', { deezerId: 5 }), q(2, 'Lost', 'Nobody', { deezerId: 6 })]),
        storedRow('good', [q(1, 'Song One', 'The Band', { deezerId: 1 }), q(2, 'Song Two', 'The Band', { deezerId: 2 }), q(3, 'Gone', 'Nobody', { deezerId: 5 })], { timeLimit: 180000 }),
    ];
    const fetchImpl = fakeFetch([
        [/deezer\.com\/track\/1\b/, { id: 1, preview: '' }],
        [/deezer\.com\/track\/2\b/, { id: 2, preview: dzUrl('two'), link: 'https://www.deezer.com/track/2' }],
        [/deezer\.com\/track\/[56]\b/, { error: { code: 800 } }],
        [/deezer\.com\/search/, { data: [] }],
        [/itunes\.apple\.com\/search\?term=Song%20One/, { results: [{ kind: 'song', trackName: 'Song One', artistName: 'The Band', previewUrl: 'https://audio-ssl.itunes.apple.com/one.m4a', trackViewUrl: 'https://music.apple.com/one' }] }],
        [/itunes\.apple\.com\/search/, { results: [] }],
    ]);
    const picks = [0, 0.99]; // 'bad' first, then 'good'
    const sb = fakeSupabase(rows);
    const mm = createMusicMatch({ supabase: sb, fetchImpl, now: () => T0, random: () => picks.shift() ?? 0.5 });
    const r = await mm.round('medium');
    assert.equal(r.puzzleId, 'good');
    assert.equal(r.timeLimit, 180000);
    assert.deepEqual(r.tracks.map((t) => [t.answer, t.clip.source]), [['Song One - The Band', 'itunes'], ['Song Two - The Band', 'deezer']]);
    assert.equal(sb.calls.filter((c) => c.kind === 'ids').length, 1);
    await mm.round('medium');
    assert.equal(sb.calls.filter((c) => c.kind === 'ids').length, 1, 'recent ids cached');
    assert.ok(!fetchImpl.urls.some((u) => u.includes('supabase.co/storage')), 'no stored audio fetched');
});

async function serve(router) {
    const app = express();
    app.use('/api/music-match', router);
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}/api/music-match`;
    return { base, close: () => new Promise((r) => server.close(r)) };
}

test('routes: round by level, clip refresh with skip and fresh, bad input, and errors answered as 503', async () => {
    const seen = [];
    const service = {
        async round(level) { seen.push(['round', level]); return level === 'hard' ? null : { puzzleId: 'p', tracks: [] }; },
        async clipFor(ref, opts) { seen.push(['clip', ref, opts]); if (ref.title === 'boom') throw new Error('x'); return { source: 'itunes', url: 'https://a/b.m4a', link: 'https://music.apple.com/b' }; },
    };
    const passthrough = (req, res, next) => next();
    const { base, close } = await serve(createMusicMatchRouter({ service, limiter: passthrough }));
    try {
        let r = await fetch(`${base}/round/Medium`);
        assert.equal(r.status, 200);
        assert.equal((await r.json()).puzzle.puzzleId, 'p');
        assert.equal((await fetch(`${base}/round/hard`)).status, 503);
        assert.equal((await fetch(`${base}/round/expert`)).status, 400);
        r = await fetch(`${base}/clip?deezerId=12&title=Song&artist=Band&skip=deezer,bogus&fresh=1`);
        assert.equal(r.status, 200);
        assert.equal((await r.json()).clip.source, 'itunes');
        assert.deepEqual(seen.at(-1), ['clip', { deezerId: '12', itunesId: null, title: 'Song', artist: 'Band' }, { skip: ['deezer'], fresh: true }]);
        assert.equal((await fetch(`${base}/clip?deezerId=abc`)).status, 400);
        assert.equal((await fetch(`${base}/clip?title=boom&artist=x`)).status, 503);
    } finally {
        await close();
    }
});

test('the route sits behind the general rate limit by default', async () => {
    const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../routes/musicMatch.routes.js', import.meta.url), 'utf8'));
    assert.match(src, /limiter = generalLimiter/);
    assert.match(src, /router\.use\(limiter\)/);
});
