// Builds the Anagram word bank: src/components/puzzles/anagram/anagramBank.json
//
//   node scripts/build-anagram-bank.mjs candidates   -> prints candidate words per level as JSON (authoring step)
//   node scripts/build-anagram-bank.mjs build        -> reads the committed clue file, validates, writes the bank
//
// Inputs (all committed): public/word_puzzles/common_words.txt (frequency-ordered, see wordLists.js for licence),
// src/components/puzzles/word/lib/blocklist.js, src/components/puzzles/anagram/anagramClues.json ({ word: clue }).
//
// The clue file is the vetted, human-readable source of truth. It was drafted once per candidate (a short, kid-safe
// definition that does not use the word or any word built on it) and is checked here and again by the unit tests:
//   - every word is lowercase a-z, in the level's length range, in the frequency list, not blocked, not a plural of a
//     shorter common word, and has no other common word made of the same letters (so the answer is unique);
//   - the clue does not leak the answer (see clueLeaksAnswer in anagramLogic.js), and neither the word nor the clue is on
//     the blocklists (word/lib/blocklist.js for profanity, anagram/anagramBlocklist.js for topics unsuited to children).
// Levels: easy = 4-5 letters, medium = 6-7, hard = 8-9. English only.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isBlocked } from '../src/components/puzzles/word/lib/blocklist.js'
import { clueLeaksAnswer } from '../src/components/puzzles/anagram/anagramLogic.js'
import { isExtraBlockedWord, isSensitiveClue } from '../src/components/puzzles/anagram/anagramBlocklist.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')
const COMMON = path.join(root, 'public/word_puzzles/common_words.txt')
const CLUES = path.join(root, 'src/components/puzzles/anagram/anagramClues.json')
const BANK = path.join(root, 'src/components/puzzles/anagram/anagramBank.json')

export const LEVELS = {
  easy: { min: 4, max: 5 },
  medium: { min: 6, max: 7 },
  hard: { min: 8, max: 9 },
}

const sortedLetters = (w) => w.split('').sort().join('')

function readCommon() {
  const seen = new Set()
  const list = []
  for (const line of fs.readFileSync(COMMON, 'utf8').split(/\r?\n/)) {
    const w = line.trim().toLowerCase()
    if (!/^[a-z]+$/.test(w) || seen.has(w)) continue
    seen.add(w)
    list.push(w)
  }
  return list
}

/** Words that are fine as answers by shape alone (before any human or model vetting). */
function eligible(word, commonSet, byLetters) {
  if (isBlocked(word) || isExtraBlockedWord(word)) return false
  if (!/[aeiouy]/.test(word)) return false
  if (new Set(word).size < Math.ceil(word.length / 2)) return false // "mamma", "bubbbb"
  if (word.endsWith('s') && !word.endsWith('ss') && commonSet.has(word.slice(0, -1))) return false // plural
  if (/(ing|ed|ly)$/.test(word) && word.length >= 6) return false // inflected forms make dull puzzles
  const sameLetters = byLetters.get(sortedLetters(word)) || []
  if (sameLetters.length > 1) return false // another common word has the same letters: the answer would not be unique
  return true
}

function candidates(perLevel) {
  const common = readCommon()
  const commonSet = new Set(common)
  const byLetters = new Map()
  for (const w of common) {
    const k = sortedLetters(w)
    if (!byLetters.has(k)) byLetters.set(k, [])
    byLetters.get(k).push(w)
  }
  // Optional: keep only words that exist in lower case in the system dictionary (drops names such as "john").
  let dict = null
  for (const p of ['/usr/share/dict/words', '/usr/share/dict/web2']) {
    if (fs.existsSync(p)) {
      dict = new Set(fs.readFileSync(p, 'utf8').split(/\r?\n/).filter((w) => /^[a-z]+$/.test(w)))
      break
    }
  }
  const out = {}
  for (const [level, { min, max }] of Object.entries(LEVELS)) {
    const list = common.filter((w) => w.length >= min && w.length <= max && eligible(w, commonSet, byLetters) && (!dict || dict.has(w)))
    out[level] = list.slice(0, perLevel[level])
  }
  return out
}

function build() {
  const clues = JSON.parse(fs.readFileSync(CLUES, 'utf8'))
  const common = readCommon()
  const commonSet = new Set(common)
  const byLetters = new Map()
  for (const w of common) {
    const k = sortedLetters(w)
    if (!byLetters.has(k)) byLetters.set(k, [])
    byLetters.get(k).push(w)
  }
  const rank = new Map(common.map((w, i) => [w, i]))
  const bank = { easy: [], medium: [], hard: [] }
  const rejected = []
  for (const [word, clue] of Object.entries(clues)) {
    const level = Object.entries(LEVELS).find(([, r]) => word.length >= r.min && word.length <= r.max)?.[0]
    const why =
      !level ? 'length' :
      !commonSet.has(word) ? 'not in frequency list' :
      !eligible(word, commonSet, byLetters) ? 'not eligible' :
      typeof clue !== 'string' || clue.trim().length < 8 || clue.length > 90 ? 'clue length' :
      /[^\x20-\x7e]/.test(clue) ? 'clue non-ascii' :
      clueLeaksAnswer(clue, word) ? 'clue leaks answer' :
      clue.split(/[^a-z]+/i).some((t) => t && isBlocked(t)) ? 'clue blocked word' :
      isExtraBlockedWord(word) ? 'sensitive word' :
      isSensitiveClue(clue) ? 'sensitive clue' :
      null
    if (why) { rejected.push(`${word}: ${why}`); continue }
    bank[level].push([word, clue.trim()])
  }
  for (const level of Object.keys(bank)) bank[level].sort((a, b) => rank.get(a[0]) - rank.get(b[0]))
  fs.writeFileSync(BANK, JSON.stringify(bank) + '\n')
  // Keep the clue file to the words that made it into the bank, so it stays the readable record of what ships.
  const kept = Object.fromEntries(Object.values(bank).flat().sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1)))
  fs.writeFileSync(CLUES, JSON.stringify(kept, null, 1) + '\n')
  const counts = Object.fromEntries(Object.entries(bank).map(([k, v]) => [k, v.length]))
  console.log('bank written', counts, 'rejected', rejected.length)
  for (const r of rejected) console.log('  rejected', r)
  return { bank, rejected }
}

const cmd = process.argv[2]
if (cmd === 'candidates') {
  const n = process.argv[3] ? Number(process.argv[3]) : 600
  console.log(JSON.stringify(candidates({ easy: n, medium: n, hard: n })))
} else if (cmd === 'build') {
  build()
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.error('usage: build-anagram-bank.mjs candidates [perLevel] | build')
  process.exit(2)
}
