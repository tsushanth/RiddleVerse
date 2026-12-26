// The tutorial must be reachable on every surface that plays a game that has one, map every puzzle type to the right
// tutorial, share one seen state, never open by itself during a timed puzzle, and never cost the player time.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TUTORIALS } from '../../src/components/tutorial/tutorialData.js'
import { TUTORIAL_SLUGS, TIMED_SLUGS, tutorialSlugFor, autoOpenPolicy, firstVisitPlan } from '../../src/components/tutorial/tutorialMap.js'
import { hasSeenTutorial, markTutorialSeen, shouldAutoOpenTutorial, shouldPulseHint } from '../../src/utils/tutorialSeen.js'
import { pauseForTutorial, activeNow, isTutorialOpen, subscribeTutorialOpen, _resetTutorialPause } from '../../src/utils/tutorialPause.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const catalog = JSON.parse(fs.readFileSync(path.resolve(root, '..', 'shared', 'playCatalog.json'), 'utf8'))
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), keys: () => [...m.keys()] } }
const human = { webdriver: false }
const NO_HOME_TILE = ['riddles', 'crowns']

let server, R, Help
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  R = await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')
  Help = (await server.ssrLoadModule('/src/components/tutorial/TutorialHelp.jsx')).default
})
after(async () => { await server?.close() })

const render = (props) => renderToStaticMarkup(React.createElement(Help, props))

// ---- the index of tutorials ----
test('TUTORIAL_SLUGS is exactly the set of tutorials, so the signed-in app can decide without loading the data', () => {
  assert.deepEqual([...TUTORIAL_SLUGS].sort(), Object.keys(TUTORIALS).sort())
  assert.equal(new Set(TUTORIAL_SLUGS).size, TUTORIAL_SLUGS.length)
})

// ---- type -> slug ----
test('type to slug: the app type, any case, any alias of the renderer', () => {
  assert.equal(tutorialSlugFor('linkup'), 'linkup')
  assert.equal(tutorialSlugFor('Linkup'), 'linkup')
  assert.equal(tutorialSlugFor('binaryGrid'), 'binarygrid')
  assert.equal(tutorialSlugFor('tube_tint'), 'tubetint')
  assert.equal(tutorialSlugFor('nope'), null)
  assert.equal(tutorialSlugFor(''), null)
  assert.equal(tutorialSlugFor(undefined), null)
  assert.equal(tutorialSlugFor(null), null)
  assert.equal(tutorialSlugFor(42), null)
  // an alias that the renderer maps to a game that has a tutorial
  assert.equal(tutorialSlugFor('oldname', { oldname: 'sudoku' }), 'sudoku')
  // a type with no tutorial and an alias to one with none stays null
  assert.equal(tutorialSlugFor('oldname', { oldname: 'qa' }), null)
  // a custom index
  assert.equal(tutorialSlugFor('x', {}, new Set(['x'])), 'x')
  assert.equal(tutorialSlugFor('y', {}, new Set(['x'])), null)
})

test('every alias PuzzleRenderer knows for a game with a tutorial finds that tutorial', () => {
  let checked = 0
  for (const [alias, canonical] of Object.entries(R.typeMap)) {
    if (!TUTORIAL_SLUGS.includes(String(canonical).toLowerCase())) continue
    assert.equal(tutorialSlugFor(alias, R.typeMap), String(canonical).toLowerCase(), `alias ${alias}`)
    checked++
  }
  assert.ok(checked >= TUTORIAL_SLUGS.length, 'every tutorial game is reachable through at least its own key')
})

test('every public play game and every signed-in home tile of a tutorial game resolves', () => {
  const home = read('src/pages/HomePage.jsx') + read('src/components/puzzles/classic/classicRegistry.jsx')
  for (const g of catalog.games) {
    assert.equal(tutorialSlugFor(g.slug, R.typeMap), g.slug, `catalog ${g.slug}`)
    // Crowns and Riddles are playable at /puzzle/<slug> but have no tile on the signed-in home list (found by this audit).
    if (!NO_HOME_TILE.includes(g.slug)) assert.ok(home.includes(`type: '${g.slug}'`), `${g.slug} is a signed-in home tile (so /puzzle/${g.slug} is reachable)`)
    else assert.ok(!home.includes(`type: '${g.slug}'`), `${g.slug} now has a home tile: remove it from NO_HOME_TILE`)
  }
})

// ---- every surface renders the control ----
test('every page that plays a game through PuzzleRenderer renders TutorialHelp (a new page cannot skip it)', () => {
  const pages = fs.readdirSync(path.join(root, 'src/pages')).filter((f) => f.endsWith('.jsx'))
  const players = pages.filter((f) => /import\s+PuzzleRenderer\b/.test(read(`src/pages/${f}`)))
  assert.deepEqual(players.sort(), ['DailyPage.jsx', 'PlayGamePage.jsx', 'PuzzlePage.jsx'])
  const want = { 'PlayGamePage.jsx': 'play', 'PuzzlePage.jsx': 'puzzle', 'DailyPage.jsx': 'daily' }
  for (const f of players) {
    const src = read(`src/pages/${f}`)
    assert.match(src, /import TutorialHelp from/, `${f} imports TutorialHelp`)
    const m = src.match(/<TutorialHelp\b[^>]*>/)
    assert.ok(m, `${f} renders <TutorialHelp>`)
    assert.ok(m[0].includes(`surface="${want[f]}"`), `${f} passes surface="${want[f]}"`)
    assert.ok(/typeMap=\{typeMap\}/.test(m[0]), `${f} passes PuzzleRenderer's typeMap`)
  }
})

test('the AI game session wrapper hosts a generated game in an iframe, not a catalog puzzle (documented, nothing to wire)', () => {
  const src = read('src/pages/GameSessionPage.jsx')
  assert.ok(!/PuzzleRenderer/.test(src))
  assert.ok(/<iframe/.test(src))
})

test('the control renders for every game that has a tutorial, on every surface, and for no other game', () => {
  for (const surface of ['play', 'puzzle', 'daily']) {
    for (const slug of TUTORIAL_SLUGS) {
      const html = render({ type: slug, surface, typeMap: R.typeMap })
      assert.match(html, /Show me how to play/, `${surface}/${slug}`)
      assert.match(html, new RegExp(`data-tutorial-help="${slug}"`))
    }
    assert.equal(render({ type: 'definitely-not-a-game', surface, typeMap: R.typeMap }), '')
  }
  // the signed-in page passes the route type, which can be camelCase
  assert.match(render({ type: 'binaryGrid', surface: 'puzzle', typeMap: R.typeMap }), /data-tutorial-help="binarygrid"/)
})

// ---- seen state is shared ----
test('one seen state per game across all surfaces: seen on /play means no automatic opening in the app', () => {
  const st = memory()
  const slug = tutorialSlugFor('linkup', R.typeMap)
  assert.equal(firstVisitPlan({ surface: 'puzzle', slug, nav: human, storage: st }).open, true)
  markTutorialSeen(slug, st) // what closing the tutorial on /play does
  assert.deepEqual(st.keys(), ['rv_tutorial_seen_linkup'])
  for (const surface of ['play', 'puzzle', 'daily']) {
    assert.deepEqual(firstVisitPlan({ surface, slug, nav: human, storage: st }), { open: false, pulse: false }, surface)
  }
  // a different alias of the same game shares the key
  assert.equal(hasSeenTutorial(tutorialSlugFor('Linkup'), st), true)
  // another game is unaffected
  assert.equal(firstVisitPlan({ surface: 'puzzle', slug: 'sudoku', nav: human, storage: st }).open, true)
})

test('automated browsers and blocked storage never get an automatic opening or a pulse', () => {
  assert.deepEqual(firstVisitPlan({ surface: 'puzzle', slug: 'linkup', nav: { webdriver: true }, storage: memory() }), { open: false, pulse: false })
  assert.deepEqual(firstVisitPlan({ surface: 'daily', slug: 'linkup', nav: { webdriver: true }, storage: memory() }), { open: false, pulse: false })
  const broken = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') } }
  assert.deepEqual(firstVisitPlan({ surface: 'puzzle', slug: 'linkup', nav: human, storage: broken }), { open: false, pulse: false })
  assert.deepEqual(firstVisitPlan({ surface: 'daily', slug: 'linkup', nav: human, storage: broken }), { open: false, pulse: false })
  assert.deepEqual(firstVisitPlan({ surface: 'play', slug: null, nav: human, storage: memory() }), { open: false, pulse: false })
})

// ---- never open by itself during a timed puzzle ----
test('the Daily and any timed game never open the tutorial by themselves; the button pulses once instead', () => {
  const st = memory()
  assert.equal(autoOpenPolicy({ surface: 'daily', slug: 'linkup' }), 'hint')
  assert.equal(autoOpenPolicy({ surface: 'puzzle', slug: 'linkup' }), 'auto')
  assert.equal(autoOpenPolicy({ surface: 'play', slug: 'linkup' }), 'auto')
  assert.equal(autoOpenPolicy({ surface: 'puzzle', slug: 'memtest', timed: new Set(['memtest']) }), 'hint')
  const first = firstVisitPlan({ surface: 'daily', slug: 'linkup', nav: human, storage: st })
  assert.deepEqual(first, { open: false, pulse: true })
  // one-time: a second visit does not pulse again, and the seen state was not touched by the hint
  assert.deepEqual(firstVisitPlan({ surface: 'daily', slug: 'linkup', nav: human, storage: st }), { open: false, pulse: false })
  assert.equal(hasSeenTutorial('linkup', st), false)
  assert.equal(shouldAutoOpenTutorial('linkup', human, st), true, 'the hint does not use up the automatic opening on a safe surface')
  // timed slug on the app page: pulse, never open
  const timed = new Set(['memtest'])
  assert.deepEqual(firstVisitPlan({ surface: 'puzzle', slug: 'memtest', nav: human, storage: memory(), timed }), { open: false, pulse: true })
  // seen: no pulse
  const seen = memory(); markTutorialSeen('linkup', seen)
  assert.equal(shouldPulseHint('linkup', human, seen), false)
})

// Catalog games with a countdown: their tutorial never opens by itself (the button pulses once instead).
const TIMED_CATALOG = ['colorshapematching'] // Pair Match (PuzzleTimer in ColorShapeMatchingPuzzle.jsx)

test('only the listed catalog games are declared timed (the others use no countdown), so the rest keep the automatic opening', () => {
  for (const g of catalog.games) assert.equal(TIMED_SLUGS.has(g.slug), TIMED_CATALOG.includes(g.slug), g.slug)
  assert.match(read('src/components/puzzles/ColorShapeMatchingPuzzle.jsx'), /PuzzleTimer/, 'Pair Match still has its countdown')
  // the guard that makes this true: none of their sources uses the countdown component
  const dirs = ['grid', 'classic', 'spatial', 'word', 'trail', 'riddles', 'linkup', 'crowns']
  for (const d of dirs) {
    for (const f of fs.readdirSync(path.join(root, 'src/components/puzzles', d))) {
      if (!/\.jsx?$/.test(f)) continue
      assert.ok(!/PuzzleTimer/.test(read(`src/components/puzzles/${d}/${f}`)), `${d}/${f} must not use PuzzleTimer without being listed in TIMED_SLUGS`)
    }
  }
})

// ---- the tutorial does not cost the player time ----
test('activeNow leaves out every moment a tutorial was open', () => {
  _resetTutorialPause()
  assert.equal(activeNow(1000), 1000, 'no tutorial: same as the clock')
  const release = pauseForTutorial(2000)
  assert.equal(isTutorialOpen(), true)
  assert.equal(activeNow(2500), 2000, 'frozen while open')
  assert.equal(activeNow(9000), 2000)
  release(5000)
  assert.equal(isTutorialOpen(), false)
  assert.equal(activeNow(5000), 2000)
  assert.equal(activeNow(6000), 3000, 'runs again, minus the 3000 ms it was open')
  release(7000) // releasing twice changes nothing
  assert.equal(activeNow(7000), 4000)
})

test('a duration measured with activeNow excludes the tutorial; a plain Date.now difference would not', () => {
  _resetTutorialPause()
  const t0 = activeNow(10_000)
  const release = pauseForTutorial(12_000)
  release(42_000) // the player read the tutorial for 30 s
  const duration = activeNow(45_000) - t0
  assert.equal(duration, 5_000, '2 s before + 3 s after, not 35 s')
})

test('two tutorials open at once pause once and release together', () => {
  _resetTutorialPause()
  const a = pauseForTutorial(100)
  const b = pauseForTutorial(200)
  a(300)
  assert.equal(isTutorialOpen(), true)
  assert.equal(activeNow(400), 100)
  b(500)
  assert.equal(isTutorialOpen(), false)
  assert.equal(activeNow(600), 200)
})

test('subscribers hear about open and close, and can unsubscribe', () => {
  _resetTutorialPause()
  let n = 0
  const off = subscribeTutorialOpen(() => { n++ })
  const r = pauseForTutorial(0)
  r(1)
  assert.equal(n, 2)
  off()
  pauseForTutorial(2)(3)
  assert.equal(n, 2)
})

test('every clock and every reported duration goes through the pause (guards against a new Date.now() duration)', () => {
  const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]))
  const files = walk('src/components/puzzles').filter((f) => /\.jsx?$/.test(f))
  for (const f of files) {
    const src = read(f)
    assert.ok(!/durationMs:\s*Date\.now\(\)/.test(src), `${f}: durationMs must use activeNow()`)
    assert.ok(!/\bt0\b[^\n]*=\s*Date\.now\(\)/.test(src) && !/t0:\s*Date\.now\(\)/.test(src), `${f}: the start of a duration must use activeNow()`)
  }
  assert.match(read('src/components/puzzles/PuzzleTimer.jsx'), /useTutorialOpen\(\)/)
  assert.match(read('src/components/puzzles/PuzzleTimer.jsx'), /paused \|\| tutorialOpen/)
  assert.match(read('src/components/puzzles/grid/GridPuzzle.jsx'), /!isTutorialOpen\(\)/)
  assert.match(read('src/pages/DailyPage.jsx'), /useActiveClock\(phase === 'playing' && !helpOpen\)/)
  assert.match(read('src/pages/PlayGamePage.jsx'), /createRoundTracker\(webPlay, game\.slug, activeNow\)/)
  assert.match(read('src/components/tutorial/TutorialPlayer.jsx'), /pauseForTutorial\(\)/)
})

test('the open tutorial owns the keyboard: a capture listener keeps arrow keys, letters and digits away from the game below', () => {
  const src = read('src/components/tutorial/TutorialPlayer.jsx')
  assert.match(src, /addEventListener\('keydown', onKey, true\)/)
  assert.match(src, /e\.stopPropagation\(\)/)
  assert.match(src, /e\.key === 'Escape'/)
})

test('the guided player (Code Cracker) pauses the game, owns the keyboard, and the classic player hands guided tutorials over to it', () => {
  const g = read('src/components/tutorial/GuidedPlayer.jsx')
  assert.match(g, /pauseForTutorial\(\)/)
  assert.match(g, /addEventListener\('keydown', onKey, true\)/)
  assert.match(g, /e\.stopPropagation\(\)/)
  assert.match(g, /e\.key === 'Escape'/)
  assert.match(read('src/components/tutorial/TutorialPlayer.jsx'), /if \(tutorial\.guided\) return/)
  // the practice board is drawn with the game's own pegs and clue dots, so it cannot drift from the real look
  const stage = read('src/components/tutorial/CrackerStage.jsx')
  assert.match(stage, /import \{ Peg, Feedback \} from '\.\.\/puzzles\/word\/CodeCrackerPuzzle\.jsx'/)
  assert.match(read('src/components/puzzles/word/CodeCrackerPuzzle.jsx'), /export function Peg/)
  assert.match(read('src/components/puzzles/word/CodeCrackerPuzzle.jsx'), /export function Feedback/)
})

// ---- signed-in app games (not in the public catalog) ----
const catalogSlugs = new Set(catalog.games.map((g) => g.slug))
const rendererFile = (slug) => `src/components/puzzles/${R.renderers[slug].name}.jsx`

test('every tutorial outside the public catalog is keyed by a PuzzleRenderer key, so every alias of that renderer finds it', () => {
  for (const slug of TUTORIAL_SLUGS.filter((s) => !catalogSlugs.has(s))) {
    assert.ok(R.renderers[slug], `${slug} is a renderer key`)
    assert.ok(fs.existsSync(path.join(root, rendererFile(slug))), `${slug}: ${rendererFile(slug)} exists`)
  }
  assert.equal(tutorialSlugFor('math', R.typeMap), 'trivia')
  assert.equal(tutorialSlugFor('oddoneout', R.typeMap), 'trivia')
  assert.equal(tutorialSlugFor('geography_cities', R.typeMap), 'geographycities')
  assert.equal(tutorialSlugFor('geography_countries', R.typeMap), 'geographycountries')
  assert.equal(tutorialSlugFor('multiplechoice', R.typeMap), 'trivia')
  assert.equal(tutorialSlugFor('daily', R.typeMap), 'trivia')
  assert.equal(tutorialSlugFor('synonyms', R.typeMap), 'synonymgrouping')
  assert.equal(tutorialSlugFor('synonym', R.typeMap), 'synonymgrouping')
  assert.equal(tutorialSlugFor('jumble', R.typeMap), 'anagram')
  assert.equal(tutorialSlugFor('memorySquares', R.typeMap), 'memorysquares')
  assert.equal(tutorialSlugFor('which_is_real', R.typeMap), 'realorai')
  assert.equal(tutorialSlugFor('qa', R.typeMap), null, 'a game with no tutorial yet gets none')
})

test('a game whose screen runs a countdown is timed: it never opens the tutorial by itself, and its memorise or feedback delays pause', () => {
  for (const slug of TUTORIAL_SLUGS.filter((s) => !catalogSlugs.has(s))) {
    const code = read(rendererFile(slug))
    assert.equal(/PuzzleTimer/.test(code), TIMED_SLUGS.has(slug), `${slug}: TIMED_SLUGS must match whether its screen uses PuzzleTimer`)
    // a delay that moves the puzzle on by itself (a memorise phase, a feedback pause); reporting an answer late is harmless
    const delays = (code.match(/setTimeout\(\(\) => (setPhase|dispatch)\(/g) || []).length
    if (TIMED_SLUGS.has(slug) && delays) {
      assert.match(code, /useTutorialOpen\(\)/, `${slug}: uses the tutorial state`)
      const guarded = (code.match(/\|\| helpOpen\) return/g) || []).length
      assert.ok(guarded >= delays, `${slug}: each of its ${delays} delays that hides or advances the puzzle must wait while the tutorial is open (found ${guarded})`)
    }
    assert.equal(firstVisitPlan({ surface: 'puzzle', slug, nav: human, storage: memory() }).open, !TIMED_SLUGS.has(slug), slug)
  }
  for (const slug of TIMED_SLUGS) assert.ok(TUTORIAL_SLUGS.includes(slug), `${slug} is a tutorial game`)
})
