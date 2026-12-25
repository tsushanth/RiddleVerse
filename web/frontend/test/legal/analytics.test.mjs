// Web analytics standard: Gaugemint on the public pages only, PostHog (flag-off) on the signed-in layout only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'
import { createAppAnalytics, posthogOptions, superProperties, pageUrl, isInternalBrowser } from '../../src/utils/appAnalytics.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (p) => readFileSync(path.join(root, p), 'utf8')

// The loader is a classic script (it must run in a plain <script> tag); load it the way a browser would.
function loadLoader() {
  const mod = { exports: {} }
  vm.runInNewContext(read('public/analytics.js'), { module: mod, URLSearchParams })
  return mod.exports
}
const A = loadLoader()

// The path rule of the Gaugemint exclusions script (plausible/lib/tracker-script.js): "**" any, "*" one segment, trailing slash ignored.
const matches = (pattern, p) => new RegExp('^' + pattern.trim().replace(/\*\*/g, '.*').replace(/([^.])\*/g, '$1[^\\s/]*') + '/?$').test(p)
const counted = (p) => A.INCLUDE.some((g) => matches(g, p))

function fakeBrowser(search = '', hash = '', pathname = '/play') {
  const store = new Map()
  const appended = []
  const calls = []
  return {
    store, appended, calls,
    win: {
      location: { search, hash, pathname },
      localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
      history: { replaceState: (...a) => calls.push(a) },
    },
    doc: { head: { appendChild: (el) => appended.push(el) }, createElement: () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v } }) },
  }
}

test('Gaugemint tag: domain, allowlist and script address', () => {
  const b = fakeBrowser()
  assert.equal(A.run(b.win, b.doc), true)
  assert.equal(b.appended.length, 1)
  const el = b.appended[0]
  assert.equal(el.attrs['data-domain'], 'puzzleverseai.com')
  assert.equal(el.attrs['data-include'], A.INCLUDE.join(','))
  assert.equal(el.src, 'https://guagemint.com/js/script.exclusions.js')
  assert.equal(el.defer, true)
})

test('allowlist counts the public pages', () => {
  for (const p of ['/welcome', '/play', '/play/', '/play/sudoku', '/play/daily', '/privacy', '/privacy/', '/terms/', '/delete-account/']) assert.ok(counted(p), p)
})

test('allowlist does not count the signed-in app, admin, or deeper paths', () => {
  for (const p of ['/', '/puzzle/anagram', '/leaderboard', '/settings', '/browse', '/create', '/daily', '/badges', '/game/abc/leaderboard', '/coins', '/admin', '/play/a/b', '/api/sessions/x']) {
    assert.ok(!counted(p), p)
  }
})

test('links that carry a secret never get the tag', () => {
  for (const [search, hash] of [['?session_id=abc', ''], ['?tgctx=p_sudoku_m1_aaaaaaaaaaaaaaaaaaaa', ''], ['?tgWebAppStartParam=x', ''], ['', '#tgWebAppData=user%3D1'], ['', '#tgWebAppStartParam=x']]) {
    const b = fakeBrowser(search, hash)
    assert.equal(A.run(b.win, b.doc), false, search + hash)
    assert.equal(b.appended.length, 0)
  }
})

test('?rv_ignore=1 sets the internal flag and removes the parameter; =0 clears it', () => {
  const b = fakeBrowser('?rv_ignore=1&src=share', '#x')
  A.run(b.win, b.doc)
  assert.equal(b.store.get('plausible_ignore'), 'true')
  assert.deepEqual(b.calls[0], [null, '', '/play?src=share#x'])
  const c = fakeBrowser('?rv_ignore=0')
  c.store.set('plausible_ignore', 'true')
  A.run(c.win, c.doc)
  assert.equal(c.store.has('plausible_ignore'), false)
  assert.equal(c.calls[0][2], '/play')
})

test('blocked storage never throws and still counts', () => {
  const b = fakeBrowser('?rv_ignore=1')
  b.win.localStorage = { setItem() { throw new Error('blocked') } }
  assert.doesNotThrow(() => A.run(b.win, b.doc))
  assert.equal(b.appended.length, 1)
})

test('the loader sets no cookie, uses no storage but the opt-out flag, and has no PostHog', () => {
  const src = read('public/analytics.js')
  assert.doesNotMatch(src, /document\.cookie|sessionStorage|posthog/i)
  assert.deepEqual([...src.matchAll(/localStorage\.\w+|storage\.(\w+)/g)].map((m) => m[0]).sort(), ['storage.removeItem', 'storage.setItem'])
})

test('tag presence: the SPA shell and the three static legal pages load the loader once', () => {
  for (const f of ['index.html', 'public/privacy/index.html', 'public/terms/index.html', 'public/delete-account/index.html']) {
    const html = read(f)
    assert.equal((html.match(/<script defer src="\/analytics\.js"><\/script>/g) || []).length, 1, f)
    if (f !== 'public/privacy/index.html') assert.doesNotMatch(html, /posthog/i, f) // only the privacy page may name it
  }
})

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n)
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.(jsx?|mjs)$/.test(n)) out.push(p)
  }
  return out
}

test('PostHog code is reachable only from the signed-in Layout', () => {
  const users = walk(path.join(root, 'src')).filter((f) => /appAnalytics/.test(readFileSync(f, 'utf8'))).map((f) => path.relative(path.join(root, 'src'), f)).sort()
  assert.deepEqual(users, ['components/Layout.jsx', 'utils/appAnalytics.js'])
  const posthogImports = walk(path.join(root, 'src')).filter((f) => /posthog-js/.test(readFileSync(f, 'utf8'))).map((f) => path.relative(path.join(root, 'src'), f))
  assert.deepEqual(posthogImports, ['utils/appAnalytics.js'])
  // Layout wraps only the signed-in routes in App.jsx; the public pages are outside it.
  const app = read('src/App.jsx')
  const layoutBlock = app.slice(app.indexOf('<Route element={<Layout />}>'), app.indexOf('</Route>', app.indexOf('<Route element={<Layout />}>')))
  for (const publicPath of ['/welcome', '/play']) assert.ok(!layoutBlock.includes(`path="${publicPath}`), publicPath)
})

test('PostHog options follow the standard', () => {
  const o = posthogOptions()
  assert.equal(o.person_profiles, 'identified_only')
  assert.equal(o.autocapture, false)
  assert.equal(o.capture_pageview, false)
  assert.equal(o.disable_session_recording, true)
  assert.equal(o.capture_exceptions, true)
  assert.deepEqual(superProperties(false), { app: 'riddleverse', surface: 'app', internal: false })
  assert.equal(superProperties(true).internal, true)
})

test('no key: nothing is loaded, nothing throws', async () => {
  let loaded = 0
  const a = createAppAnalytics({ load: async () => { loaded++ } })
  a.identify('u1'); a.pageview(); a.capture('x'); a.reset()
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(loaded, 0)
  assert.equal(a.enabled, false)
})

test('with a key: init once, super properties, identify by internal id, pageview without query', async () => {
  const log = []
  const ph = { init: (k, o) => log.push(['init', k, o]), register: (p) => log.push(['register', p]), identify: (id) => log.push(['identify', id]), capture: (n, p) => log.push(['capture', n, p]), reset: () => log.push(['reset']) }
  const storage = { getItem: (k) => (k === 'plausible_ignore' ? 'true' : null) }
  const a = createAppAnalytics({ key: 'phc_test', load: async () => ph, storage, loc: { origin: 'https://puzzleverseai.com', pathname: '/leaderboard', search: '?x=1' } })
  a.identify('firebase-uid-1'); a.pageview(); a.reset()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(log.filter((e) => e[0] === 'init').length, 1)
  assert.deepEqual(log.find((e) => e[0] === 'register')[1], { app: 'riddleverse', surface: 'app', internal: true })
  assert.deepEqual(log.find((e) => e[0] === 'identify'), ['identify', 'firebase-uid-1'])
  assert.deepEqual(log.find((e) => e[0] === 'capture'), ['capture', '$pageview', { $current_url: 'https://puzzleverseai.com/leaderboard' }])
  assert.ok(log.some((e) => e[0] === 'reset'))
  assert.equal(pageUrl({ origin: 'https://a.b', pathname: '/c' }), 'https://a.b/c')
  assert.equal(isInternalBrowser({ getItem: () => { throw new Error('x') } }), false)
})

test('a failing load never breaks the app', async () => {
  const a = createAppAnalytics({ key: 'k', load: async () => { throw new Error('offline') } })
  a.identify('u'); a.pageview()
  await new Promise((r) => setTimeout(r, 10))
})

test('privacy page names both tools and says what is received', () => {
  const html = read('public/privacy/index.html')
  assert.match(html, /Gaugemint/)
  assert.match(html, /sets no cookie and stores nothing on your device/)
  assert.match(html, /Do Not Track or Global Privacy Control/)
  assert.match(html, /PostHog/)
  assert.match(html, /not by your email address or name/)
  assert.doesNotMatch(html, /—/)
})
