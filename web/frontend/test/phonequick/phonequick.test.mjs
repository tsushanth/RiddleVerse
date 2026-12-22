// Symbol Swipe, Pinball Physics and Color Shape Match: browser generators and rules follow the phone at every site level.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHONE_LEVELS, unifiedScore, levelOf } from '../../src/components/puzzles/phonequick/phoneLevels.js'
import { SYMBOLS, SWIPE_LEVELS, newSwipeGame, swipe, multiplierFor, swipeConfig } from '../../src/components/puzzles/phonequick/symbolSwipeLogic.js'
import { PINBALL_LEVELS, generatePinball, simulate, entrySpot, edgeSpots, isRightExit, pinballScore, SLASH, BACKSLASH } from '../../src/components/puzzles/phonequick/pinballLogic.js'
import { CM_LEVELS, generateChallenge, isRightAnswer, colorMatchConfig, CM_COLORS } from '../../src/components/puzzles/phonequick/colorMatchLogic.js'

function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) }
const LEVELS = [1, 2, 3, 4, 5]

test('shared phone table: five levels, harder each step', () => {
  for (let l = 2; l <= 5; l++) {
    const a = PHONE_LEVELS[l - 1], b = PHONE_LEVELS[l]
    assert.ok(b.timeLimit < a.timeLimit && b.lives <= a.lives && b.basePoints > a.basePoints)
  }
  assert.equal(levelOf('hard'), 3)
  assert.equal(unifiedScore({ correct: false, timeSpentMs: 0, level: 1, challengeComplexity: 1, streak: 0, challengesCompleted: 1 }), 0)
  // Beginner, complexity 1, streak 1, instant: 44 + 16 (speed) + 6 (type) + 5*5 (lives) = 91
  assert.equal(unifiedScore({ correct: true, timeSpentMs: 0, level: 1, challengeComplexity: 1, streak: 1, challengesCompleted: 1, puzzleType: 'symbolSwipe' }), 44 + 16 + 6 + 25)
})

test('Symbol Swipe: levels match the phone config, the sequence only uses the two chosen symbols', () => {
  assert.deepEqual(LEVELS.map((l) => SWIPE_LEVELS[l].symbolCount), [10, 15, 20, 25, 30])
  for (const l of LEVELS) {
    for (let seed = 1; seed < 50; seed++) {
      const g = newSwipeGame(l, lcg(seed))
      assert.notEqual(g.left.id, g.right.id)
      assert.equal(g.sequence.length, SWIPE_LEVELS[l].symbolCount)
      assert.ok(g.sequence.every((s) => s === g.left.id || s === g.right.id))
      assert.equal(g.lives, PHONE_LEVELS[l].lives)
    }
  }
  assert.equal(SYMBOLS.length, 8)
})

test('Symbol Swipe: right swipes win, wrong swipes cost lives, multiplier steps like the phone', () => {
  const g0 = newSwipeGame(1, lcg(9))
  let g = g0
  for (let i = 0; i < g0.sequence.length; i++) {
    const r = swipe(g, g.sequence[g.index] === g.left.id ? 'left' : 'right')
    assert.equal(r.ok, true); assert.ok(r.points > 0)
    g = r.state
  }
  assert.equal(g.over, 'won'); assert.equal(g.correct, g0.sequence.length)
  assert.deepEqual([1, 2, 3, 5, 10, 15].map(multiplierFor), [1, 1, 2, 3, 4, 5])
  // wrong every time: loses after `lives` swipes
  let h = newSwipeGame(4, lcg(3))
  for (let i = 0; i < swipeConfig(4).lives; i++) h = swipe(h, h.sequence[h.index] === h.left.id ? 'right' : 'left').state
  assert.equal(h.over, 'lost'); assert.equal(h.lives, 0)
  assert.equal(swipe(h, 'left').ok, null, 'no input after the end')
})

test('Pinball: phone simulation turns 90 degrees at each deflector', () => {
  // ball enters top of column 1 going down, hits / at (2,1): DOWN -> LEFT, leaves at (2,-1)
  const p = { size: 4, start: { row: 0, col: 1 }, direction: 'DOWN', deflectors: [{ row: 2, col: 1, type: SLASH }] }
  assert.deepEqual(simulate(p).exit, { row: 2, col: -1 })
  const q = { ...p, deflectors: [{ row: 2, col: 1, type: BACKSLASH }] }
  assert.deepEqual(simulate(q).exit, { row: 2, col: 4 })
  assert.deepEqual(entrySpot(p), { row: -1, col: 1 })
  // a deflector on the start cell turns the ball before it moves (phone order)
  const r = { size: 4, start: { row: 0, col: 0 }, direction: 'DOWN', deflectors: [{ row: 0, col: 0, type: BACKSLASH }] }
  assert.deepEqual(simulate(r).exit, { row: 0, col: 4 })
})

test('Pinball: every generated board has a tappable exit on the edge, at every level', () => {
  for (const l of LEVELS) {
    const cfg = PINBALL_LEVELS[l]
    for (let seed = 1; seed <= 400; seed++) {
      const p = generatePinball(l, lcg(seed * 7 + l))
      assert.equal(p.size, cfg.size); assert.equal(p.deflectors.length, cfg.deflectors)
      assert.equal(new Set(p.deflectors.map((d) => `${d.row},${d.col}`)).size, cfg.deflectors)
      const { exit } = simulate(p)
      assert.ok(exit, 'ball leaves the board')
      const spots = edgeSpots(p.size)
      assert.ok(spots.some((s) => s.row === exit.row && s.col === exit.col), 'exit is an edge spot')
      assert.notDeepEqual(exit, entrySpot(p), 'exit is not the (untappable) entry marker')
      assert.ok(isRightExit(p, exit))
    }
  }
  assert.equal(pinballScore({ correct: false }), 0)
})

test('Color Shape Match: challenge scenarios per level and judging', () => {
  assert.deepEqual(LEVELS.map((l) => CM_LEVELS[l].totalChallenges), [8, 10, 12, 15, 20])
  for (const l of LEVELS) {
    const seen = new Set()
    for (let seed = 1; seed <= 300; seed++) {
      const c = generateChallenge(l, lcg(seed * 13 + l))
      assert.equal(c.isMatch, c.word === c.shapeColorName, 'match exactly when the word names the shape colour')
      if (c.isMatch && c.ink !== c.shapeColor) seen.add('ink')
      if (!c.isMatch) seen.add('no')
      assert.equal(isRightAnswer(c, c.isMatch), true)
      assert.equal(isRightAnswer(c, !c.isMatch), false)
    }
    if (l === 1) assert.equal(seen.size, 0, 'Beginner: always a plain match (phone)')
    if (l === 2) assert.deepEqual([...seen], ['ink'], 'Easy: matches, sometimes in another ink')
    if (l >= 3) assert.equal(seen.size, 2)
  }
  assert.equal(CM_COLORS.length, 8)
  assert.equal(colorMatchConfig(5).lives, 2)
})
