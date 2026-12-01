// The Anagram hint ladder must help without ever printing the word. Checked against every word of the bank at every level,
// and against the kind of server hint that caused the bug ("do one's shopping" for SHOP, "invest with or as with a body" for BODY).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { clueLeaksAnswer, sanitizeClue, hintLadder, hintsShown } from '../../src/components/puzzles/anagram/anagramLogic.js'

const bank = JSON.parse(fs.readFileSync(new URL('../../src/components/puzzles/anagram/anagramBank.json', import.meta.url)))
const entries = Object.entries(bank).flatMap(([level, list]) => list.map(([w, c]) => ({ level, w, c })))
const lettersOnly = (s) => s.toLowerCase().replace(/[^a-z]/g, '')

test('bank is not empty (so the loops below are not vacuous)', () => {
  assert.ok(entries.length >= 450, `only ${entries.length} entries`)
})

test('no level of the ladder contains the answer or equals it, for every word of the bank', () => {
  for (const { w, c } of entries) {
    const ladder = hintLadder(w, c)
    assert.ok(ladder.length >= 3, `${w}: ladder too short`)
    for (const [i, text] of ladder.entries()) {
      const t = text.toLowerCase()
      assert.ok(!t.includes(w), `${w}: level ${i + 1} contains the word: ${text}`)
      if (i === 0) assert.ok(!lettersOnly(text).includes(w), `${w}: clue spells the word with spaces or hyphens`)
      assert.notEqual(t.trim(), w)
      assert.notEqual(text.trim().toUpperCase(), w.toUpperCase())
    }
  }
})

test('the pattern level hides at least two letters and the first/last levels only show those letters', () => {
  for (const { w, c } of entries) {
    const ladder = hintLadder(w, c)
    const W = w.toUpperCase()
    assert.equal(ladder[1], `It starts with ${W[0]}.`)
    assert.equal(ladder[2], `It starts with ${W[0]} and ends with ${W[W.length - 1]}.`)
    if (w.length >= 6) {
      const pattern = ladder[3].split(' ')
      assert.equal(pattern.length, w.length)
      const shown = pattern.filter((ch) => ch !== '_').length
      assert.equal(shown, 3, `${w}: ${ladder[3]}`)
      pattern.forEach((ch, i) => { if (ch !== '_') assert.equal(ch, W[i]) })
    } else assert.equal(ladder.length, 3)
  }
})

test('the first rung is the stored clue, unchanged, for every bank word', () => {
  for (const { w, c } of entries) assert.equal(hintLadder(w, c)[0], `Clue: ${c}`)
})

test('server-style hints that contain the word are masked or dropped, never shown', () => {
  const cases = [
    ['SHOP', "do one's shopping"],
    ['BODY', 'invest with or as with a body'],
    ['STEP', 'shift or move by taking a step'],
    ['HAND', 'place into the hands or custody of'],
    ['MESSAGE', 'send a message to'],
    ['COMPLETE', 'come or bring to a finish or an end, to complete'],
    ['DISCUSSION', 'an extended communication dealing with some particular topic; to discuss'],
    ['total', 'The TOTAL amount, totally'],
  ]
  for (const [answer, hint] of cases) {
    assert.ok(clueLeaksAnswer(hint, answer), `${answer}: should be flagged`)
    for (const text of hintLadder(answer, hint)) {
      assert.ok(!text.toLowerCase().includes(answer.toLowerCase()), `${answer}: leaked in "${text}"`)
      if (text.startsWith('Clue: ')) assert.ok(!clueLeaksAnswer(text.slice(6), answer), `${answer}: "${text}" still leaks`)
    }
  }
})

test('a clue that is mostly the word falls back to the length; filler "N-letter word" is not a clue', () => {
  assert.equal(hintLadder('SHOP', 'shop shops shopping')[0], 'It has 4 letters.')
  assert.equal(hintLadder('MENISCUS', '8-letter word')[0], 'It has 8 letters.')
  assert.equal(hintLadder('EDITOR', '')[0], 'It has 6 letters.')
  assert.equal(hintLadder('EDITOR', undefined)[0], 'It has 6 letters.')
})

test('masking keeps the rest of a clue that only has one leaking word', () => {
  assert.equal(sanitizeClue('a person who will edit a long text, the editor', 'EDITOR'), 'a person who will ____ a long text, the ____')
  assert.equal(sanitizeClue('send a message to', 'message'), 'send a ____ to')
  assert.equal(sanitizeClue('shop shops shopping', 'shop'), '')
})

test('case does not matter and non-letters in the answer are ignored', () => {
  for (const a of ['Planet', 'PLANET', 'planet', ' planet ']) {
    const l = hintLadder(a, 'The Planet we live on, planets')
    assert.equal(l[1], 'It starts with P.')
    for (const t of l) assert.ok(!t.toLowerCase().includes('planet'), t)
  }
})

test('tiny answers never reveal everything', () => {
  assert.deepEqual(hintLadder('ox', ''), ['It has 2 letters.'])
  assert.deepEqual(hintLadder('', 'x'), [])
  const l3 = hintLadder('cat', 'a small pet that purrs')
  assert.equal(l3.length, 2) // clue + first letter; first-and-last would leave one letter
  for (const t of l3) assert.ok(!t.toLowerCase().includes('cat'))
})

test('hintsShown opens the ladder one rung at a time', () => {
  const w = 'planet', c = 'a world that orbits a star'
  assert.equal(hintsShown(w, c, 0).length, 0)
  assert.equal(hintsShown(w, c, 2).length, 2)
  assert.equal(hintsShown(w, c, 99).length, hintLadder(w, c).length)
  assert.equal(hintsShown(w, c, -3).length, 0)
})

test('the component prints hints only from the ladder (no raw puzzle.hint or standing clue line)', () => {
  const src = fs.readFileSync(fileURLToPath(new URL('../../src/components/puzzles/AnagramPuzzle.jsx', import.meta.url)), 'utf8')
  assert.ok(!/\{\s*puzzle\.hint\s*\}/.test(src), 'puzzle.hint printed directly')
  assert.ok(!/\{\s*clue\s*\}/.test(src), 'clue printed directly')
  assert.ok(/hintLadder\(/.test(src))
  assert.ok(!/\{\s*(answer|puzzle\.answer)\s*\}/.test(src), 'answer printed')
})
