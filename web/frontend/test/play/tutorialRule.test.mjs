// The one-highlighted-control rule, for every tutorial: at every moment exactly one control is lit (a cell, a tile or Next) with a pointer
// label, everything else is dimmed or inert, demo content cannot be pressed, Next is off until a required action is done, and nothing is
// described by colour alone. Plus the Linkup guided tutorial, replayed against the game's real rules.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TUTORIALS } from '../../src/components/tutorial/tutorialData.js'
import * as TL from '../../src/components/tutorial/tutorialLogic.js'
import * as GL from '../../src/components/tutorial/guidedLogic.js'
import * as L from '../../src/components/puzzles/linkup/linkupLogic.js'
import { PRACTICE_PUZZLE, PRACTICE_PROFILE, init as luInit, reduce as luReduce, tilesOf } from '../../src/components/tutorial/linkupModel.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const count = (html, re) => (html.match(re) || []).length

let server, Board, LinkupStage
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  Board = (await server.ssrLoadModule('/src/components/tutorial/TutorialPlayer.jsx')).Board
  LinkupStage = (await server.ssrLoadModule('/src/components/tutorial/LinkupStage.jsx')).default
})
after(async () => { await server?.close() })

const classic = Object.values(TUTORIALS).filter((t) => !t.guided)
const guided = Object.values(TUTORIALS).filter((t) => t.guided)

// ---- data: every step of every tutorial has text and exactly one resolvable highlight target ----
test('every tutorial: every step has text, and at every point of every step exactly one highlight target that resolves, with a pointer label', () => {
  assert.ok(classic.length >= 30, `found ${classic.length} classic tutorials`)
  for (const t of Object.values(TUTORIALS)) {
    assert.deepEqual(TL.validateTutorial(t), [], t.slug)
    t.steps.forEach((s, i) => {
      assert.ok(typeof s.say === 'string' && s.say.trim().length >= 10, `${t.slug} step ${i}: empty description`)
      if (t.guided) {
        const n = GL.actionsOf(s).length
        for (let p = 0; p <= n; p++) {
          const tg = GL.targetAt(t, i, p)
          if (p < n) { assert.equal(tg.kind, 'action', `${t.slug} step ${i}.${p}`); assert.ok(tg.label.trim(), `${t.slug} step ${i}.${p}: pointer label`) }
          else if (n === 0) assert.equal(tg.kind, 'next')
          else assert.equal(tg.kind, 'wait', 'a finished doing step waits for the automatic move on')
        }
        return
      }
      const list = TL.tapList(s)
      const cells = TL.boardAt(t, i, 0).cells.length
      for (let p = 0; p <= list.length; p++) {
        const tg = TL.targetAt(t, i, p)
        if (p < list.length) {
          assert.equal(tg.kind, 'cell', `${t.slug} step ${i}.${p}: a pending tap is the target`)
          assert.ok(tg.cell >= 0 && tg.cell < cells, `${t.slug} step ${i}.${p}: target cell ${tg.cell} resolves to a board cell`)
          assert.ok(tg.label.trim() && tg.label.length <= 60, `${t.slug} step ${i}.${p}: pointer label "${tg.label}"`)
          assert.match(tg.label, /^(Tap|Press)\b/, `${t.slug} step ${i}.${p}: the label says what to do`)
          assert.deepEqual(TL.lookCells(t, i, p), [], 'no look-here cells while a tap is pending')
        } else {
          assert.equal(tg.kind, 'next', `${t.slug} step ${i}: Next is the target when nothing is pending`)
          assert.equal(tg.label, i === t.steps.length - 1 ? 'Press Play now' : 'Press Next')
          assert.deepEqual(TL.lookCells(t, i, p), s.focus || [])
        }
        assert.equal(TL.canAdvance(t, i, p), p >= list.length, `${t.slug} step ${i}.${p}: Next is off until every required tap is done`)
      }
      assert.equal(list.length === 0 || i < t.steps.length - 1, true, 'the last step explains')
    })
  }
})

test('pointer data: a step names labels for its own taps, an explaining step takes none, explain steps cannot ask for taps', () => {
  const t = structuredClone(TUTORIALS.lightflip)
  t.steps[1].pointer = 'Tap the top-left light'
  assert.deepEqual(TL.validateTutorial(t), [])
  assert.equal(TL.pointerLabel(t, 1, 0), 'Tap the top-left light')
  t.steps[1].pointer = ['a', 'b']
  assert.ok(TL.validateTutorial(t).some((p) => /one label per tap/.test(p)))
  const u = structuredClone(TUTORIALS.lightflip)
  u.steps[0].pointer = 'Tap'
  assert.ok(TL.validateTutorial(u).some((p) => /without taps/.test(p)))
  const v = structuredClone(TUTORIALS.lightflip)
  v.steps[1].explain = true
  assert.ok(TL.validateTutorial(v).some((p) => /explain step cannot ask/.test(p)))
  // a tutorial that names nothing still gets a label made from the board
  const w = structuredClone(TUTORIALS.trivia)
  assert.equal(TL.pointerLabel(w, 1, 0), 'Tap Mars')
  assert.equal(TL.defaultPointer(TUTORIALS.wordguess.board, 15), 'Press Enter')
  assert.equal(TL.defaultPointer(TUTORIALS.sudoku.board, 2), 'Tap row 1, column 3')
  assert.equal(TL.defaultPointer(TUTORIALS.mathexpression.board, 0), 'Tap the answer box')
  assert.equal(TL.defaultPointer(TUTORIALS.mathexpression.board, 1), 'Press Submit', 'a quiz board\'s Submit is a button to press')
})

// ---- the board: only the target pulses, and nothing is pressable when no tap is asked for ----
test('every classic tutorial board: exactly one pulsing cell while a tap is pending, none and every cell inert otherwise', () => {
  for (const t of classic) {
    t.steps.forEach((s, i) => {
      const list = TL.tapList(s)
      for (let p = 0; p <= list.length; p++) {
        const board = TL.boardAt(t, i, p)
        const pending = p < list.length
        const lit = pending ? [TL.targetAt(t, i, p).cell] : []
        const html = renderToStaticMarkup(React.createElement(Board, { board, focus: lit, pending, onCell: () => {} }))
        const buttons = count(html, /<button\b/g)
        assert.equal(buttons, board.cells.length, `${t.slug} step ${i}.${p}: one button per cell`)
        assert.equal(count(html, /animate-pulse/g), pending ? 1 : 0, `${t.slug} step ${i}.${p}: pulsing cells`)
        if (!pending) assert.equal(count(html, /<button\b[^>]*\bdisabled=""/g), buttons, `${t.slug} step ${i}.${p}: demo cells are inert`)
      }
    })
  }
})

test('the classic player: the lit cell and Next carry the pointer, other cells are dimmed, the board is tagged Example, Back and Show me are secondary', () => {
  const src = read('src/components/tutorial/TutorialPlayer.jsx')
  assert.match(src, /targetAt\(tutorial, step, progress\)/)
  assert.match(src, /\[&_button:not\(\[data-lit\]\)\]:opacity-70/, 'every cell except the lit one is dimmed while a tap is pending')
  assert.match(src, /\[&_button:not\(\[data-bright\]\)\]:opacity-40/, 'cells outside the look-here region are dimmed on an explaining step')
  assert.match(src, /Example board: nothing here counts/)
  assert.match(src, /data-guided-target="next"/)
  assert.match(src, /<Pointer>\{target\.label\}<\/Pointer>/)
  assert.match(src, /target\.kind === 'next'/)
  assert.match(src, /disabled=\{!canAdvance\(tutorial, step, progress\)\}/)
  assert.match(src, /That one is not lit\./)
  // Back and Show me are ghost buttons; only Next is filled
  assert.match(src, /const ghost = /)
  assert.match(src, /className=\{ghost\} disabled=\{step === 0\}/)
  assert.match(src, /className=\{ghost\} onClick=\{showMe\}/)
  assert.ok(!/ref=\{primary\}/.test(src), 'Show me is no longer the focused primary control')
})

// ---- colour is never the only description ----
test('no tutorial text names a colour without a second identifier (a mark, a shape, a position or a name) in the same sentence', () => {
  const COLOUR = /\b(red|blue|green|yellow|purple|pink|orange|grey|gray|gold|golden|white|black)\b/i
  const SECOND = /[✓×~●▲■★◆✖○]|\b(row|column|top|bottom|left|right|centre|center|middle|corner|tick|cross|dot|ring|circle|triangle|shape|label|mark|button|Submit|Check|Enter|Hint|lit|filled|empty|outline|thick|source|lamp|lamps|pipe|tube|layer|layers|tile|tiles|squares?)\b/i
  const bad = []
  for (const t of classic) {
    t.steps.forEach((s, i) => {
      const texts = [s.say, ...TL.tapList(s).map((tp) => tp.ok || ''), s.tap?.ok || '', s.taps?.ok || '']
      for (const text of texts) {
        for (const sentence of text.replace('Red Planet', 'planet').split(/(?<=[.!?])\s+/)) { // a quiz question about a planet is content, not a description
          if (COLOUR.test(sentence) && !SECOND.test(sentence)) bad.push(`${t.slug} step ${i}: ${sentence}`)
        }
      }
    })
  }
  assert.deepEqual(bad, [])
})

test('the old colour-only wording is gone from the tutorials that had it', () => {
  const all = (slug) => TUTORIALS[slug].steps.map((s) => s.say).join(' ')
  assert.ok(!/yellow region|purple region|blue region|pink region/.test(all('crowns')))
  assert.ok(!/The yellow lights are on/.test(all('lightflip')))
  assert.ok(!/four tinted blocks/.test(all('sudoku')))
  assert.ok(!/blue source/.test(all('conduit')))
  assert.ok(!/were yellow/.test(all('memorysquares')))
  assert.match(all('wordguess') + TUTORIALS.wordguess.steps.map((s) => (s.tap?.ok || '')).join(' '), /✓ \(green\)/)
  assert.equal(TUTORIALS.wordguess.board.marks, true)
})

// ---- Linkup (guided) ----
test('Linkup (guided): the practice puzzle is a valid Linkup puzzle with four tiers, and every press replays against the real game rules', () => {
  const t = TUTORIALS.linkup
  assert.equal(t.guided, true)
  assert.deepEqual(GL.validateGuided(t), [])
  assert.ok(t.steps.length >= 4 && t.steps.length <= 6, `${t.steps.length} steps`)
  const words = L.puzzleWords(PRACTICE_PUZZLE)
  assert.equal(words.length, 16)
  assert.equal(new Set(words).size, 16)
  assert.deepEqual(PRACTICE_PUZZLE.groups.map((g) => g.tier), [1, 2, 3, 4])
  assert.ok(PRACTICE_PUZZLE.groups.every((g) => g.words.length === L.GROUP_SIZE))
  assert.ok(words.every((w) => /^[A-Z]{3,10}$/.test(w)))
  assert.ok(PRACTICE_PUZZLE.redHerrings.has('LIME'))
  assert.deepEqual(PRACTICE_PROFILE, L.profile('medium'))
  let seen = 0
  t.steps.forEach((s, i) => {
    const acts = GL.actionsOf(s)
    if (!acts.length) return
    const g = PRACTICE_PUZZLE.groups[seen]
    assert.deepEqual(acts.map((a) => a.id), [...g.words.map((w) => `tile:${w}`), 'submit'], `step ${i}: four tiles of one group, then Submit`)
    // Submit does nothing until four tiles are selected, exactly like the game
    for (let k = 0; k < 4; k++) {
      const before = GL.stateAt(t, i, k)
      assert.equal(luReduce(before, 'submit'), before, `step ${i}: Submit with ${k} tiles selected changes nothing`)
      assert.equal(before.selected.length, k)
    }
    const four = GL.stateAt(t, i, 4)
    assert.deepEqual([...four.selected].sort(), [...g.words].sort())
    const done = GL.stateAt(t, i, 5)
    assert.deepEqual(done.solved, Array.from({ length: seen + 1 }, (_, k) => k), 'the group is solved the way the game solves it')
    assert.equal(done.mistakes, 0)
    assert.equal(L.submit(PRACTICE_PUZZLE, four).result, 'SOLVED')
    // the confirmation names the group that the game shows on its banner
    assert.ok(s.ok.includes(g.title), `step ${i}: ok names ${g.title}`)
    // the text names the four tiles, the pointer labels name the tile pressed
    for (const w of g.words) assert.ok(s.say.includes(w), `step ${i}: text names ${w}`)
    acts.slice(0, 4).forEach((a, k) => assert.equal(a.label, `Tap the ${g.words[k]} tile`))
    assert.equal(acts[4].label, 'Now press Submit')
    seen++
  })
  assert.equal(seen, 3, 'three groups are played, the last is left to read')
  const end = GL.stateAt(t, t.steps.length - 1, 0)
  assert.equal(end.solved.length, 3)
  assert.deepEqual([...tilesOf(end)].sort(), [...PRACTICE_PUZZLE.groups[3].words].sort(), 'the last four tiles are the last group')
  assert.ok(L.available(PRACTICE_PUZZLE, end).length === 4 && !L.isWon(end))
  // the overlap the lesson points at is real: LIME is a colour word too, and the colours group is already full without it
  assert.ok(!PRACTICE_PUZZLE.groups[0].words.includes('LIME') && PRACTICE_PUZZLE.groups[1].words.includes('LIME'))
  assert.match(t.steps[2].say, /LIME/)
  // numbers the text quotes are the game's own
  assert.match(t.steps[0].say, /4 mistakes/)
  assert.equal(L.MAX_MISTAKES, 4)
  assert.match(t.steps[2].say, /Easy and Medium/)
  assert.equal(L.profile('easy').closeFeedback && L.profile('medium').closeFeedback && !L.profile('hard').closeFeedback, true)
  // a wrong set costs a mistake in the practice rules too (the text promises that)
  let w = luInit()
  for (const x of ['RED', 'BLUE', 'GREEN', 'LIME']) w = luReduce(w, `tile:${x}`)
  w = luReduce(w, 'submit')
  assert.equal(w.mistakes, 1)
})

test('Linkup (guided): one lit control per step, the label names the tile or button, Next waits, the last step explains', () => {
  const t = TUTORIALS.linkup
  assert.deepEqual(GL.targetAt(t, 0, 0), { kind: 'next', label: 'Press Next' })
  assert.deepEqual(GL.targetAt(t, 1, 0), { kind: 'action', id: 'tile:RED', label: 'Tap the RED tile' })
  assert.equal(GL.canAdvance(t, 1, 0), false)
  assert.equal(GL.actResult(t, 1, 0, 'tile:RED'), 'done')
  assert.equal(GL.actResult(t, 1, 0, 'tile:CAT'), 'wrong')
  assert.equal(GL.actResult(t, 1, 0, 'submit'), 'wrong', 'Submit is not the lit control yet')
  assert.equal(GL.actResult(t, 1, 3, 'submit'), 'wrong', 'only the next tile counts, Submit comes after the fourth tile')
  assert.equal(GL.actResult(t, 0, 0, 'tile:RED'), 'ignore')
  assert.equal(GL.targetAt(t, t.steps.length - 1, 0).label, 'Press Play now')
  assert.equal(GL.actionsOf(t.steps.at(-1)).length, 0)
})

test('Linkup (guided) board: drawn with the game\'s own Tile, Banner and buttons; exactly one lit control; Submit is off until four tiles are selected', () => {
  const stage = read('src/components/tutorial/LinkupStage.jsx')
  assert.match(stage, /import \{ Banner, Tile \} from '\.\.\/puzzles\/linkup\/LinkupPuzzle\.jsx'/)
  assert.match(stage, /import \{ ActionButton \} from '\.\.\/puzzles\/word\/WordPuzzleUi\.jsx'/)
  assert.match(read('src/components/puzzles/linkup/LinkupPuzzle.jsx'), /export function Tile/)
  assert.match(read('src/components/puzzles/linkup/LinkupPuzzle.jsx'), /export function Banner/)
  const t = TUTORIALS.linkup
  const render = (i, p) => renderToStaticMarkup(React.createElement(LinkupStage, { state: GL.stateAt(t, i, p), step: t.steps[i], target: GL.targetAt(t, i, p), onAct: () => {} }))
  t.steps.forEach((s, i) => {
    const n = GL.actionsOf(s).length
    for (let p = 0; p <= n; p++) {
      const html = render(i, p)
      assert.equal(count(html, /animate-pulse/g), p < n ? 1 : 0, `step ${i}.${p}: lit controls`)
      assert.equal(count(html, /data-testid="tutorial-pointer"/g), p < n ? 1 : 0, `step ${i}.${p}: pointers`)
      const st = GL.stateAt(t, i, p)
      assert.equal(count(html, /aria-pressed=/g), 16 - 4 * st.solved.length, `step ${i}.${p}: one real tile per word still in play`)
      const submitDisabled = /<button[^>]*disabled=""[^>]*aria-label="Submit the four selected tiles"|<button[^>]*aria-label="Submit the four selected tiles"[^>]*disabled=""/.test(html)
      assert.equal(submitDisabled, st.selected.length !== 4, `step ${i}.${p}: Submit is off until four tiles are selected`)
    }
  })
  assert.match(render(1, 0), /Practice board: nothing here counts/)
  // the lit control on the first press is the RED tile
  const html = render(1, 0)
  assert.ok(/data-guided-target="tile:RED"/.test(html))
  // Submit is the lit control after the fourth tile, and then it is enabled
  const four = render(1, 4)
  assert.ok(/data-guided-target="submit"/.test(four))
  // an explaining step keeps its look-here region bright and dims the rest
  const look = render(5, 0)
  assert.ok(count(look, /opacity-45/g) === 0, 'tiles, mistakes and tools are all kept bright on the last step')
  assert.ok(count(render(0, 0), /opacity-45/g) >= 1, 'the tools are dimmed while the goal of the game is explained')
  // solved groups show the game's banner with its tier mark and name
  assert.match(render(3, 0), /● Easy/)
})
