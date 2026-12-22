// Phone-game ports (Word Crypto, Discounts, Percentage, Tip Calculation, Purchasing, Progressive Reveal): every generated
// puzzle is valid and winnable at every site level, and the answer checks behave like the Android code they port.
import test from 'node:test'
import assert from 'node:assert/strict'
import { seededRng, round2 } from '../../src/components/puzzles/phoneports/levels.js'
import { generatePercentage, PERCENTAGE_TABLE } from '../../src/components/puzzles/phoneports/percentageLogic.js'
import { generateDiscounts, toggleSelection, discountScore } from '../../src/components/puzzles/phoneports/discountsLogic.js'
import { generateTip, tipBubbles, TIP_TABLE } from '../../src/components/puzzles/phoneports/tipLogic.js'
import { generatePurchasing, PER_YEAR, PURCHASING_TABLE } from '../../src/components/puzzles/phoneports/purchasingLogic.js'
import * as C from '../../src/components/puzzles/phoneports/cryptoLogic.js'
import { parseRevealRow, checkReveal, matchAnswer, revealScore, blurAt } from '../../src/components/puzzles/phoneports/revealLogic.js'
import { phonePortNames, phonePortPuzzle, phonePortsTypeMap } from '../../src/components/puzzles/phoneports/phonePortsRegistry.js'

const LEVELS = [1, 2, 3, 4, 5]
const NAMES = ['easy', 'medium', 'hard', 'expert', 'master']

test('Percentage: whole-number answer, base and percentage from the phone table, every level', () => {
  for (const level of LEVELS) {
    const rng = seededRng(level)
    const t = PERCENTAGE_TABLE[NAMES[level - 1]]
    for (let i = 0; i < 400; i++) {
      const q = generatePercentage(level, rng, new Set())
      assert.ok(t.percentages.includes(q.percentage))
      assert.ok(q.total >= t.range[0] && q.total <= t.range[1], `${q.total}`)
      assert.equal(q.answer, (q.total * q.percentage) / 100)
      assert.ok(Number.isInteger(q.answer))
    }
  }
})

test('Discounts: 3-5 items, distinct final prices, the order is cheapest first; tapping deselects later picks', () => {
  for (const level of LEVELS) {
    const rng = seededRng(10 + level)
    for (let i = 0; i < 300; i++) {
      const g = generateDiscounts(level, rng)
      assert.ok(g && g.items.length >= 3 && g.items.length <= 5)
      assert.equal(new Set(g.items.map((x) => x.finalPrice)).size, g.items.length)
      const prices = g.correctOrder.map((id) => g.items.find((x) => x.id === id).finalPrice)
      for (let k = 1; k < prices.length; k++) assert.ok(prices[k] > prices[k - 1])
      for (const it of g.items) {
        assert.ok(it.finalPrice > 0 && it.finalPrice <= it.originalPrice)
        if (it.discountPercentage != null) assert.equal(it.finalPrice, round2(it.originalPrice * (1 - it.discountPercentage / 100)))
      }
    }
  }
  assert.deepEqual(toggleSelection([3, 1, 2], 1), [3])
  assert.deepEqual(toggleSelection([3], 2), [3, 2])
  assert.ok(discountScore({ level: 1, timeSpentSec: 10, totalSec: 150, attempt: 1 }) > discountScore({ level: 1, timeSpentSec: 10, totalSec: 150, attempt: 3 }))
})

test('Tip Calculation: four different bubbles, exactly one is the tip on the shown bill', () => {
  for (const level of LEVELS) {
    const rng = seededRng(20 + level)
    const t = TIP_TABLE[NAMES[level - 1]]
    for (let i = 0; i < 400; i++) {
      const tip = generateTip(level, rng)
      assert.ok(tip.billAmount >= t.range[0] && tip.billAmount <= t.range[1])
      assert.equal(tip.correctTip, round2((tip.billAmount * tip.tipPercentage) / 100))
      const b = tipBubbles(tip.correctTip, level, rng)
      assert.equal(b.length, 4)
      assert.equal(new Set(b.map((x) => x.amount.toFixed(2))).size, 4)
      assert.equal(b.filter((x) => x.correct).length, 1)
      assert.equal(b.find((x) => x.correct).amount, tip.correctTip)
      assert.ok(b.every((x) => x.amount > 0))
    }
  }
})

test('Purchasing: yearly total from the shown payment, four different options, one right', () => {
  for (const level of LEVELS) {
    const rng = seededRng(30 + level)
    const t = PURCHASING_TABLE[NAMES[level - 1]]
    for (let i = 0; i < 400; i++) {
      const q = generatePurchasing(level, rng)
      assert.ok(Number.isInteger(q.payment) && q.payment >= t.range[0] && q.payment < t.range[1])
      assert.ok(t.frequencies.includes(q.frequency))
      assert.equal(q.yearlyTotal, q.payment * PER_YEAR[q.frequency])
      assert.equal(q.options.length, 4)
      assert.equal(new Set(q.options).size, 4)
      assert.ok(q.options.includes(q.yearlyTotal))
      assert.ok(q.options.every((o) => Number.isInteger(o) && o > 0))
    }
  }
})

const QUOTES = [
  'The only way to do great work is to love what you do',
  'Be the change you wish to see in the world.',
  'In the middle of difficulty lies opportunity',
  "Life is what happens when you're busy making other plans!",
  'Stay hungry, stay foolish',
  'Ça va? Déjà vu is a feeling', // accented letters are shown, never numbered
]

/** Play like a careful player: tap any open unsolved number, give it its letter; must end solved. */
function solve(p) {
  let mapping = C.initialMapping(p)
  let locked = new Set(p.locked)
  for (let guard = 0; guard < 100 && !C.isSolved(p, mapping); guard++) {
    const open = [...C.selectableNumbers(p, locked)].filter((n) => mapping[n] === undefined)
    if (!open.length) return false
    const n = open[0]
    mapping = { ...mapping, [n]: C.letterOfNumber(p, n) }
    locked = C.stillLocked(p, locked, mapping)
  }
  return C.isSolved(p, mapping)
}

test('Word Crypto: numbers are distinct, only A-Z letters are numbered, revealed letters are hidden ones, every puzzle can be solved', () => {
  for (const level of LEVELS) {
    for (const [qi, quote] of QUOTES.entries()) {
      for (let seed = 0; seed < 150; seed++) {
        const p = C.buildCrypto(quote, level, seededRng(seed * 31 + qi * 7 + level))
        assert.ok(p)
        const nums = Object.values(p.numberOf)
        assert.equal(new Set(nums).size, nums.length)
        assert.ok(nums.every((n) => n >= 1 && n <= 26))
        assert.ok(Object.keys(p.numberOf).every((c) => /^[A-Z]$/.test(c)))
        assert.ok(nums.length >= 3)
        assert.ok(p.revealed.every((c) => p.numberOf[c]))
        for (const pos of p.locked) assert.ok(p.deps[pos].length > 0, 'a locked cell always has neighbours that open it')
        assert.ok(solve(p), `${quote} level ${level} seed ${seed}`)
      }
    }
  }
  assert.equal(C.buildCrypto('a1', 1), null)
  assert.equal(C.cleanQuote("Don't  stop, 42 times!"), 'DONT STOP TIMES')
  assert.equal(C.authorOf('Quote by "Mahatma Gandhi"', ''), 'Mahatma Gandhi')
  assert.equal(C.authorOf('', 'Steve Jobs'), 'Steve Jobs')
})

// The live row shape (fetch-next-puzzle-ios/progressiverevelation), trimmed.
const ROW = {
  puzzleId: 'e5842ba9', puzzleType: 'progressiverevelation', difficulty: 'easy',
  question: JSON.stringify({
    category: 'science',
    clues: [
      { level: 1, difficulty: 'hardest', text: 'I am a framework of invention, arranged by the numbers 1 to 118.', hint: 'A scientific structure.' },
      { level: 2, difficulty: 'hard', text: "I am a testament to Dmitri's contribution to science.", hint: 'A Russian scientist.' },
      { level: 3, difficulty: 'medium', text: 'From Hydrogen to Oganesson, I encompass them all.', hint: 'Elements.' },
      { level: 4, difficulty: 'easy', text: 'Atoms are organized into rows and columns on me.', hint: 'A table in chemistry.' },
    ],
    image: { url: 'https://uujjodxicvifmiwlimob.supabase.co/storage/v1/object/public/puzzle-images/progressive-puzzles/x.jpg', blurLevels: [{ step: 1, blur: 25 }, { step: 2, blur: 18 }, { step: 3, blur: 12 }, { step: 4, blur: 6 }, { step: 5, blur: 0 }] },
    gameFlow: { totalSteps: 5, scoringSystem: { correctAtStep1: 100, correctAtStep2: 80, correctAtStep3: 60, correctAtStep4: 40, correctAtStep5: 20 } },
    timeLimit: 300000,
  }),
  answer: JSON.stringify({ correctAnswer: 'The Periodic Table' }),
}

test('Progressive Reveal: reads the stored row, blur per step, answer checks and points like the phone', () => {
  const r = parseRevealRow(ROW)
  assert.equal(r.correctAnswer, 'The Periodic Table')
  assert.equal(r.clues.length, 4)
  assert.equal(r.timeLimitSec, 300)
  assert.match(r.imageUrl, /^https:\/\/.*supabase/)
  assert.deepEqual([1, 2, 3, 4, 5].map((s) => blurAt(r, s)), [25, 18, 12, 6, 0])
  assert.equal(r.category, 'science')
  const famous = parseRevealRow({ ...ROW, question: ROW.question.replace('"science"', '"famous_people"') })
  assert.equal(famous.category, 'famous people') // stored with an underscore, shown as words
  assert.equal(parseRevealRow({ question: '{}', answer: '{}' }), null)
  assert.equal(parseRevealRow({ question: '', answer: '' }), null)

  const exact = checkReveal('the periodic table!', r.correctAnswer, 1, 1)
  assert.equal(exact.type, 'exact')
  assert.equal(revealScore(r, 1, exact), 100)
  assert.equal(checkReveal('periodic table', r.correctAnswer, 3, 1).type, 'partial')
  assert.equal(checkReveal('periodic tabel', r.correctAnswer, 1, 1).isMatch, true, 'Easy forgives a typo from the first clue')
  assert.equal(checkReveal('perodic tabel', r.correctAnswer, 4, 1).isMatch, false, 'Expert: no typos on early clues, no partial answers')
  assert.equal(checkReveal('perodic tabel', r.correctAnswer, 4, 3).isMatch, true, 'typos are forgiven from clue 3')
  assert.equal(checkReveal('Mendeleev', r.correctAnswer, 1, 4).isMatch, false)
  assert.equal(checkReveal('', r.correctAnswer, 1, 4).isMatch, false)
  assert.equal(matchAnswer('puppy', 'Dog').type, 'synonym')
  assert.equal(matchAnswer('wolves', 'wolf').isMatch, true)
  assert.ok(revealScore(r, 4, exact) < revealScore(r, 2, exact))
})

test('registry: phone keys alias the replaced renderer keys; names are the phone names; the page gets a level-carrying puzzle', () => {
  assert.deepEqual(phonePortsTypeMap, { percentages: 'percentage', discounts: 'discountprice', mathtipping: 'tipbubble', purchasing: 'subscription', progressiverevelation: 'progressivereveal' })
  for (const [k, name] of Object.entries(phonePortNames)) {
    assert.ok(name && name !== k && name.length > 3, k)
    const p = phonePortPuzzle(k, 3, 1)
    assert.equal(p.difficulty, 3)
    assert.equal(p.puzzleType, k)
  }
  assert.equal(phonePortNames.crypto, 'Word Crypto')
  assert.equal(phonePortNames.mathtipping, 'Tip Calculation')
  assert.equal(phonePortPuzzle('trivia', 1), null)
})
