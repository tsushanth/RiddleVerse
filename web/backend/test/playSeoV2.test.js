// Public /play SEO v2 (flag PLAY_SEO_V2, default OFF): example puzzle copy, Play link referrer, noindex for pages that are not
// catalog pages, a cheap 404 for unknown slugs, and a structural check of every JSON-LD block and the sitemap.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { readFileSync } from 'fs';
import express from 'express';
import { DOMParser } from '@xmldom/xmldom';
import {
    loadCatalog, resolvePlayPage, injectMeta, buildSitemap, createPlayPagesRouter, playStoreUrl, escapeHtml,
    playSeoV2Enabled, SITE_ORIGIN, PLAY_STORE_BASE, DAILY_PATH,
} from '../services/playPages.js';
import { playStoreUrl as frontendPlayStoreUrl } from '../../frontend/src/utils/playLinks.js';

const catalog = loadCatalog();
const TEMPLATE = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="description" content="x" /><title>x</title></head><body><div id="root"></div></body></html>';
const allPaths = ['/play', DAILY_PATH, ...catalog.games.map((g) => `/play/${g.slug}`)];
const pages = (opts) => allPaths.map((p) => resolvePlayPage(p, catalog, opts));

// ---- flag ----
test('flag: off unless PLAY_SEO_V2 is exactly "1"', () => {
    assert.equal(playSeoV2Enabled({}), false);
    assert.equal(playSeoV2Enabled({ PLAY_SEO_V2: '' }), false);
    assert.equal(playSeoV2Enabled({ PLAY_SEO_V2: 'true' }), false);
    assert.equal(playSeoV2Enabled({ PLAY_SEO_V2: '0' }), false);
    assert.equal(playSeoV2Enabled({ PLAY_SEO_V2: '1' }), true);
});

test('flag off: output is identical to the current behaviour (no example, no referrer, no marker, no Question)', () => {
    for (const [i, m] of pages().entries()) {
        const off = resolvePlayPage(allPaths[i], catalog, { v2: false });
        assert.deepEqual(m, off);
        assert.ok(!m.bodyHtml.includes('referrer='), allPaths[i]);
        assert.ok(!/example/i.test(m.bodyHtml), allPaths[i]);
        assert.ok(!JSON.stringify(m.jsonLd).includes('"Question"'), allPaths[i]);
        assert.ok(!injectMeta(TEMPLATE, m).includes('rv-play-seo'), allPaths[i]);
    }
});

// ---- example puzzle copy ----
test('catalog: every game has its own short, ASCII example', () => {
    const seen = new Set();
    for (const g of catalog.games) {
        assert.equal(typeof g.example, 'string', `${g.slug} needs an example`);
        assert.ok(g.example.length >= 40 && g.example.length <= 320, `${g.slug} example length ${g.example.length}`);
        assert.ok(!/[^\x20-\x7E]/.test(g.example), `${g.slug} example must be ASCII`);
        assert.ok(!seen.has(g.example), `${g.slug} example is a duplicate`);
        seen.add(g.example);
    }
});

test('flag on: each game page shows its example once, in its own section, with the how-to text still present', () => {
    for (const g of catalog.games) {
        const m = resolvePlayPage(`/play/${g.slug}`, catalog, { v2: true });
        const needle = escapeHtml(g.example);
        assert.equal(m.bodyHtml.split(needle).length - 1, 1, `${g.slug} example not shown exactly once`);
        assert.match(m.bodyHtml, new RegExp(`<h2>A quick example of ${escapeHtml(g.name)}</h2>`));
        for (const step of g.howToPlay) assert.ok(m.bodyHtml.includes(escapeHtml(step)), `${g.slug} how-to lost`);
    }
});

test('flag on: no thin or duplicate pages (unique title, description, canonical and body across every indexable page)', () => {
    const ms = pages({ v2: true });
    for (const key of ['title', 'description', 'canonical', 'bodyHtml']) {
        assert.equal(new Set(ms.map((m) => m[key])).size, ms.length, `${key} must be unique across pages`);
    }
    for (const m of ms) {
        assert.ok(m.title.length <= 70, `${m.path} title ${m.title.length}`);
        assert.ok(m.description.length >= 70 && m.description.length <= 170, `${m.path} description ${m.description.length}`);
        const text = m.bodyHtml.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
        assert.ok(text >= 60, `${m.path} has only ${text} words of crawlable text`);
    }
});

// ---- Play link with the install-referrer parameter ----
test('playStoreUrl: referrer option adds the documented Play referrer parameter and keeps the utm tags', () => {
    assert.equal(playStoreUrl('sudoku'), `${PLAY_STORE_BASE}&utm_source=web&utm_medium=play_page&utm_campaign=sudoku`);
    const u = new URL(playStoreUrl('sudoku', { referrer: true }));
    assert.equal(u.searchParams.get('id'), 'com.kreativekoala.riddleverse');
    assert.equal(u.searchParams.get('utm_campaign'), 'sudoku');
    const ref = new URLSearchParams(u.searchParams.get('referrer'));
    assert.equal(ref.get('utm_source'), 'web');
    assert.equal(ref.get('utm_medium'), 'play_page');
    assert.equal(ref.get('utm_campaign'), 'sudoku');
    assert.ok(u.searchParams.get('referrer').length < 200);
    assert.equal(new URL(playStoreUrl('', { referrer: true })).searchParams.get('utm_campaign'), 'index');
});

test('the frontend and backend build the same Play link, with and without the referrer', () => {
    for (const c of ['index', 'daily', ...catalog.games.map((g) => g.slug)]) {
        assert.equal(frontendPlayStoreUrl(c), playStoreUrl(c));
        assert.equal(frontendPlayStoreUrl(c, { referrer: true }), playStoreUrl(c, { referrer: true }));
    }
});

test('flag on: every Play link in the crawlable body carries utm_campaign = the page and the referrer', () => {
    for (const m of pages({ v2: true })) {
        const links = [...m.bodyHtml.matchAll(/href="(https:\/\/play\.google\.com[^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, '&'));
        assert.ok(links.length >= 1, `${m.path} has no Play link`);
        const campaign = m.kind === 'game' ? m.slug : m.kind;
        for (const l of links) {
            const u = new URL(l);
            assert.equal(u.searchParams.get('utm_campaign'), campaign, m.path);
            assert.equal(new URLSearchParams(u.searchParams.get('referrer')).get('utm_campaign'), campaign, m.path);
        }
    }
});

test('flag on: injectMeta adds the marker the browser app reads; flag off adds nothing', () => {
    const m = resolvePlayPage('/play/sudoku', catalog, { v2: true });
    assert.match(injectMeta(TEMPLATE, m), /<meta name="rv-play-seo" content="2" \/>/);
    assert.ok(!injectMeta(TEMPLATE, resolvePlayPage('/play/sudoku', catalog)).includes('rv-play-seo'));
});

// ---- JSON-LD: structural validity, flag off and on ----
const TYPES_OK = new Set(['VideoGame', 'CollectionPage', 'ItemList', 'ListItem', 'BreadcrumbList', 'WebPage', 'Organization', 'Offer', 'Question', 'Answer']);
const isAbs = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);
function validateNode(node, where) {
    if (typeof node === 'string') return;
    assert.equal(typeof node, 'object', where);
    if (Array.isArray(node)) { node.forEach((n, i) => validateNode(n, `${where}[${i}]`)); return; }
    if (node === null) assert.fail(`${where} is null`);
    for (const [k, v] of Object.entries(node)) {
        assert.notEqual(v, undefined, `${where}.${k} undefined`);
        assert.ok(!(typeof v === 'string' && v.trim() === ''), `${where}.${k} empty string`);
        if (['url', 'item', 'image'].includes(k)) assert.ok(isAbs(v), `${where}.${k} must be an absolute https URL`);
        if (v && typeof v === 'object') validateNode(v, `${where}.${k}`);
    }
    if (node['@type']) {
        assert.ok(TYPES_OK.has(node['@type']), `${where} unexpected @type ${node['@type']}`);
        if (node['@type'] === 'VideoGame') for (const k of ['name', 'description', 'url']) assert.ok(node[k], `${where} VideoGame.${k}`);
        if (node['@type'] === 'Offer') { assert.equal(typeof node.price, 'string', `${where} price is a string`); assert.ok(node.priceCurrency, where); }
        if (node['@type'] === 'Question') {
            assert.ok(node.name && node.acceptedAnswer, `${where} Question needs name and acceptedAnswer`);
            assert.equal(node.acceptedAnswer['@type'], 'Answer');
            assert.ok(node.acceptedAnswer.text, `${where} Answer.text`);
        }
        if (node['@type'] === 'ItemList') {
            assert.equal(node.numberOfItems, node.itemListElement.length, `${where} numberOfItems`);
        }
        if (node['@type'] === 'BreadcrumbList' || node['@type'] === 'ItemList') {
            node.itemListElement.forEach((li, i) => assert.equal(li.position, i + 1, `${where} position ${i}`));
        }
    }
}

for (const v2 of [false, true]) {
    test(`JSON-LD (flag ${v2 ? 'on' : 'off'}): every block parses, has @context, only expected types, absolute URLs, no "</"`, () => {
        for (const m of pages({ v2 })) {
            const html = injectMeta(TEMPLATE, m);
            const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((x) => x[1]);
            assert.equal(blocks.length, m.jsonLd.length, m.path);
            assert.ok(blocks.length >= 1);
            for (const raw of blocks) {
                assert.ok(!raw.includes('</'), `${m.path} raw JSON-LD contains "</"`);
                const obj = JSON.parse(raw);
                assert.equal(obj['@context'], 'https://schema.org', m.path);
                assert.ok(obj['@type'], m.path);
                validateNode(obj, m.path);
            }
            const crumbs = m.jsonLd.find((o) => o['@type'] === 'BreadcrumbList');
            assert.equal(crumbs.itemListElement.at(-1).item, m.canonical, `${m.path} last breadcrumb is the page`);
        }
    });
}

test('flag on: the Riddles page also describes its visible example riddle as a Question with an accepted answer', () => {
    const m = resolvePlayPage('/play/riddles', catalog, { v2: true });
    const q = m.jsonLd.find((o) => o['@type'] === 'Question');
    assert.ok(q, 'Question block');
    assert.ok(m.bodyHtml.includes(escapeHtml(q.name)), 'the question text is visible on the page');
    assert.ok(m.bodyHtml.includes(escapeHtml(q.acceptedAnswer.text)), 'the answer text is visible on the page');
    assert.ok(!pages({ v2: true }).filter((x) => x.slug !== 'riddles').some((x) => x.jsonLd.some((o) => o['@type'] === 'Question')));
});

// ---- example copy must match the rules, the UI and the real data ----
test('Riddles example: the riddle is a real one in the shared riddle bank (also loaded by the web app) and its answer is accepted', () => {
    const bank = JSON.parse(readFileSync(new URL('../../shared/riddles_v1.json', import.meta.url), 'utf8'));
    const g = catalog.games.find((x) => x.slug === 'riddles');
    const hit = bank.riddles.find((r) => r.q === g.exampleQuestion);
    assert.ok(hit, `"${g.exampleQuestion}" is not in riddles_v1.json`);
    assert.equal(hit.a, g.exampleAnswer);
    assert.ok(g.example.includes(g.exampleQuestion) && g.example.includes(g.exampleAnswer));
});

test('Word Hive example: names the centre letter and every word it judges follows the rules (min 4 letters, has the centre, only hive letters)', () => {
    const g = catalog.games.find((x) => x.slug === 'wordhive');
    const m = /with ([A-Z]) as the centre letter and ((?:[A-Z], )*[A-Z] and [A-Z]) around it, ([A-Z]+) is a valid word, ([A-Z]+) is not \(too short and it has no \1\), and ([A-Z]+) uses all seven letters/.exec(g.example);
    assert.ok(m, `example does not name a centre letter in the expected shape: ${g.example}`);
    const centre = m[1];
    const outer = m[2].match(/[A-Z]/g);
    const hive = new Set([centre, ...outer]);
    assert.equal(outer.length, 6);
    assert.equal(hive.size, 7, 'seven different letters');
    const [, , , valid, short, pangram] = m;
    const ok = (w) => w.length >= 4 && w.includes(centre) && [...w].every((c) => hive.has(c));
    assert.ok(ok(valid), `${valid} must be valid`);
    assert.ok(!ok(short) && short.length < 4 && !short.includes(centre), `${short} must be invalid for the stated reasons`);
    assert.ok(ok(pangram) && [...hive].every((c) => pangram.includes(c)), `${pangram} must use all seven letters`);
});

test('Sign Grid example: describes the signs the board draws (< means the left cell is smaller, > the right one)', () => {
    const g = catalog.games.find((x) => x.slug === 'signgrid');
    assert.match(g.example, /sign between two neighbouring cells in a row is <, the cell on the left holds the smaller digit/);
    assert.match(g.example, /A > sign means the cell on the right is the smaller one/);
    const grid = readFileSync(new URL('../../frontend/src/components/puzzles/grid/GridBoard.jsx', import.meta.url), 'utf8');
    assert.match(grid, /hRel === 1 \? '<' : '>'/, 'the board still draws < for "left cell is smaller"');
    assert.ok(!resolvePlayPage('/play/signgrid', catalog, { v2: true }).bodyHtml.includes('is <,'), 'the sign character is HTML-escaped in the page');
});

test('flag on: the Daily page does not claim times are comparable with the app or on every device', () => {
    const body = resolvePlayPage(DAILY_PATH, catalog, { v2: true }).bodyHtml;
    assert.match(body, /Everyone who plays on this website on the same day gets the same game and the same day number/);
    assert.match(body, /a time from this website cannot be compared with a time from the app/);
    assert.ok(!/same thing on every|every phone and browser|one fixed level|always uses one/i.test(body), 'the old comparability claim is gone');
    assert.ok(!/[^\x20-\x7E]/.test(body.replace(/&[a-z]+;/g, '')), 'ASCII only');
});

// ---- hreflang: the pages are one English URL (browser language switches the text client-side), so none is emitted ----
test('no hreflang on any page, flag on or off', () => {
    for (const v2 of [false, true]) for (const m of pages({ v2 })) assert.ok(!/hreflang/i.test(injectMeta(TEMPLATE, m)), m.path);
});

// ---- sitemap ----
test('sitemap: well-formed XML, every URL is an owned indexable page that resolves, none is missing', () => {
    const xml = buildSitemap(catalog);
    const errors = [];
    const doc = new DOMParser({ onError: (lvl, msg) => errors.push(`${lvl}: ${msg}`) }).parseFromString(xml, 'text/xml');
    assert.deepEqual(errors, []);
    assert.equal(doc.documentElement.tagName, 'urlset');
    const nodes = doc.getElementsByTagName('loc');
    const locs = Array.from({ length: nodes.length }, (_, i) => nodes.item(i).textContent);
    assert.ok(locs.length > 0 && locs.length <= 50000);
    assert.equal(new Set(locs).size, locs.length);
    for (const l of locs) {
        assert.ok(l.startsWith(`${SITE_ORIGIN}/`) && !/[?#]/.test(l), l);
        const m = resolvePlayPage(l.slice(SITE_ORIGIN.length), catalog, { v2: true });
        assert.ok(m, `${l} is in the sitemap but is not a page this server owns (it would 404 or be a custom game)`);
        assert.equal(m.canonical, l, `${l} must be its own canonical`);
    }
    for (const m of pages({ v2: true })) assert.ok(locs.includes(m.canonical), `${m.path} missing from the sitemap`);
});

// ---- router: noindex for pages that are not catalog pages, and a cheap 404 for unknown slugs ----
async function withServer(deps, fn) {
    const app = express();
    app.use(createPlayPagesRouter({ catalog, getTemplate: async () => TEMPLATE, ...deps }));
    let customHits = 0;
    app.get('/play/:gameId', (req, res) => { customHits += 1; res.send(`custom-game:${req.params.gameId}`); });
    app.get('*', (req, res) => res.send('spa-fallback'));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try { await fn(`http://127.0.0.1:${server.address().port}`, () => customHits); } finally { await new Promise((r) => server.close(r)); }
}
const UUID = '3f2c9a54-1111-4222-8333-444455556666';

test('router, flag off: unknown slugs and custom games reach the existing handler untouched, no X-Robots-Tag', async () => {
    await withServer({ v2: false }, async (base, hits) => {
        for (const p of ['/play/nope', `/play/${UUID}`]) {
            const r = await fetch(base + p);
            assert.equal(r.status, 200, p);
            assert.equal(r.headers.get('x-robots-tag'), null, p);
        }
        assert.equal(hits(), 2);
    });
});

test('router, flag on: a custom-game page falls through to its handler but is marked noindex', async () => {
    await withServer({ v2: true }, async (base, hits) => {
        const r = await fetch(`${base}/play/${UUID}`);
        assert.equal(r.status, 200);
        assert.equal(await r.text(), `custom-game:${UUID}`);
        assert.match(r.headers.get('x-robots-tag'), /noindex/);
        assert.equal(hits(), 1);
    });
});

test('router, flag on: unknown non-id slugs are a real 404, noindex, and never reach the database handler', async () => {
    await withServer({ v2: true }, async (base, hits) => {
        for (const p of ['/play/nope', '/play/sudoku-solver', '/play/Nope', '/play/daily-x', '/play/1234']) {
            const r = await fetch(base + p);
            assert.equal(r.status, 404, p);
            assert.match(r.headers.get('content-type'), /text\/html/);
            assert.match(r.headers.get('x-robots-tag'), /noindex/, p);
            const body = await r.text();
            assert.ok(body.includes('href="/play"'), `${p} 404 page links back to /play`);
            assert.match(body, /<meta name="robots" content="noindex/);
        }
        assert.equal(hits(), 0, 'the custom-game handler (a database lookup) must not run for these');
    });
});

test('router, flag on: catalog pages, /play and /play/daily stay indexable; the session wrapper is noindex', async () => {
    await withServer({ v2: true }, async (base) => {
        for (const p of allPaths) {
            const r = await fetch(base + p);
            assert.equal(r.status, 200, p);
            assert.equal(r.headers.get('x-robots-tag'), null, p);
            const body = await r.text();
            assert.match(body, /<meta name="robots" content="index, follow/);
            assert.match(body, /<meta name="rv-play-seo" content="2" \/>/);
        }
        const s = await fetch(`${base}/play?session_id=abc`);
        assert.equal(await s.text(), 'spa-fallback');
        assert.match(s.headers.get('x-robots-tag'), /noindex/);
        const up = await fetch(`${base}/play/Sudoku`, { redirect: 'manual' });
        assert.equal(up.status, 301);
    });
});
