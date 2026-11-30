// Share page for a created game (/play/<game id>?src=share): title, description, thumbnail, Open Graph / Twitter tags so chat apps
// show a preview card, a no-login "Play now", a counted Play install link that carries the game id as the Play referrer, and a
// report link. Everything here is OFF unless SHARE_PAGE_ENABLED=true (the end-of-game call to action has its own flag,
// GAME_END_CTA_ENABLED); with both off the shared link serves the game exactly as before.
//
// Events (puzzle_events, aggregate only: install_id 'server', no ids, no ip, no user agent, a short channel label):
//   share_open           the share page was opened            (server, bots and GPC/DNT not counted)
//   share_play_started   Play now was tapped                  (server, on the game request that follows)
//   share_install_click  the Play install link was tapped     (server redirect, so it counts without JavaScript)
//   share_report         the report link was tapped           (server)
//   share_sent           the app opened the share sheet       (app, existing)
// This page only BUILDS the Play link (and counts the click on its own redirect). Reading the referrer back on the phone and
// reporting the one `install_referrer` event is the install-referrer reader's job, with one label scheme for every producer:
// docs/install-referrer.md. Nothing in this file produces or accepts an `install_referrer` event.
// share_open is the existing event name for "a shared link was opened"; it is reused so the existing share funnel keeps working.
import express from 'express';
import { escapeHtml, SITE_ORIGIN, PLAY_STORE_BASE, OG_IMAGE_PATH } from './playPages.js';
import { BOT_UA, CHANNEL_RE } from './pageHits.js';

const FLAG_ON = /^(true|1|on)$/i;
export const sharePageEnabled = (env = process.env) => FLAG_ON.test(String(env?.SHARE_PAGE_ENABLED ?? '').trim());
export const gameEndCtaEnabled = (env = process.env) => FLAG_ON.test(String(env?.GAME_END_CTA_ENABLED ?? '').trim());

const GAME_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isGameId = (v) => typeof v === 'string' && GAME_ID_RE.test(v);

/** The share channel label from a request's utm_source ("telegram", "whatsapp", ...), "other" when missing or malformed. */
export function shareChannel(q) {
    const v = q?.utm_source;
    if (typeof v !== 'string') return 'other';
    const l = v.toLowerCase();
    return CHANNEL_RE.test(l) ? l : 'other';
}

// ---------- links ----------
/** The public link people share for a created game. Same shape as the app's ShareLinks.playUrl. Null for a bad id. */
export function gameShareUrl(gameId, { channel = 'other', medium = 'app_share' } = {}) {
    if (!isGameId(gameId)) return null;
    const ch = shareChannel({ utm_source: channel });
    const med = typeof medium === 'string' && CHANNEL_RE.test(medium) ? medium : 'app_share';
    return `${SITE_ORIGIN}/play/${gameId}?src=share&utm_source=${ch}&utm_medium=${med}&utm_campaign=custom`;
}

/** The in-page Play now link (relative). Opens the game itself, no login. */
export function gamePlayNowUrl(gameId, channel = 'other') {
    if (!isGameId(gameId)) return null;
    return `/play/${gameId}?play=1&src=share&utm_source=${shareChannel({ utm_source: channel })}`;
}

const INSTALL_PLACEMENTS = new Set(['page', 'end']);
/** The counting redirect to Google Play (relative). from = where the tap happened: page or end (end-of-game overlay). */
export function installRedirectPath(gameId, channel = 'other', from = 'page') {
    if (!isGameId(gameId)) return null;
    return `/api/share/install?g=${gameId}&c=${shareChannel({ utm_source: channel })}&from=${INSTALL_PLACEMENTS.has(from) ? from : 'page'}`;
}

export function reportRedirectPath(gameId) {
    return isGameId(gameId) ? `/api/share/report?g=${gameId}` : null;
}

// ---------- Play install referrer (the link side only) ----------
// The reader labels this string `share` (utm_source=rv_share) and drops the channel and the game id; see docs/install-referrer.md.
// web/backend/test/fixtures/install-referrer-labels.json holds the exact strings, and sharePage.test.js fails if this builder drifts from them.
export const REFERRER_SOURCE = 'rv_share';

/** The string Google Play hands back to the app after install (Install Referrer API): UTM-style, game id included when valid. */
export function installReferrer({ gameId, channel = 'other' } = {}) {
    const ch = shareChannel({ utm_source: channel });
    const base = `utm_source=${REFERRER_SOURCE}&utm_medium=${ch}&utm_campaign=custom_game`;
    return isGameId(gameId) ? `${base}&utm_content=${gameId}` : base;
}

/** Google Play listing URL with the referrer attached (the value is URL-encoded once, as Play requires). */
export function playStoreGameUrl({ gameId, channel = 'other' } = {}) {
    return `${PLAY_STORE_BASE}&referrer=${encodeURIComponent(installReferrer({ gameId, channel }))}`;
}

// ---------- thumbnails ----------
// 98 of the 174 stored thumbnails (the 2026-04-01 backfill) are one byte-identical 9,266-byte JPEG: not a screenshot of the game
// (studied from storage metadata only, no image was fetched or viewed; it is probably a blank or error capture). Identified by
// storage ETag (the MD5 of the file) and size. A game with this file gets the generic preview instead.
export const PLACEHOLDER_THUMBNAIL = Object.freeze({ size: 9266, etag: 'a466fb8d7d8be6a38213744e02441c71' });
const normEtag = (e) => String(e ?? '').replace(/^W\//, '').replace(/"/g, '').trim().toLowerCase();

export function isPlaceholderThumbnail(info) {
    if (!info || typeof info !== 'object') return false;
    if (info.etag) return normEtag(info.etag) === PLACEHOLDER_THUMBNAIL.etag;
    return info.size === PLACEHOLDER_THUMBNAIL.size;
}

export const FALLBACK_OG_IMAGE = OG_IMAGE_PATH;
const THUMB_PATH = '/storage/v1/object/public/game-bundles/thumbnails/';

/** The image for the preview card: the stored thumbnail only when it is known to be a real screenshot. */
export function chooseOgImage({ thumbnailUrl, inspection } = {}) {
    const ok = typeof thumbnailUrl === 'string' && /^https:\/\//i.test(thumbnailUrl) && inspection && inspection.placeholder === false;
    if (ok) return { kind: 'thumbnail', url: thumbnailUrl, width: 390, height: 700 };
    return { kind: 'fallback', url: FALLBACK_OG_IMAGE, width: 1024, height: 500 };
}

/**
 * Looks at a stored thumbnail with one HEAD request (size + ETag only, the image is never downloaded) and remembers the answer.
 * Only https URLs under the project's own storage thumbnails path are requested. Never throws: { placeholder: null } = unknown.
 */
export function createThumbnailInspector({ fetchImpl = globalThis.fetch, now = Date.now, ttlMs = 6 * 3600e3, allowedHost = hostOf(process.env.SUPABASE_URL), timeoutMs = 1500, maxEntries = 500 } = {}) {
    const cache = new Map();
    return async function inspect(url) {
        let u;
        try { u = new URL(url); } catch { return { placeholder: null }; }
        if (u.protocol !== 'https:' || !allowedHost || u.host !== allowedHost || !u.pathname.startsWith(THUMB_PATH)) return { placeholder: null };
        const hit = cache.get(url);
        if (hit && now() - hit.at < hit.ttl) return hit.value;
        let value = { placeholder: null };
        let ttl = Math.min(ttlMs, 5 * 60e3);
        try {
            const res = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) });
            if (res?.ok) {
                const len = Number.parseInt(res.headers.get('content-length') ?? '', 10);
                const size = Number.isFinite(len) ? len : undefined;
                const etag = res.headers.get('etag') || undefined;
                if (size !== undefined || etag) {
                    const info = { size, etag };
                    value = isPlaceholderThumbnail(info)
                        ? { placeholder: true, size, etag }
                        : { placeholder: false, size, etag };
                    ttl = ttlMs;
                }
            }
        } catch { /* unknown: the generic preview is used */ }
        if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
        cache.set(url, { at: now(), ttl, value });
        return value;
    };
}

function hostOf(url) {
    try { return url ? new URL(url).host : ''; } catch { return ''; }
}

// ---------- page ----------
// Bidirectional-text controls (LRM, RLM, ALM, embeddings/overrides U+202A-202E, isolates U+2066-2069) are removed from creator text:
// one RLO in a title would reverse the rest of the line in the page, the og:title and the chat card. dir="auto" on the page handles
// genuine right-to-left titles without them.
const BIDI_CONTROLS = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;
export function cleanDescription(raw, max = 200) {
    const s = String(raw ?? '').replace(BIDI_CONTROLS, '').replace(/[\u0000-\u001f\u007f]+/g, (m) => (/[\t\n\r]/.test(m) ? ' ' : '')).replace(/\s+/g, ' ').trim();
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trim();
}

const GENERIC_DESCRIPTION = 'Play this game made with RiddleVerse. Free in your browser, no sign-up.';
const GENERIC_TITLE = 'A game made on RiddleVerse';

/** The full HTML of the share page. No scripts: it works in any in-app browser and cannot run creator-supplied markup. */
export function renderSharePage({ game, channel = 'other', inspection = null, reportEmailConfigured = false } = {}) {
    const id = game?.id;
    const ch = shareChannel({ utm_source: channel });
    const rawTitle = cleanDescription(game?.title, 80);
    const title = rawTitle || GENERIC_TITLE;
    const description = cleanDescription(game?.description, 200) || GENERIC_DESCRIPTION;
    const img = chooseOgImage({ thumbnailUrl: game?.initial_screenshot_url, inspection });
    const imgAbs = img.url.startsWith('http') ? img.url : `${SITE_ORIGIN}${img.url}`;
    const pageUrl = `${SITE_ORIGIN}/play/${id}?src=share`;
    const ogTitle = rawTitle ? `${rawTitle} on RiddleVerse` : GENERIC_TITLE;
    const docTitle = rawTitle ? `${rawTitle} | RiddleVerse` : `${GENERIC_TITLE} | RiddleVerse`;
    const card = img.kind === 'thumbnail' ? 'summary' : 'summary_large_image';
    const e = escapeHtml;

    const hero = img.kind === 'thumbnail'
        ? `<img class="shot" src="${e(img.url)}" width="${img.width}" height="${img.height}" alt="">`
        : `<div class="shot gen" aria-hidden="true"><span>${e([...title][0] || 'R').toUpperCase()}</span></div>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(docTitle)}</title>
<meta name="description" content="${e(description)}">
<meta name="robots" content="noindex, nofollow">
<meta property="og:type" content="website">
<meta property="og:site_name" content="RiddleVerse">
<meta property="og:title" content="${e(ogTitle)}">
<meta property="og:description" content="${e(description)}">
<meta property="og:url" content="${e(pageUrl)}">
<meta property="og:image" content="${e(imgAbs)}">
<meta property="og:image:width" content="${img.width}">
<meta property="og:image:height" content="${img.height}">
<meta name="twitter:card" content="${card}">
<meta name="twitter:title" content="${e(ogTitle)}">
<meta name="twitter:description" content="${e(description)}">
<meta name="twitter:image" content="${e(imgAbs)}">
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:#1a1a2e;color:#fff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.45;display:flex;justify-content:center}
main{width:100%;max-width:26rem;padding:1.5rem 1.25rem 2rem;text-align:center}
.shot{display:block;margin:0 auto 1.25rem;width:100%;max-width:15rem;max-height:17rem;object-fit:cover;border-radius:1rem;background:#24244a}
.gen{display:flex;align-items:center;justify-content:center;height:9rem;background:linear-gradient(135deg,#6c63ff,#2a2a5a)}
.gen span{font-size:3.5rem;font-weight:800;opacity:.9}
h1{font-size:1.5rem;margin:0 0 .5rem;overflow-wrap:anywhere}
p.desc{margin:0 0 1.5rem;color:rgba(255,255,255,.75);overflow-wrap:anywhere}
a.btn{display:block;padding:.95rem 1rem;border-radius:.9rem;font-weight:600;font-size:1.05rem;text-decoration:none;color:#fff;margin-bottom:.7rem}
a.play{background:#6c63ff;box-shadow:0 4px 16px rgba(108,99,255,.4)}
a.get{background:rgba(255,255,255,.12)}
.note{color:rgba(255,255,255,.55);font-size:.85rem;margin:.25rem 0 1.5rem}
a.report{display:inline-block;color:rgba(255,255,255,.75);font-size:.9rem;padding:.6rem .8rem}
</style>
</head>
<body>
<main>
${hero}
<h1 dir="auto">${e(title)}</h1>
<p class="desc" dir="auto">${e(description)}</p>
<a class="btn play" href="${e(gamePlayNowUrl(id, ch))}">Play now</a>
<p class="note">Free in your browser. No sign-up needed.</p>
<a class="btn get" href="${e(installRedirectPath(id, ch, 'page'))}">Get RiddleVerse on Google Play</a>
<p class="note">Make a game of your own in the app.</p>
<a class="report" href="${e(reportRedirectPath(id))}">Report this game</a>
</main>
</body>
</html>
`;
}

// ---------- events ----------
const SHARE_EVENT_TYPES = new Set(['share_open', 'share_play_started', 'share_install_click', 'share_report']);

/** The puzzle_events row for a share event, or null when nothing should be counted (bots, preview fetchers, GPC/DNT, non-GET). */
export function shareEventRow(type, req) {
    if (!SHARE_EVENT_TYPES.has(type)) return null;
    const h = req?.headers || {};
    if (req?.method && req.method !== 'GET') return null;
    if (h['sec-gpc'] === '1' || h['dnt'] === '1') return null;
    if (!h['user-agent'] || BOT_UA.test(String(h['user-agent']))) return null;
    const q = req.query || {};
    return {
        install_id: 'server', platform: 'web', app_version: 'server',
        event_type: type, puzzle_type: 'custom',
        channel: shareChannel({ utm_source: q.utm_source ?? q.c }),
    };
}

function createShareRecorder({ getClient, limiter, log }) {
    return function record(type, req) {
        try {
            const row = shareEventRow(type, req);
            if (!row) return;
            if (limiter && !limiter.take(`share:${req.ip || 'x'}`, 1, 30, 60e3)) return;
            Promise.resolve().then(async () => {
                const c = getClient();
                if (!c) return;
                let { error } = await c.from('puzzle_events').insert(row);
                if (error && /channel/i.test(error.message || '')) {
                    const { channel, ...rest } = row;
                    ({ error } = await c.from('puzzle_events').insert(rest));
                }
                if (error) log?.warn?.('[share-event] insert failed:', error.message);
            }).catch((e) => log?.warn?.('[share-event] failed:', e?.message));
        } catch { /* counting must never break a page */ }
    };
}

// ---------- router ----------
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
const noStore = (res) => res.set('Cache-Control', 'no-store');

// What a report actually does: one counted row in puzzle_events when it passes the bot, GPC/DNT and rate-limit checks, and a prefilled
// email only when SHARE_REPORT_EMAIL is set. Nothing queues it, flags the game or hides it, so this text promises none of that.
// Wording is the owner's to approve before SHARE_PAGE_ENABLED is turned on (docs/share-loop.md).
const REPORT_STYLE = 'margin:0;background:#1a1a2e;color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center';
const reportShell = (title, heading, text) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title} | RiddleVerse</title></head>
<body style="${REPORT_STYLE}"><main style="max-width:24rem;padding:1.5rem"><h1 style="font-size:1.4rem">${heading}</h1><p>${text}</p><p><a style="color:#fff" href="/play">Play other free games</a></p></main></body></html>
`;
export const reportPage = () => reportShell('Thanks for letting us know', 'Thanks for letting us know',
    'We do not review each report individually and we cannot reply to it.');
export const reportInvalidPage = () => reportShell('Report link not valid', 'That report link is not valid',
    'We could not tell which game you meant, so nothing was reported.');

/**
 * Express router. deps are injectable for tests: getClient (Supabase), env, inspectThumbnail, limiter, log.
 * Everything calls next() when SHARE_PAGE_ENABLED is not true, so with the flag off the existing /play/<id> game route answers.
 */
export function createShareRouter({ getClient, env = process.env, inspectThumbnail = createThumbnailInspector(), limiter = null, log = console } = {}) {
    const router = express.Router();
    const record = createShareRecorder({ getClient, limiter, log });

    router.get('/play/:gameId', async (req, res, next) => {
        try {
            if (!sharePageEnabled(env)) return next();
            const { gameId } = req.params;
            const q = req.query || {};
            if (!isGameId(gameId) || q.src !== 'share' || q.platform === 'session') return next();
            if (q.play === '1') { record('share_play_started', req); return next(); }

            const client = getClient();
            if (!client) return next();
            const { data: game, error } = await client.from('custom_games')
                .select('id,title,description,initial_screenshot_url,status').eq('id', gameId).maybeSingle();
            if (error || !game || (game.status && game.status !== 'published')) return next();

            const inspection = game.initial_screenshot_url ? await inspectThumbnail(game.initial_screenshot_url) : { placeholder: null };
            record('share_open', req);
            res.set('Content-Type', 'text/html; charset=utf-8');
            res.set('Cache-Control', 'public, max-age=60');
            res.set('X-Robots-Tag', 'noindex');
            res.send(renderSharePage({ game, channel: shareChannel(q), inspection }));
        } catch (e) {
            log?.warn?.('[share-page] failed:', e?.message);
            next();
        }
    });

    router.get('/api/share/install', (req, res, next) => {
        if (!sharePageEnabled(env)) return next();
        const q = req.query || {};
        const gameId = isGameId(q.g) ? q.g : null;
        if (gameId) record('share_install_click', req);
        noStore(res);
        res.redirect(302, playStoreGameUrl({ gameId, channel: typeof q.c === 'string' ? q.c.toLowerCase() : 'other' }));
    });

    router.get('/api/share/report', (req, res, next) => {
        if (!sharePageEnabled(env)) return next();
        const gameId = req.query?.g;
        noStore(res);
        if (!isGameId(gameId)) return res.status(400).type('html').send(reportInvalidPage());
        record('share_report', req);
        const to = String(env?.SHARE_REPORT_EMAIL ?? '').trim();
        if (EMAIL_RE.test(to)) {
            const subject = encodeURIComponent('Report a RiddleVerse game');
            const body = encodeURIComponent(`Game: ${gameId}\nWhat is wrong with it:\n`);
            return res.redirect(302, `mailto:${to}?subject=${subject}&body=${body}`);
        }
        res.status(200).type('html').send(reportPage());
    });

    return router;
}
