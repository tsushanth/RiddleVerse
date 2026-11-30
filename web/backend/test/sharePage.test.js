import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import express from 'express';
import {
    sharePageEnabled, gameEndCtaEnabled, isGameId, shareChannel,
    gameShareUrl, gamePlayNowUrl, installRedirectPath, reportRedirectPath,
    installReferrer, playStoreGameUrl, REFERRER_SOURCE, reportPage, reportInvalidPage,
    isPlaceholderThumbnail, PLACEHOLDER_THUMBNAIL, chooseOgImage, cleanDescription,
    renderSharePage, createThumbnailInspector, shareEventRow, createShareRouter, FALLBACK_OG_IMAGE,
} from '../services/sharePage.js';
import { buildGameHeadScript } from '../services/gameEndOverlay.js';
import { PLAY_STORE_BASE } from '../services/playPages.js';

const ID = '3f2c9a54-1111-4222-8333-444455556666';
const TG = { id: ID, title: 'Maze Runner', description: 'Find the way out before the timer ends.', initial_screenshot_url: 'https://proj.supabase.co/storage/v1/object/public/game-bundles/thumbnails/' + ID + '.jpg', status: 'published' };

// ---------- flags ----------
test('flags: both default OFF, only explicit true values turn them on', () => {
    assert.equal(sharePageEnabled({}), false);
    assert.equal(gameEndCtaEnabled({}), false);
    for (const v of ['', 'false', '0', 'no', 'off', 'yes please']) {
        assert.equal(sharePageEnabled({ SHARE_PAGE_ENABLED: v }), false, v);
        assert.equal(gameEndCtaEnabled({ GAME_END_CTA_ENABLED: v }), false, v);
    }
    for (const v of ['true', 'TRUE', '1', ' on ']) {
        assert.equal(sharePageEnabled({ SHARE_PAGE_ENABLED: v }), true, v);
        assert.equal(gameEndCtaEnabled({ GAME_END_CTA_ENABLED: v }), true, v);
    }
});

// ---------- link generation ----------
test('isGameId accepts only a canonical uuid', () => {
    assert.equal(isGameId(ID), true);
    assert.equal(isGameId(ID.toUpperCase()), true);
    for (const bad of ['sudoku', '', null, undefined, ID + 'x', '../etc/passwd', ID.replace(/-/g, '')]) assert.equal(isGameId(bad), false, String(bad));
});

test('shareChannel keeps a short [a-z0-9_] label and falls back to other', () => {
    assert.equal(shareChannel({ utm_source: 'telegram' }), 'telegram');
    assert.equal(shareChannel({ utm_source: 'WhatsApp' }), 'whatsapp');
    assert.equal(shareChannel({ utm_source: 'a b' }), 'other');
    assert.equal(shareChannel({ utm_source: ['x', 'y'] }), 'other');
    assert.equal(shareChannel({ utm_source: 'x'.repeat(25) }), 'other');
    assert.equal(shareChannel({}), 'other');
    assert.equal(shareChannel(undefined), 'other');
});

test('gameShareUrl: the public playable link, same shape the app builds, null for a bad id', () => {
    assert.equal(
        gameShareUrl(ID, { channel: 'whatsapp' }),
        `https://puzzleverseai.com/play/${ID}?src=share&utm_source=whatsapp&utm_medium=app_share&utm_campaign=custom`,
    );
    assert.equal(gameShareUrl(ID), `https://puzzleverseai.com/play/${ID}?src=share&utm_source=other&utm_medium=app_share&utm_campaign=custom`);
    assert.equal(gameShareUrl('not-an-id'), null);
    assert.equal(gameShareUrl(ID, { channel: 'bad channel!' }).includes('utm_source=other'), true);
});

test('gamePlayNowUrl / installRedirectPath / reportRedirectPath are relative, id-checked and carry the channel', () => {
    assert.equal(gamePlayNowUrl(ID, 'telegram'), `/play/${ID}?play=1&src=share&utm_source=telegram`);
    assert.equal(installRedirectPath(ID, 'telegram', 'page'), `/api/share/install?g=${ID}&c=telegram&from=page`);
    assert.equal(installRedirectPath(ID, 'telegram', 'end'), `/api/share/install?g=${ID}&c=telegram&from=end`);
    assert.equal(installRedirectPath(ID, 'telegram', 'weird'), `/api/share/install?g=${ID}&c=telegram&from=page`);
    assert.equal(reportRedirectPath(ID), `/api/share/report?g=${ID}`);
    assert.equal(gamePlayNowUrl('x', 'telegram'), null);
    assert.equal(installRedirectPath('x', 'telegram', 'page'), null);
    assert.equal(reportRedirectPath('x'), null);
});

// ---------- Play referrer ----------
test('installReferrer carries the game id and channel; playStoreGameUrl url-encodes it once', () => {
    const r = installReferrer({ gameId: ID, channel: 'telegram' });
    assert.equal(r, `utm_source=rv_share&utm_medium=telegram&utm_campaign=custom_game&utm_content=${ID}`);
    const url = playStoreGameUrl({ gameId: ID, channel: 'telegram' });
    assert.ok(url.startsWith(PLAY_STORE_BASE + '&referrer='));
    assert.equal(decodeURIComponent(url.split('&referrer=')[1]), r);
    assert.ok(!url.split('&referrer=')[1].includes('&'), 'referrer value must not leak extra query params');
    assert.ok(url.length < 400);
});

test('installReferrer / playStoreGameUrl without a valid id still attribute the channel, never throw', () => {
    assert.equal(installReferrer({ gameId: 'zzz', channel: 'telegram' }), 'utm_source=rv_share&utm_medium=telegram&utm_campaign=custom_game');
    assert.ok(playStoreGameUrl({ gameId: null, channel: 'x y' }).includes('utm_medium%3Dother'));
});

// The label scheme (docs/install-referrer.md) is read by the Android reader in another branch/PR, and enforced here only through the
// shared fixture: the strings below must equal what the page builds, and the fixture says each one is labelled `share`.
const referrerFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/install-referrer-labels.json', import.meta.url), 'utf8'));

test('referrer scheme: every share_page case in the shared fixture is exactly what the page builds, and is labelled share', () => {
    const cases = referrerFixture.cases.filter((c) => c.producer === 'share_page');
    assert.ok(cases.length >= 6, 'telegram, whatsapp and other, each with and without a game id');
    assert.deepEqual([...new Set(cases.map((c) => c.args.channel))].sort(), ['other', 'telegram', 'whatsapp']);
    assert.ok(cases.some((c) => c.args.gameId) && cases.some((c) => !c.args.gameId));
    for (const c of cases) {
        assert.equal(c.label, 'share', c.name);
        assert.equal(installReferrer(c.args), c.referrer, c.name);
        // Play hands the app the store URL's referrer parameter decoded once
        const url = new URL(playStoreGameUrl(c.args));
        assert.equal(url.searchParams.get('referrer'), c.referrer, c.name);
    }
});

test('referrer scheme: the page uses the rv_share source the reader labels share, and the doc says so', () => {
    assert.equal(REFERRER_SOURCE, 'rv_share');
    assert.ok(referrerFixture.labels.includes('share'));
    const doc = fs.readFileSync(new URL('../../../docs/install-referrer.md', import.meta.url), 'utf8');
    assert.ok(doc.includes(`utm_source=${REFERRER_SOURCE}`));
    assert.ok(doc.includes('install-referrer-labels.json'));
});

test('referrer scheme: this feature emits no install_referrer event of its own', () => {
    const src = fs.readFileSync(new URL('../services/sharePage.js', import.meta.url), 'utf8');
    assert.equal(shareEventRow('install_referrer', { method: 'GET', headers: { 'user-agent': 'Mozilla/5.0' }, query: {} }), null);
    // the only mentions are comments pointing at the reader's doc
    for (const line of src.split('\n').filter((l) => l.includes('install_referrer'))) assert.match(line.trim(), /^\/\/|^\*|^\/\*/, line);
});

// ---------- thumbnails ----------
test('isPlaceholderThumbnail: known 9266-byte placeholder by size or etag; real thumbnails are kept', () => {
    assert.equal(PLACEHOLDER_THUMBNAIL.size, 9266);
    assert.equal(isPlaceholderThumbnail({ size: 9266 }), true);
    assert.equal(isPlaceholderThumbnail({ etag: '"a466fb8d7d8be6a38213744e02441c71"' }), true);
    assert.equal(isPlaceholderThumbnail({ etag: 'a466fb8d7d8be6a38213744e02441c71' }), true);
    assert.equal(isPlaceholderThumbnail({ size: 26000, etag: '"deadbeef"' }), false);
    assert.equal(isPlaceholderThumbnail({}), false);
    assert.equal(isPlaceholderThumbnail(null), false);
});

test('chooseOgImage: real thumbnail is used; placeholder, unknown or non-https falls back to the static brand image', () => {
    const real = chooseOgImage({ thumbnailUrl: TG.initial_screenshot_url, inspection: { placeholder: false } });
    assert.equal(real.kind, 'thumbnail');
    assert.equal(real.url, TG.initial_screenshot_url);
    assert.deepEqual([real.width, real.height], [390, 700]);
    for (const inspection of [{ placeholder: true }, { placeholder: null }, null, undefined]) {
        const f = chooseOgImage({ thumbnailUrl: TG.initial_screenshot_url, inspection });
        assert.equal(f.kind, 'fallback');
        assert.equal(f.url, FALLBACK_OG_IMAGE);
        assert.deepEqual([f.width, f.height], [1024, 500]);
    }
    assert.equal(chooseOgImage({ thumbnailUrl: null, inspection: { placeholder: false } }).kind, 'fallback');
    assert.equal(chooseOgImage({ thumbnailUrl: 'http://x/y.jpg', inspection: { placeholder: false } }).kind, 'fallback');
    assert.equal(chooseOgImage({ thumbnailUrl: 'javascript:alert(1)', inspection: { placeholder: false } }).kind, 'fallback');
});

test('thumbnail inspector: HEAD only, size/etag decide, result cached, never throws, only https storage URLs', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
        calls.push([url, opts?.method]);
        return { ok: true, headers: { get: (h) => ({ 'content-length': '9266', etag: '"a466fb8d7d8be6a38213744e02441c71"' }[h.toLowerCase()] ?? null) } };
    };
    let t = 1000;
    const inspect = createThumbnailInspector({ fetchImpl, now: () => t, ttlMs: 60_000, allowedHost: 'proj.supabase.co' });
    assert.deepEqual(await inspect(TG.initial_screenshot_url), { placeholder: true, size: 9266, etag: '"a466fb8d7d8be6a38213744e02441c71"' });
    await inspect(TG.initial_screenshot_url);
    assert.equal(calls.length, 1, 'second call is cached');
    assert.equal(calls[0][1], 'HEAD');
    t += 61_000;
    await inspect(TG.initial_screenshot_url);
    assert.equal(calls.length, 2, 'cache expires');
    // other host / scheme / path: no request at all
    for (const u of ['https://evil.example/x.jpg', 'http://proj.supabase.co/storage/v1/object/public/game-bundles/thumbnails/a.jpg', 'https://proj.supabase.co/other/a.jpg', null]) {
        assert.deepEqual(await inspect(u), { placeholder: null });
    }
    assert.equal(calls.length, 2);
    const failing = createThumbnailInspector({ fetchImpl: async () => { throw new Error('boom'); }, allowedHost: 'proj.supabase.co' });
    assert.deepEqual(await failing(TG.initial_screenshot_url), { placeholder: null });
    const bad = createThumbnailInspector({ fetchImpl: async () => ({ ok: false, headers: { get: () => null } }), allowedHost: 'proj.supabase.co' });
    assert.deepEqual(await bad(TG.initial_screenshot_url), { placeholder: null });
    // same size but a different etag (a different file): the etag wins, it is the file's hash
    const sameSize = createThumbnailInspector({ fetchImpl: async () => ({ ok: true, headers: { get: (h) => ({ 'content-length': '9266', etag: '"0123"' }[h.toLowerCase()] ?? null) } }), allowedHost: 'proj.supabase.co' });
    assert.equal((await sameSize(TG.initial_screenshot_url)).placeholder, false);
    const real = createThumbnailInspector({ fetchImpl: async () => ({ ok: true, headers: { get: (h) => (h === 'content-length' ? '26011' : null) } }), allowedHost: 'proj.supabase.co' });
    assert.equal((await real(TG.initial_screenshot_url)).placeholder, false);
});

// ---------- description ----------
test('cleanDescription: collapses whitespace, strips control chars, caps length on a word edge', () => {
    assert.equal(cleanDescription('  a\n\n b\tc  '), 'a b c');
    assert.equal(cleanDescription('x\u0000y\u0007z'), 'xyz');
    assert.equal(cleanDescription(null), '');
    const long = ('word '.repeat(100)).trim();
    const c = cleanDescription(long, 60);
    assert.ok(c.length <= 61 && c.endsWith('…') === false);
    assert.ok(c.length <= 60);
});

test('cleanDescription: bidirectional-text controls are removed (an RLO cannot reverse the title), real RTL text is kept', () => {
    const controls = ['\u200e', '\u200f', '\u061c', '\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069'];
    for (const c of controls) assert.equal(cleanDescription(`ab${c}cd`), 'abcd', JSON.stringify(c));
    assert.equal(cleanDescription('\u202eevil title'), 'evil title');
    assert.equal(cleanDescription('لعبة ألغاز'), 'لعبة ألغاز');
});

// ---------- OG tag rendering ----------
const render = (over = {}) => renderSharePage({ game: TG, channel: 'telegram', inspection: { placeholder: false }, reportEmailConfigured: false, ...over });
const metaContent = (html, attr, name) => { const m = new RegExp(`<meta\\s+${attr}="${name}"\\s+content="([^"]*)"`).exec(html); return m ? m[1] : null; };

test('share page: creator text carries dir="auto" and no bidi control reaches the page, og:title or twitter:title', () => {
    const html = render({ game: { ...TG, title: '\u202eMaze Runner\u2066', description: 'x\u202ey' } });
    assert.match(html, /<h1 dir="auto">Maze Runner<\/h1>/);
    assert.match(html, /<p class="desc" dir="auto">xy<\/p>/);
    assert.ok(!/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/.test(html));
    const rtl = render({ game: { ...TG, title: 'لعبة ألغاز' } });
    assert.match(rtl, /<h1 dir="auto">لعبة ألغاز<\/h1>/);
});

test('share page: the report link is readable (at least 70 percent white on the dark background, 14px or larger, tap padding)', () => {
    const m = /a\.report\{([^}]*)\}/.exec(render());
    assert.ok(m, 'a.report rule');
    const alpha = Number(/color:rgba\(255,255,255,([0-9.]+)\)/.exec(m[1])?.[1]);
    assert.ok(alpha >= 0.7, `alpha ${alpha}`);
    assert.ok(Number.parseFloat(/font-size:([0-9.]+)rem/.exec(m[1])?.[1]) >= 0.875);
    assert.match(m[1], /padding:/);
});

test('share page: Open Graph and Twitter tags, absolute URLs, noindex, canonical share URL', () => {
    const html = render();
    assert.match(html, /^<!DOCTYPE html>/i);
    assert.match(html, /<title>Maze Runner \| RiddleVerse<\/title>/);
    assert.equal(metaContent(html, 'property', 'og:title'), 'Maze Runner on RiddleVerse');
    assert.equal(metaContent(html, 'property', 'og:description'), 'Find the way out before the timer ends.');
    assert.equal(metaContent(html, 'name', 'description'), 'Find the way out before the timer ends.');
    assert.equal(metaContent(html, 'property', 'og:type'), 'website');
    assert.equal(metaContent(html, 'property', 'og:site_name'), 'RiddleVerse');
    assert.equal(metaContent(html, 'property', 'og:url'), `https://puzzleverseai.com/play/${ID}?src=share`);
    assert.equal(metaContent(html, 'property', 'og:image'), TG.initial_screenshot_url);
    assert.equal(metaContent(html, 'property', 'og:image:width'), '390');
    assert.equal(metaContent(html, 'property', 'og:image:height'), '700');
    assert.equal(metaContent(html, 'name', 'twitter:card'), 'summary');
    assert.equal(metaContent(html, 'name', 'twitter:title'), 'Maze Runner on RiddleVerse');
    assert.equal(metaContent(html, 'name', 'twitter:image'), TG.initial_screenshot_url);
    assert.equal(metaContent(html, 'name', 'robots'), 'noindex, nofollow');
    assert.ok(!/rel="canonical"/.test(html), 'user content is not offered to search engines as a canonical page');
});

test('share page: placeholder thumbnail falls back to the static brand image with the large-image card', () => {
    const html = render({ inspection: { placeholder: true } });
    assert.equal(metaContent(html, 'property', 'og:image'), 'https://puzzleverseai.com' + FALLBACK_OG_IMAGE);
    assert.equal(metaContent(html, 'property', 'og:image:width'), '1024');
    assert.equal(metaContent(html, 'name', 'twitter:card'), 'summary_large_image');
    assert.ok(!html.includes(TG.initial_screenshot_url), 'the placeholder file is not shown anywhere on the page');
    // unknown (inspection failed) behaves the same
    assert.ok(!render({ inspection: { placeholder: null } }).includes(TG.initial_screenshot_url));
});

test('share page: missing description uses the generic line; missing title uses a generic title', () => {
    const html = render({ game: { ...TG, description: '   ', title: '' } });
    assert.match(metaContent(html, 'property', 'og:description'), /Play this game made with RiddleVerse/);
    assert.equal(metaContent(html, 'property', 'og:title'), 'A game made on RiddleVerse');
});

test('share page: creator text is escaped everywhere (no markup or attribute breakout)', () => {
    const evil = { ...TG, title: '"><script>alert(1)</script>', description: '</title><img src=x onerror=alert(1)> & \' "quotes"' };
    const html = render({ game: evil });
    assert.ok(!/<script>alert\(1\)<\/script>/.test(html));
    assert.ok(!/<img src=x/.test(html));
    assert.ok(!/<\/title><img/.test(html));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    const scripts = [...html.matchAll(/<script\b/g)].length;
    assert.equal(scripts, 0, 'the page needs no script at all');
});

test('share page: Play now (no login), Play install link with referrer redirect, report link, no riddleverse:// dead link', () => {
    const html = render();
    assert.ok(html.includes(`href="/play/${ID}?play=1&amp;src=share&amp;utm_source=telegram"`), 'play now');
    assert.ok(html.includes(`href="/api/share/install?g=${ID}&amp;c=telegram&amp;from=page"`), 'install');
    assert.ok(html.includes(`href="/api/share/report?g=${ID}"`), 'report');
    assert.ok(!html.includes('riddleverse://'));
    assert.match(html, /no sign-up|no login|without an account/i);
    assert.ok(!/google\.com\/store/.test(html), 'the Play URL is only reached through the counting redirect');
});

test('share page: a non-ASCII title is kept, page is utf-8, mobile viewport set', () => {
    const html = render({ game: { ...TG, title: 'Jeu de mots été' } });
    assert.match(html, /<meta charset="utf-8">/i);
    assert.match(html, /name="viewport"/);
    assert.ok(html.includes('Jeu de mots été'));
});

// ---------- event rows ----------
const req = (over = {}) => ({ method: 'GET', headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/120' }, query: {}, ip: '1.2.3.4', ...over });

test('shareEventRow: aggregate, no ids/ip/ua, custom puzzle type, channel label only', () => {
    const row = shareEventRow('share_open', req({ query: { utm_source: 'telegram', src: 'share' } }));
    assert.deepEqual(row, { install_id: 'server', platform: 'web', app_version: 'server', event_type: 'share_open', puzzle_type: 'custom', channel: 'telegram' });
    assert.equal(shareEventRow('share_install_click', req({ query: { c: 'whatsapp' } })).channel, 'whatsapp');
    assert.equal(shareEventRow('share_play_started', req({ query: { utm_source: 'x y' } })).channel, 'other');
});

test('shareEventRow: crawlers, link-preview fetchers, GPC/DNT and non-GET are not counted', () => {
    for (const ua of ['WhatsApp/2.23', 'TelegramBot (like TwitterBot)', 'Slackbot-LinkExpanding', 'facebookexternalhit/1.1', 'curl/8', 'Googlebot', 'Discordbot']) {
        assert.equal(shareEventRow('share_open', req({ headers: { 'user-agent': ua } })), null, ua);
    }
    assert.equal(shareEventRow('share_open', req({ headers: { 'sec-gpc': '1', 'user-agent': 'Mozilla/5.0' } })), null);
    assert.equal(shareEventRow('share_open', req({ headers: { dnt: '1', 'user-agent': 'Mozilla/5.0' } })), null);
    assert.equal(shareEventRow('share_open', req({ headers: {} })), null);
    assert.equal(shareEventRow('share_open', req({ method: 'POST' })), null);
    assert.equal(shareEventRow('not_an_event', req()), null);
});

// ---------- router ----------
async function withApp({ env = {}, game = TG, inspection = { placeholder: false }, fail = false } = {}, fn) {
    const inserted = [];
    const client = {
        from: (table) => ({
            select: () => ({ eq: (_c, v) => ({ maybeSingle: async () => (fail ? { data: null, error: { message: 'db' } } : { data: game && v === game.id ? game : null, error: null }) }) }),
            insert: async (row) => { inserted.push([table, row]); return { error: null }; },
        }),
    };
    const app = express();
    app.use(createShareRouter({ getClient: () => client, env, inspectThumbnail: async () => inspection, limiter: { take: () => true }, log: { warn() {} } }));
    app.get('/play/:gameId', (req, res) => res.send(`game:${req.params.gameId}`));
    app.get('*', (req, res) => res.send('fallthrough'));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const ua = { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/120' };
    try { await fn(base, ua, inserted); } finally { await new Promise((r) => server.close(r)); }
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test('router: flag OFF changes nothing (the shared link still serves the game, nothing is counted)', async () => {
    await withApp({ env: {} }, async (base, ua, inserted) => {
        assert.equal(await (await fetch(`${base}/play/${ID}?src=share&utm_source=telegram`, { headers: ua })).text(), `game:${ID}`);
        assert.equal((await fetch(`${base}/api/share/install?g=${ID}&c=telegram`, { headers: ua, redirect: 'manual' })).status, 200);
        await settle();
        assert.equal(inserted.length, 0);
    });
});

test('router: flag ON, shared link (src=share) renders the share page and counts one share_open', async () => {
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' } }, async (base, ua, inserted) => {
        const res = await fetch(`${base}/play/${ID}?src=share&utm_source=telegram&utm_medium=app_share&utm_campaign=custom`, { headers: ua });
        assert.equal(res.status, 200);
        assert.match(res.headers.get('content-type'), /text\/html/);
        const body = await res.text();
        assert.match(body, /og:title/);
        await settle();
        assert.deepEqual(inserted.map(([t, r]) => [t, r.event_type, r.channel]), [['puzzle_events', 'share_open', 'telegram']]);
    });
});

test('router: flag ON, the page is still served to link-preview bots but they are not counted', async () => {
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' } }, async (base, _ua, inserted) => {
        const res = await fetch(`${base}/play/${ID}?src=share&utm_source=whatsapp`, { headers: { 'user-agent': 'WhatsApp/2.23.20' } });
        assert.match(await res.text(), /og:image/);
        await settle();
        assert.equal(inserted.length, 0);
    });
});

test('router: flag ON, a bare /play/<id> (no src=share) and the in-page Play now link still serve the game', async () => {
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' } }, async (base, ua, inserted) => {
        assert.equal(await (await fetch(`${base}/play/${ID}`, { headers: ua })).text(), `game:${ID}`);
        assert.equal(await (await fetch(`${base}/play/${ID}?platform=session&userId=u1&src=share`, { headers: ua })).text(), `game:${ID}`, 'the app fallback keeps working');
        await settle();
        assert.equal(inserted.length, 0);
        assert.equal(await (await fetch(`${base}/play/${ID}?play=1&src=share&utm_source=telegram`, { headers: ua })).text(), `game:${ID}`);
        await settle();
        assert.deepEqual(inserted.map(([, r]) => [r.event_type, r.channel]), [['share_play_started', 'telegram']]);
    });
});

test('router: flag ON, unknown game / unpublished game / database error fall through (existing behaviour)', async () => {
    const other = '9a9a9a9a-1111-4222-8333-444455556666';
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' } }, async (base, ua) => {
        assert.equal(await (await fetch(`${base}/play/${other}?src=share`, { headers: ua })).text(), `game:${other}`);
        assert.equal(await (await fetch(`${base}/play/sudoku?src=share`, { headers: ua })).text(), 'game:sudoku');
    });
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' }, game: { ...TG, status: 'draft' } }, async (base, ua) => {
        assert.equal(await (await fetch(`${base}/play/${ID}?src=share`, { headers: ua })).text(), `game:${ID}`);
    });
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' }, fail: true }, async (base, ua) => {
        assert.equal(await (await fetch(`${base}/play/${ID}?src=share`, { headers: ua })).text(), `game:${ID}`);
    });
});

test('router: install redirect counts share_install_click and sends the visitor to Play with the game id in the referrer', async () => {
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' } }, async (base, ua, inserted) => {
        const res = await fetch(`${base}/api/share/install?g=${ID}&c=telegram&from=page`, { headers: ua, redirect: 'manual' });
        assert.equal(res.status, 302);
        const loc = res.headers.get('location');
        assert.ok(loc.startsWith(PLAY_STORE_BASE));
        assert.equal(decodeURIComponent(loc.split('&referrer=')[1]), installReferrer({ gameId: ID, channel: 'telegram' }));
        await settle();
        assert.deepEqual(inserted.map(([, r]) => [r.event_type, r.channel]), [['share_install_click', 'telegram']]);
        // bad id: still goes to Play (never a dead end), no game id in the referrer, nothing invented
        const res2 = await fetch(`${base}/api/share/install?g=nope&c=telegram`, { headers: ua, redirect: 'manual' });
        assert.equal(res2.status, 302);
        assert.ok(!res2.headers.get('location').includes('utm_content'));
    });
});

test('router: report link counts share_report and shows a confirmation; mailto only when an address is configured', async () => {
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' } }, async (base, ua, inserted) => {
        const res = await fetch(`${base}/api/share/report?g=${ID}`, { headers: ua, redirect: 'manual' });
        assert.equal(res.status, 200);
        const text = await res.text();
        assert.match(text, /Thanks for letting us know/);
        // the page must not promise anything the code does not do: nothing queues, flags or reviews a reported game
        assert.doesNotMatch(text, /flagged|has been (reported|reviewed|removed)|we will (review|look|remove)|under review|received/i);
        assert.match(text, /do not review each report/);
        await settle();
        assert.deepEqual(inserted.map(([, r]) => r.event_type), ['share_report']);
    });
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true', SHARE_REPORT_EMAIL: 'reports@example.test' } }, async (base, ua) => {
        const res = await fetch(`${base}/api/share/report?g=${ID}`, { headers: ua, redirect: 'manual' });
        assert.equal(res.status, 302);
        const loc = res.headers.get('location');
        assert.ok(loc.startsWith('mailto:reports@example.test?'));
        assert.ok(loc.includes(encodeURIComponent(ID)));
    });
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true', SHARE_REPORT_EMAIL: 'bad address, other@x.test' } }, async (base, ua) => {
        assert.equal((await fetch(`${base}/api/share/report?g=${ID}`, { headers: ua, redirect: 'manual' })).status, 200, 'a malformed address is ignored');
    });
});

// ---------- end-of-game overlay ----------
const head = (over = {}) => buildGameHeadScript({ gameId: ID, userId: 'anonymous', creatorId: 'c1', mode: 'app', channel: 'other', ...over });

test('end overlay, app mode: unchanged (score post, coin Play Again, riddleverse:// links)', () => {
    const s = head({ mode: 'app' });
    assert.ok(s.startsWith('<script>'));
    assert.ok(s.includes("riddleverse://game-complete?gameId="));
    assert.ok(s.includes('&action=playAgain'));
    assert.ok(s.includes('Back to Home'));
    assert.ok(s.includes('/api/game-score/'));
    assert.ok(!s.includes('/api/share/install'));
});

test('end overlay, web mode: no dead riddleverse:// link, play another, create your own with the Play link, report', () => {
    const s = head({ mode: 'web', channel: 'telegram' });
    assert.ok(s.includes('/api/game-score/'), 'score still submitted');
    assert.ok(!s.includes('riddleverse://'), 'no custom-scheme link a non-user cannot open');
    assert.ok(s.includes('location.reload()') || s.includes('location.href'), 'play again');
    assert.ok(s.includes('href="/play"'), 'play another: the free web catalogue');
    assert.ok(s.includes(`/api/share/install?g=${ID}&c=telegram&from=end`), 'create your own -> install link with referrer');
    assert.ok(s.includes(`/api/share/report?g=${ID}`));
    assert.ok(s.includes('Create your own'));
    assert.ok(!s.includes('10</span>'), 'no coin price on the web');
});

test('router: a report link with no valid game id counts nothing and says so (not a confirmation)', async () => {
    await withApp({ env: { SHARE_PAGE_ENABLED: 'true' } }, async (base, ua, inserted) => {
        for (const q of ['', '?g=nope', `?g=${ID}x`]) {
            const res = await fetch(`${base}/api/share/report${q}`, { headers: ua, redirect: 'manual' });
            assert.equal(res.status, 400, q);
            const text = await res.text();
            assert.match(text, /nothing was reported/);
            assert.doesNotMatch(text, /Thanks|flagged|received/);
        }
        await settle();
        assert.deepEqual(inserted, []);
    });
    assert.ok(reportPage().includes('Thanks for letting us know') && reportInvalidPage().includes('nothing was reported'));
});

test('end overlay: values reach the script only as escaped JS literals', () => {
    const s = head({ mode: 'web', userId: '</script><script>alert(1)</script>', channel: 'telegram' });
    assert.ok(!s.includes('</script><script>alert(1)'));
});

// ---------- wiring (server.js cannot be imported in unit tests: it boots the whole backend) ----------
test('server.js: the share router is mounted after the /play pages and before the game assets and game routes; the overlay comes from the module', () => {
    const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
    const pages = src.indexOf('app.use(createPlayPagesRouter(');
    const share = src.indexOf('app.use(createShareRouter(');
    const assets = src.indexOf("app.get('/play/:gameId/*'");
    const game = src.indexOf("app.get('/play/:gameId', async");
    assert.ok(pages > 0 && share > pages && assets > share && game > assets, `order ${pages} ${share} ${assets} ${game}`);
    assert.match(src, /buildGameHeadScript\(\{ gameId, userId, creatorId, mode: overlayMode/);
    assert.match(src, /gameEndCtaEnabled\(\) && req\.query\.platform !== 'session' \? 'web' : 'app'/);
    assert.ok(!src.includes('riddleverse://game-complete'), 'the overlay text lives in services/gameEndOverlay.js');
});
