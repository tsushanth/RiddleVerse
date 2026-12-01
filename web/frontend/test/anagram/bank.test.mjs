// The Anagram word bank: shape, uniqueness, safety and scrambles. English only.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { isBlocked } from '../../src/components/puzzles/word/lib/blocklist.js'
import { scrambleWord, clueLeaksAnswer } from '../../src/components/puzzles/anagram/anagramLogic.js'
import { createRng } from '../../src/components/puzzles/word/lib/prng.js'

const url = (p) => new URL(p, import.meta.url)
const bank = JSON.parse(fs.readFileSync(url('../../src/components/puzzles/anagram/anagramBank.json')))
const clues = JSON.parse(fs.readFileSync(url('../../src/components/puzzles/anagram/anagramClues.json')))
const common = new Set(fs.readFileSync(url('../../public/word_puzzles/common_words.txt'), 'utf8').split(/\r?\n/).map((w) => w.trim().toLowerCase()).filter(Boolean))
const RANGE = { easy: [4, 5], medium: [6, 7], hard: [8, 9] }
const all = Object.entries(bank).flatMap(([level, list]) => list.map(([w, c]) => ({ level, w, c })))
const sortLetters = (w) => w.split('').sort().join('')

test('every level has a pool of at least 150 words, 450 in total', () => {
  for (const level of Object.keys(RANGE)) assert.ok(bank[level].length >= 150, `${level}: ${bank[level].length}`)
  assert.ok(all.length >= 450)
  assert.deepEqual(Object.keys(bank).sort(), ['easy', 'hard', 'medium'])
})

test('no duplicate words, in a level or across levels', () => {
  const seen = new Set()
  for (const { w } of all) { assert.ok(!seen.has(w), `duplicate ${w}`); seen.add(w) }
})

test('no two words use the same letters (every answer is unique)', () => {
  const seen = new Map()
  for (const { w } of all) {
    const k = sortLetters(w)
    assert.ok(!seen.has(k), `${w} and ${seen.get(k)} are anagrams of each other`)
    seen.set(k, w)
  }
})

test('lengths follow the level and words are plain lowercase letters', () => {
  for (const { level, w } of all) {
    assert.match(w, /^[a-z]+$/)
    assert.ok(w.length >= RANGE[level][0] && w.length <= RANGE[level][1], `${w} (${w.length}) in ${level}`)
  }
})

test('every word is a common word (from the committed frequency list), not a plural of a shorter common word', () => {
  for (const { w } of all) {
    assert.ok(common.has(w), `${w} is not in common_words.txt`)
    assert.ok(!(w.endsWith('s') && !w.endsWith('ss') && common.has(w.slice(0, -1))), `${w} is a plural`)
  }
})

test('nothing offensive: neither the word nor any clue word is on the committed blocklist', () => {
  for (const { w, c } of all) {
    assert.ok(!isBlocked(w), `blocked answer ${w}`)
    for (const tok of c.toLowerCase().match(/[a-z]+/g) || []) assert.ok(!isBlocked(tok), `blocked word "${tok}" in clue for ${w}`)
  }
})

test('clues are short ASCII sentences that do not leak the answer', () => {
  for (const { w, c } of all) {
    assert.ok(c.length >= 8 && c.length <= 90, `${w}: clue length ${c.length}`)
    assert.match(c, /^[\x20-\x7e]+$/, `${w}: non-ASCII clue`)
    assert.equal(c, c.trim())
    assert.ok(!clueLeaksAnswer(c, w), `${w}: clue "${c}" leaks the answer`)
  }
})

test('the bank is exactly the committed clue file (rebuild with scripts/build-anagram-bank.mjs build)', () => {
  const fromBank = Object.fromEntries(all.map(({ w, c }) => [w, c]))
  for (const [w, c] of Object.entries(fromBank)) assert.equal(clues[w], c.trim(), `${w}`)
})

test('scrambles never equal the word, keep the letters, and are not trivial, over many seeds for every word', () => {
  for (const { w } of all) {
    for (let seed = 1; seed <= 12; seed++) {
      const s = scrambleWord(w, createRng(seed * 7919 + w.length).next)
      assert.notEqual(s.toLowerCase(), w)
      assert.equal(sortLetters(s.toLowerCase()), sortLetters(w))
      let fixed = 0
      for (let i = 0; i < w.length; i++) if (s[i].toLowerCase() === w[i]) fixed++
      assert.ok(fixed <= Math.max(1, Math.floor(w.length / 3)), `${w} -> ${s}: ${fixed} letters in place`)
      assert.ok(s[0].toLowerCase() !== w[0] || w.length >= 6, `${w} -> ${s}: first letter kept`)
      let prefix = 0
      while (prefix < w.length && s[prefix].toLowerCase() === w[prefix]) prefix++
      assert.ok(prefix <= (w.length <= 5 ? 0 : w.length <= 7 ? 1 : 2), `${w} -> ${s}: ${prefix} leading letters in place`)
    }
  }
})

test('scramble of a word made of one repeated letter or a two letter word cannot loop forever', () => {
  assert.equal(scrambleWord('aaaa', () => 0.3), 'AAAA')
  assert.equal(scrambleWord('ab', () => 0.1).length, 2)
  assert.equal(scrambleWord('', () => 0.5), '')
})
