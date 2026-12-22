import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  authoredMap, buildValidWords, canForm, computeTargets, dictionaryFromRaw, judgeWord, wordPoints,
  DEFAULT_TARGETS, MIN_WORD,
} from '../../src/components/puzzles/letterSetLogic.js'
import { isBlockedLetterSetWord, BLOCKED_COUNT } from '../../src/components/puzzles/letterSetBlocklist.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const pub = path.join(here, '../../public/word_puzzles')
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8')
const dictionary = dictionaryFromRaw({
  commonRaw: read('common_words.txt'),
  valid5Raw: read('valid5.txt'),
  extraRaw: read('letter_set_more_words.txt'),
})
const fixture = JSON.parse(fs.readFileSync(path.join(here, 'authored_best_case.json'), 'utf8')).puzzles

const STRIPE = 'STRIPE'.split('')
const ctx = (letters, authored = new Map(), dict = dictionary) => ({ letters, authored, dictionary: dict })
const judge = (w, c, found = []) => judgeWord(w, c, found)

test('owner report: RIPE, TRIPE and SIR are accepted for STRIPE even when the authored list lacks them', () => {
  const stripe = fixture.find((p) => p.letterSet === 'STRIPE')
  const authored = authoredMap(stripe.allWords.filter((w) => !['RIPE', 'TRIPE', 'SIR'].includes(w.word)))
  for (const w of ['ripe', 'tripe', 'sir']) {
    const r = judge(w, ctx(STRIPE, authored))
    assert.equal(r.ok, true, w)
  }
  // and with the old behaviour (no dictionary) they would have been rejected
  assert.equal(judge('ripe', ctx(STRIPE, authored, null)).ok, false)
})

test('STRIPE words from the report are accepted', () => {
  for (const w of ['RIPE', 'TRIPE', 'SIR', 'STRIPE', 'PRIEST', 'SPITE', 'STRIP', 'TRIPS', 'PIES', 'TIPS', 'PEST', 'SIRE', 'RIPEST']) {
    assert.deepEqual(judge(w, ctx(STRIPE)).ok, true, w)
  }
})

test('letter counts: SIRE ok, SIRES needs a second S', () => {
  assert.equal(judge('SIRE', ctx(STRIPE)).ok, true)
  const r = judge('SIRES', ctx(STRIPE))
  assert.deepEqual(r, { ok: false, reason: 'letters' })
  assert.equal(canForm('sires', STRIPE), false)
  assert.equal(canForm('sire', STRIPE), true)
  // duplicate tiles are honoured
  assert.equal(canForm('sees', 'SEEST'.split('')), true)
  assert.equal(canForm('seeds', 'SEEST'.split('')), false)
})

test('rejections are distinguished: letters, not a word, short, duplicate', () => {
  assert.deepEqual(judge('PLANT', ctx(STRIPE)), { ok: false, reason: 'letters' })
  assert.deepEqual(judge('PTIR', ctx(STRIPE)), { ok: false, reason: 'notword' })
  assert.deepEqual(judge('RIPT', ctx(STRIPE)), { ok: false, reason: 'notword' })
  assert.deepEqual(judge('IT', ctx(STRIPE)), { ok: false, reason: 'short' })
  assert.deepEqual(judge('', ctx(STRIPE)), { ok: false, reason: 'short' })
  assert.deepEqual(judge('PST', ctx(STRIPE)), { ok: false, reason: 'notword' }) // no vowel
  assert.deepEqual(judge('RIPE', ctx(STRIPE), ['RIPE']), { ok: false, reason: 'duplicate' })
  assert.equal(MIN_WORD, 3)
})

test('while the dictionary is loading only authored words pass, others report loading', () => {
  const authored = authoredMap(['RIPE'])
  assert.equal(judge('ripe', { letters: STRIPE, authored, dictionary: null, loading: true }).ok, true)
  assert.deepEqual(judge('tripe', { letters: STRIPE, authored, dictionary: null, loading: true }), { ok: false, reason: 'loading' })
  assert.deepEqual(judge('tripe', { letters: STRIPE, authored, dictionary: null, loading: false }), { ok: false, reason: 'notword' })
})

test('authored points are kept; other words score by length (generator formula)', () => {
  const authored = authoredMap([{ word: 'RIPE', points: 99 }, 'STRIP'])
  assert.equal(judge('ripe', ctx(STRIPE, authored)).points, 99)
  assert.equal(judge('strip', ctx(STRIPE, authored)).points, 10) // string entry: legacy default
  assert.equal(judge('tripe', ctx(STRIPE, authored)).points, wordPoints('tripe'))
  assert.deepEqual([3, 4, 5, 6].map((n) => wordPoints('a'.repeat(n))), [10, 13, 16, 19])
})

test('complete word set for STRIPE includes the owner words and nothing unspellable', () => {
  const all = buildValidWords({ letters: STRIPE, authored: new Map(), dictionary })
  for (const w of ['RIPE', 'TRIPE', 'SIR', 'STRIPE', 'PRIEST', 'RIPEST', 'TRIPES']) assert.ok(all.has(w), w)
  assert.ok(!all.has('SIRES'))
  for (const w of all.keys()) {
    assert.ok(canForm(w, STRIPE) && w.length >= 3, w)
    assert.ok(/[AEIOUY]/.test(w), w)
  }
  assert.ok(all.size >= 75 && all.size <= 95, `size ${all.size}`)
})

test('regression: every authored entry in the sample puzzles is accepted, with and without the dictionary', () => {
  assert.ok(fixture.length >= 20)
  let n = 0
  for (const p of fixture) {
    const authored = authoredMap(p.allWords)
    const found = []
    for (const w of p.allWords) {
      const lower = w.word.toLowerCase()
      if (isBlockedLetterSetWord(lower)) continue
      for (const d of [dictionary, null]) {
        const r = judgeWord(lower, { letters: p.letters, authored, dictionary: d }, [])
        assert.equal(r.ok, true, `${p.letterSet}/${w.word} (dict=${!!d})`)
        assert.equal(r.points, w.points, `${p.letterSet}/${w.word} keeps authored points`)
      }
      n++
    }
    // the complete set is a superset of the authored list
    const all = buildValidWords({ letters: p.letters, authored, dictionary })
    for (const w of p.allWords) if (!isBlockedLetterSetWord(w.word.toLowerCase())) assert.ok(all.has(w.word), `${p.letterSet}/${w.word}`)
    assert.ok(all.size >= authored.size * 0.9, p.letterSet)
    found.length = 0
  }
  assert.ok(n > 1000, `checked ${n} entries`)
})

test('blocked words are never accepted, even when the puzzle lists them', () => {
  const letters = 'SHITEAR'.split('')
  const authored = authoredMap(['SHIT', 'SHIRE', 'HEIST'])
  assert.deepEqual(judge('shit', ctx(letters, authored)), { ok: false, reason: 'notword' })
  const all = buildValidWords({ letters, authored, dictionary })
  assert.ok(!all.has('SHIT'))
  assert.ok(all.has('SHIRE') && all.has('HEIST'))
  for (const w of ['fuck', 'nigger', 'faggot', 'cunt', 'whore', 'porn', 'ass', 'rapist']) {
    assert.equal(isBlockedLetterSetWord(w), true, w)
    assert.equal(isBlockedLetterSetWord(w.toUpperCase()), true, w)
  }
  assert.ok(BLOCKED_COUNT > 100)
})

test('the blocklist does not catch innocent words the shared suffix rule would', () => {
  for (const w of ['butter', 'spicy', 'spices', 'spiced', 'jerky', 'cocky', 'cocker', 'luster', 'assert', 'class', 'passage', 'therapist', 'scrap', 'hello', 'shell']) {
    assert.equal(isBlockedLetterSetWord(w), false, w)
  }
  const letters = 'BUTTER'.split('')
  assert.equal(judge('butter', ctx(letters)).ok, true)
  assert.equal(judge('spices', ctx('SPICES'.split(''))).ok, true)
})

test('dictionary files: lowercase letters only, no blocked words, extra file is disjoint from common_words', () => {
  const extra = read('letter_set_more_words.txt').split('\n').filter(Boolean)
  const common = new Set(read('common_words.txt').split('\n').filter(Boolean))
  assert.ok(extra.length > 20000)
  for (const w of extra) {
    assert.ok(/^[a-z]{3,8}$/.test(w), w)
    assert.ok(!common.has(w), w)
    assert.ok(!isBlockedLetterSetWord(w), w)
  }
  assert.deepEqual([...extra], [...extra].sort())
})

test('authored medal targets are used as given (owner default: not raised when the word set grows)', () => {
  // authored: 40 words, targets 6 / 14 / 24; the complete set has 80 words: targets stay 6 / 14 / 24
  assert.deepEqual(computeTargets({ authoredTargets: { bronze: 6, silver: 14, gold: 24 }, authoredTotal: 40, total: 80 }), { bronze: 6, silver: 14, gold: 24 })
  // STRIPE: 63 authored words (10 / 23 / 38) grow to 85 complete words: still 10 / 23 / 38
  assert.deepEqual(computeTargets({ authoredTargets: { bronze: 10, silver: 23, gold: 38 }, authoredTotal: 63, total: 85 }), { bronze: 10, silver: 23, gold: 38 })
  // targets that are not the generator's shares are kept as well
  assert.deepEqual(computeTargets({ authoredTargets: { bronze: 4, silver: 10, gold: 30 }, authoredTotal: 40, total: 80 }), { bronze: 4, silver: 10, gold: 30 })
  // no authored targets at all (or no gold): the old fixed defaults
  assert.deepEqual(computeTargets({ authoredTargets: null, authoredTotal: 40, total: 80 }), DEFAULT_TARGETS)
  assert.deepEqual(computeTargets({ authoredTargets: {}, authoredTotal: 40, total: 80 }), DEFAULT_TARGETS)
  // the result is a copy, not the puzzle's own object
  const src = { bronze: 6, silver: 14, gold: 24 }
  assert.notStrictEqual(computeTargets({ authoredTargets: src, authoredTotal: 40, total: 80 }), src)
  // authored targets never exceed the words that exist
  for (const p of fixture) {
    const authored = authoredMap(p.allWords)
    const all = buildValidWords({ letters: p.letters, authored, dictionary })
    const tg = computeTargets({ authoredTargets: p.targets, authoredTotal: authored.size, total: all.size })
    assert.ok(tg.gold <= all.size && tg.bronze <= tg.silver && tg.silver <= tg.gold, p.letterSet)
  }
})

test('authoredMap tolerates strings, objects and junk', () => {
  const m = authoredMap(['ripe', { word: 'Tripe', points: 16 }, { word: '' }, null, 5, 'it\'s'])
  assert.deepEqual([...m.entries()], [['RIPE', 10], ['TRIPE', 16]])
  assert.equal(authoredMap(undefined).size, 0)
})

test('finishRound: Finish Early scores what was found and ends the round once (timer firing after does nothing)', async () => {
  const { finishRound } = await import('../../src/components/puzzles/letterSetLogic.js')
  const calls = []
  const onAnswer = (...a) => calls.push(a)
  const guard = { current: false }
  // the player found two words, then pressed Finish Early
  assert.equal(finishRound(guard, ['RIPE', 'TRIPE'], onAnswer), true)
  assert.deepEqual(calls, [[true, 'RIPE, TRIPE']])
  // the timer then runs out (or React calls the timer updater twice): no second result
  assert.equal(finishRound(guard, ['RIPE', 'TRIPE', 'SIR'], onAnswer), false)
  assert.equal(finishRound(guard, [], onAnswer), false)
  assert.equal(calls.length, 1)
})

test('finishRound: finishing with no words scores the same as the timer running out with none', async () => {
  const { finishRound } = await import('../../src/components/puzzles/letterSetLogic.js')
  const viaButton = []
  const viaTimer = []
  finishRound({ current: false }, [], (...a) => viaButton.push(a))
  finishRound({ current: false }, [], (...a) => viaTimer.push(a))
  assert.deepEqual(viaButton, [[false, '']])
  assert.deepEqual(viaButton, viaTimer)
})

test('earlyFinishMessage matches the Android Finish Early? wording', async () => {
  const { earlyFinishMessage } = await import('../../src/components/puzzles/letterSetLogic.js')
  const t = { bronze: 2, silver: 4, gold: 7 }
  assert.equal(earlyFinishMessage(7, t), '🥇 Gold level achieved! Amazing work!')
  assert.equal(earlyFinishMessage(4, t), '🥈 Silver level achieved! Going for gold?')
  assert.equal(earlyFinishMessage(2, t), '🥉 Bronze level achieved! Want to continue?')
  assert.equal(earlyFinishMessage(1, t), 'Keep playing to reach bronze target (2 words)')
})
