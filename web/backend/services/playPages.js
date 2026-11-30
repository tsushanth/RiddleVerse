// Public, no-login /play pages: per-route <head> meta injected into the SPA's index.html, plus
// robots.txt and sitemap.xml. The React app renders the actual game; this module only makes sure
// crawlers and link previews see a unique title/description/canonical/JSON-LD and some real text.
// Pure functions (no I/O except loading the catalog) so they are unit tested without a server.
import express from 'express';
import fs from 'fs';
import path from 'path';
import { loadCatalog } from './playCatalog.js';

export const SITE_ORIGIN = 'https://puzzleverseai.com';
export const PLAY_STORE_BASE = 'https://play.google.com/store/apps/details?id=com.kreativekoala.riddleverse';
export const OG_IMAGE_PATH = '/og/riddleverse-feature.jpg';
const SITE_NAME = 'RiddleVerse';

export { loadCatalog };

export function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** JSON for an inline <script type="application/ld+json">: "<" is escaped so "</script>" cannot appear. */
export function safeJsonLd(obj) {
    return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** PLAY_SEO_V2 switches on the second round of /play SEO and measurement changes. Off unless exactly "1". Read per request. */
export function playSeoV2Enabled(env = process.env) {
    return env.PLAY_SEO_V2 === '1';
}

/**
 * Google Play link with UTM tags. campaign = game slug, or "index" for the /play page.
 * opts.referrer adds Google's `referrer` parameter (the same utm tags, URL-encoded), which Play hands to the app's install
 * referrer on first launch and which its campaign link builder documents; the plain utm tags stay for existing reports.
 */
export function playStoreUrl(campaign, opts = {}) {
    const c = encodeURIComponent(campaign || 'index');
    const base = `${PLAY_STORE_BASE}&utm_source=web&utm_medium=play_page&utm_campaign=${c}`;
    if (!opts.referrer) return base;
    return `${base}&referrer=${encodeURIComponent(`utm_source=web&utm_medium=play_page&utm_campaign=${campaign || 'index'}`)}`;
}

const canonicalFor = (p) => `${SITE_ORIGIN}${p}`;

function metaForGame(game, catalog, v2 = false) {
    const urlPath = `/play/${game.slug}`;
    const title = `Play ${game.name} Online Free, No Sign-Up | ${SITE_NAME}`;
    const description = `${game.summary} Free in your browser, no sign-up.`;
    const jsonLd = [
        {
            '@context': 'https://schema.org',
            '@type': 'VideoGame',
            name: game.name,
            description: game.description,
            url: canonicalFor(urlPath),
            genre: 'Puzzle',
            playMode: 'SinglePlayer',
            gamePlatform: ['Web browser', 'Android'],
            applicationCategory: 'Game',
            inLanguage: 'en',
            isAccessibleForFree: true,
            image: `${SITE_ORIGIN}${OG_IMAGE_PATH}`,
            publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_ORIGIN },
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
            sameAs: [PLAY_STORE_BASE],
        },
        breadcrumb([['Play', '/play'], [game.name, urlPath]]),
    ];
    if (v2 && game.exampleQuestion) jsonLd.push(questionNode(game));
    return {
        kind: 'game', slug: game.slug, path: urlPath, title, description,
        canonical: canonicalFor(urlPath), jsonLd,
        bodyHtml: gameBodyHtml(game, catalog, v2),
        ...(v2 ? { v2: true } : {}),
    };
}

function metaForIndex(catalog, v2 = false) {
    const n = catalog.games.length;
    const title = `Free Online Puzzle Games, No Sign-Up | ${SITE_NAME}`;
    const description = `Play ${n} free puzzle games in your browser with no account: Sudoku, word games, classic casual puzzles and spatial brain teasers.`;
    const jsonLd = [
        {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: `Free online puzzle games | ${SITE_NAME}`,
            description,
            url: canonicalFor('/play'),
            mainEntity: {
                '@type': 'ItemList',
                numberOfItems: n,
                itemListElement: catalog.games.map((g, i) => ({
                    '@type': 'ListItem', position: i + 1, name: g.name, url: canonicalFor(`/play/${g.slug}`),
                })),
            },
        },
        breadcrumb([['Play', '/play']]),
    ];
    return {
        kind: 'index', slug: null, path: '/play', title, description,
        canonical: canonicalFor('/play'), jsonLd,
        bodyHtml: indexBodyHtml(catalog, v2),
        ...(v2 ? { v2: true } : {}),
    };
}

// web/daily-page: /play/daily is not a catalog game (the slug "daily" is reserved), so it has its own meta.
const NOINDEX = 'noindex, nofollow';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex, nofollow"><title>Page not found | RiddleVerse</title></head>'
    + '<body style="background:#4c1d95;color:#fff;font-family:system-ui,sans-serif;text-align:center;padding:4rem 1rem">'
    + '<h1>Page not found</h1><p>There is no game at this address.</p>'
    + '<p><a style="color:#fff" href="/play">Browse all free puzzle games</a></p></body></html>';
export const DAILY_PATH = '/play/daily';
function metaForDaily(v2 = false) {
    const title = `Daily Puzzle: One Free Puzzle a Day, No Sign-Up | ${SITE_NAME}`;
    const description = 'A new free puzzle every day, the same for everyone. Solve it in your browser with no account, keep a streak and share your time without spoilers.';
    const jsonLd = [
        {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            name: `Daily puzzle | ${SITE_NAME}`,
            description,
            url: canonicalFor(DAILY_PATH),
            inLanguage: 'en',
            isAccessibleForFree: true,
            publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_ORIGIN },
        },
        breadcrumb([['Play', '/play'], ['Daily', DAILY_PATH]]),
    ];
    const bodyHtml = `<main style="${BODY_STYLE}">`
        + `<h1>Daily puzzle</h1>`
        + `<p>One free puzzle a day, the same game for everyone, switching at midnight UTC. Solve it to extend your streak and share your time without spoilers. No account needed.</p>`
        + (v2 ? DAILY_V2_HTML : '')
        + `<p><a style="${LINK_STYLE}" href="/play">Browse all free puzzle games</a></p>`
        + `<p><a style="${LINK_STYLE}" href="${escapeHtml(playStoreUrl('daily', { referrer: v2 }))}">Get the app on Google Play</a></p>`
        + `</main>`;
    return { kind: 'daily', slug: null, path: DAILY_PATH, title, description, canonical: canonicalFor(DAILY_PATH), jsonLd, bodyHtml, ...(v2 ? { v2: true } : {}) };
}

function breadcrumb(items) {
    return {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
            { '@type': 'ListItem', position: 1, name: SITE_NAME, item: SITE_ORIGIN },
            ...items.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 2, name, item: canonicalFor(p) })),
        ],
    };
}

/** schema.org Question for the one riddle shown as the visible example (only games with exampleQuestion + exampleAnswer). */
function questionNode(game) {
    return {
        '@context': 'https://schema.org',
        '@type': 'Question',
        name: game.exampleQuestion,
        acceptedAnswer: { '@type': 'Answer', text: game.exampleAnswer },
    };
}

const BODY_STYLE = 'max-width:42rem;margin:0 auto;padding:1.5rem;color:#fff;font-family:Inter,system-ui,sans-serif;line-height:1.5';
const LINK_STYLE = 'color:#fff;text-decoration:underline';
const DAILY_V2_HTML = '<h2>How the daily puzzle works</h2>'
    + '<p>Each day has one puzzle. Everyone who plays on this website on the same day gets the same game and the same day number, and the game rotates through a fixed set of puzzles at one level. When you solve it you see your time and how many tries it took, and your streak grows for each day in a row.</p>'
    + '<p>The board is built in your browser. The Riddleverse app has its own daily puzzle, which can be a different game or a different board on the same day, so a time from this website cannot be compared with a time from the app.</p>'
    + '<p>The share card shows the game, the day number and your time, never the answer, so you can send it to a friend without spoiling anything.</p>';

// Text shown to crawlers (and to people for a moment before the React app mounts and replaces it).
function gameBodyHtml(game, catalog, v2 = false) {
    const steps = game.howToPlay.map((s) => `<li>${escapeHtml(s)}</li>`).join('');
    const others = catalog.games.filter((g) => g.slug !== game.slug)
        .map((g) => `<a style="${LINK_STYLE}" href="/play/${escapeHtml(g.slug)}">${escapeHtml(g.name)}</a>`).join(' &middot; ');
    return `<main style="${BODY_STYLE}">`
        + `<h1>Play ${escapeHtml(game.name)} online, free</h1>`
        + `<p>${escapeHtml(game.description)}</p>`
        + `<h2>How to play ${escapeHtml(game.name)}</h2><ol>${steps}</ol>`
        + (v2 && game.example ? `<h2>A quick example of ${escapeHtml(game.name)}</h2><p>${escapeHtml(game.example)}</p>` : '')
        + `<p><strong>Tip:</strong> ${escapeHtml(game.tip)}</p>`
        + `<p><a style="${LINK_STYLE}" href="${escapeHtml(playStoreUrl(game.slug, { referrer: v2 }))}">Get the app on Google Play</a></p>`
        + `<h2>More free puzzle games</h2><p>${others}</p>`
        + `</main>`;
}

function indexBodyHtml(catalog, v2 = false) {
    const byCat = catalog.categories.map((c) => {
        const items = catalog.games.filter((g) => g.category === c.id)
            .map((g) => `<li><a style="${LINK_STYLE}" href="/play/${escapeHtml(g.slug)}">${escapeHtml(g.name)}</a>: ${escapeHtml(g.summary)}</li>`).join('');
        return `<h2>${escapeHtml(c.name)}</h2><ul>${items}</ul>`;
    }).join('');
    return `<main style="${BODY_STYLE}">`
        + `<h1>Free online puzzle games</h1>`
        + `<p>Pick a game and start playing right away. No account, no download, no sign-up.</p>`
        + byCat
        + `<p><a style="${LINK_STYLE}" href="${escapeHtml(playStoreUrl('index', { referrer: v2 }))}">Get the app on Google Play</a></p>`
        + `</main>`;
}

/**
 * Resolve a request path to page meta, or null when this module does not own the path.
 * Accepts a trailing slash. Slug lookup is exact; the router handles case-folding redirects.
 */
export function resolvePlayPage(reqPath, catalog, opts = {}) {
    const v2 = opts.v2 === true;
    const p = reqPath.length > 1 ? reqPath.replace(/\/+$/, '') : reqPath;
    if (p === '/play') return metaForIndex(catalog, v2);
    const m = /^\/play\/([^/]+)$/.exec(p);
    if (!m) return null;
    if (m[1] === 'daily') return metaForDaily(v2); // web/daily-page
    const game = catalog.games.find((g) => g.slug === m[1]);
    return game ? metaForGame(game, catalog, v2) : null;
}

/** Inject meta into the built index.html. Replacers are functions so "$&" etc. in copy stay literal. */
export function injectMeta(template, meta) {
    const t = escapeHtml(meta.title);
    const d = escapeHtml(meta.description);
    const img = `${SITE_ORIGIN}${OG_IMAGE_PATH}`;
    const extra = [
        `<link rel="canonical" href="${escapeHtml(meta.canonical)}" />`,
        `<meta name="robots" content="index, follow, max-image-preview:large" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:site_name" content="${SITE_NAME}" />`,
        `<meta property="og:title" content="${t}" />`,
        `<meta property="og:description" content="${d}" />`,
        `<meta property="og:url" content="${escapeHtml(meta.canonical)}" />`,
        `<meta property="og:image" content="${img}" />`,
        `<meta property="og:image:width" content="1024" />`,
        `<meta property="og:image:height" content="500" />`,
        `<meta name="twitter:card" content="summary_large_image" />`,
        `<meta name="twitter:title" content="${t}" />`,
        `<meta name="twitter:description" content="${d}" />`,
        `<meta name="twitter:image" content="${img}" />`,
        ...(meta.v2 ? ['<meta name="rv-play-seo" content="2" />'] : []),
        ...meta.jsonLd.map((o) => `<script type="application/ld+json">${safeJsonLd(o)}</script>`),
    ].join('\n    ');

    let html = template;
    html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${t}</title>`);
    html = html.replace(/<meta\s+name=["']description["'][^>]*>/i, () => `<meta name="description" content="${d}" />`);
    html = html.replace(/<\/head>/i, () => `    ${extra}\n  </head>`);
    html = html.replace(/<div id="root"><\/div>/i, () => `<div id="root">${meta.bodyHtml}</div>`);
    return html;
}

export function buildSitemap(catalog, origin = SITE_ORIGIN) {
    const urls = ['/play', DAILY_PATH /* web/daily-page */, ...catalog.games.map((g) => `/play/${g.slug}`)];
    const body = urls.map((u) => `  <url><loc>${escapeHtml(origin + u)}</loc></url>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function buildRobots(origin = SITE_ORIGIN) {
    return [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /auth/',
        'Disallow: /admin',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
    ].join('\n');
}

/**
 * Express router. deps are injectable for tests:
 *   getTemplate(): Promise<string> (built index.html), catalog.
 * Anything it does not own calls next(), so the existing /play/:gameId custom-game routes and the
 * /play?session_id=... SPA route keep working unchanged.
 */
export function createPlayPagesRouter(deps = {}) {
    const catalog = deps.catalog || loadCatalog();
    let cached = null;
    const getTemplate = deps.getTemplate || (async () => {
        if (!cached) cached = await fs.promises.readFile(path.join(path.resolve(), 'public', 'index.html'), 'utf8');
        return cached;
    });
    const router = express.Router();

    router.get('/robots.txt', (req, res) => {
        res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(buildRobots());
    });
    router.get('/sitemap.xml', (req, res) => {
        res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(buildSitemap(catalog));
    });

    const v2On = () => (typeof deps.v2 === 'boolean' ? deps.v2 : playSeoV2Enabled());

    router.get(['/play', '/play/:slug'], async (req, res, next) => {
        try {
            const v2 = v2On();
            // /play?session_id=... is the host-controlled AI game session wrapper, not a landing page.
            if (req.path.replace(/\/+$/, '') === '/play' && req.query.session_id !== undefined) {
                if (v2) res.set('X-Robots-Tag', NOINDEX);
                return next();
            }

            const slug = req.params.slug;
            if (slug && slug !== slug.toLowerCase() && (slug.toLowerCase() === 'daily' || catalog.games.some((g) => g.slug === slug.toLowerCase()))) { // web/daily-page: 'daily'
                return res.redirect(301, `/play/${slug.toLowerCase()}`);
            }
            const meta = resolvePlayPage(req.path, catalog, { v2 });
            if (!meta) {
                if (v2 && slug) {
                    // Not a catalog page. A custom game (its id is a UUID) is a thin, per-user page: keep it out of search results.
                    // Anything else cannot be a game, so answer 404 here without a database lookup.
                    res.set('X-Robots-Tag', NOINDEX);
                    if (!UUID_RE.test(slug)) return res.status(404).type('text/html; charset=utf-8').send(NOT_FOUND_HTML);
                }
                return next();
            }
            if (deps.onHit) deps.onHit(req, meta); // server-side page-open counting (services/pageHits.js); never throws

            const html = injectMeta(await getTemplate(), meta);
            res.set('Content-Type', 'text/html; charset=utf-8');
            res.set('Cache-Control', 'public, max-age=300');
            res.send(html);
        } catch (e) {
            next(e);
        }
    });
    return router;
}
