// Dual Card: generation, conversions and fairness. The assertions re-derive every answer from the STRINGS printed on the
// cards (parsed back into numbers and converted with constants written out in this file), not from the generator's
// own bookkeeping, so a wrong factor, a rounding that flips a result or a misstated answer fails here.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CATEGORIES, STATS, UNITS, RATIO, HIDDEN_RATIO, COMMON_MIN_RATIO, TEMP_GAP_K, TIMERS,
  convert, formatQuantity, parseQuantity, normalizeDifficulty, getPool, buildPuzzle, drawPuzzle, createSession,
  makeRng, directionOf, readPayload, cardRows, entityOf, shownValue,
} from '../../src/components/puzzles/dualCardData.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const LEVELS = ['easy', 'medium', 'hard']
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b))
const statKeyByLabel = (label) => Object.keys(STATS).find((k) => STATS[k].label === label)
const ratio = (x, y) => Math.max(Math.abs(x), Math.abs(y)) / Math.min(Math.abs(x), Math.abs(y))

function allPuzzles(level) {
  const pool = getPool(level)
  const out = []
  for (const spec of [...pool.hidden, ...pool.units]) {
    for (const swap of [false, true]) out.push({ spec, swap, puzzle: buildPuzzle(spec, { swap, rng: makeRng(spec.key) }) })
  }
  return out
}

// ----- conversions -----------------------------------------------------------------------------------------------

test('conversion factors match the definitions', () => {
  assert.ok(near(convert(1, 'mi', 'km'), 1.609344))
  assert.ok(near(convert(1, 'ft', 'm'), 0.3048))
  assert.ok(near(convert(1, 'lb', 'kg'), 0.45359237))
  assert.ok(near(convert(1000, 'kg', 't'), 1))
  assert.ok(near(convert(100, 'kmh', 'mph'), 62.13711922373339))
  assert.ok(near(convert(1, 'mph', 'kmh'), 1.609344))
  assert.ok(near(convert(1, 'kn', 'kmh'), 1.852))
  assert.ok(near(convert(36, 'kmh', 'ms'), 10))
  assert.ok(near(convert(1, 'sqmi', 'km2'), 2.589988110336))
  assert.ok(near(convert(1, 'yr', 'd'), 365.25))
  assert.ok(near(convert(1, 'd', 'h'), 24))
})

test('temperature conversions, including negatives and round trips', () => {
  assert.equal(convert(100, 'C', 'F'), 212)
  assert.equal(convert(-40, 'C', 'F'), -40)
  assert.ok(near(convert(0, 'C', 'K'), 273.15))
  assert.ok(near(convert(-65, 'C', 'F'), -85))
  assert.ok(near(convert(464, 'C', 'F'), 867.2))
  for (const c of [-200, -65, 0, 15, 464]) assert.ok(near(convert(convert(convert(c, 'C', 'F'), 'F', 'K'), 'K', 'C'), c, 1e-9))
})

test('converting between different kinds throws', () => {
  assert.throws(() => convert(1, 'kg', 'km'))
})

test('format then parse returns the printed number for every style and unit kind', () => {
  const cases = [
    [17098246, 'km2'], [2589988, 'sqmi'], [146e6, 'people'], [394e3, 'people'], [1.43e9, 'people'], [8849, 'm'], [29032, 'ft'],
    [6650, 'km'], [4132, 'mi'], [100000, 'kg'], [220462, 'lb'], [100, 't'], [104, 'kmh'], [64.6, 'mph'], [-65, 'C'], [-85, 'F'], [273.15, 'K'],
    [57.9e6, 'km'], [4331, 'd'], [11.86, 'yr'], [0.042e9, 'people'],
  ]
  for (const [v, unit] of cases) {
    for (const form of ['plain', 'space', 'abbr', 'words']) {
      const q = formatQuantity(v, unit, { form, sig: 3 })
      const back = parseQuantity(q.text, UNITS[unit].kind)
      assert.ok(near(back.number, q.number, 1e-9), `${q.text} parsed ${back.number} expected ${q.number}`)
      if (unit !== 'people') assert.equal(back.unit, unit, q.text)
    }
  }
  assert.equal(formatQuantity(0.042e9, 'people', { form: 'words', scale: 'B' }).text, '0.042 billion')
  assert.equal(formatQuantity(1.43e9, 'people', { form: 'words', scale: 'M' }).text, '1,430 million')
  assert.equal(formatQuantity(8849, 'm', { sig: 4 }).text, '8,849 m')
  assert.equal(formatQuantity(-65, 'C').text, '-65°C')
})

// ----- the pool --------------------------------------------------------------------------------------------------

test('at least 4 categories (7 here) and 40+ distinct pairs per difficulty across the two variants', () => {
  assert.ok(CATEGORIES.length >= 4)
  assert.ok(CATEGORIES.map((c) => c.id).includes('countries') && CATEGORIES.map((c) => c.id).includes('animals') && CATEGORIES.map((c) => c.id).includes('planets'))
  for (const level of LEVELS) {
    const pool = getPool(level)
    const keys = new Set([...pool.hidden, ...pool.units].map((s) => s.key))
    assert.ok(keys.size >= 40, `${level}: ${keys.size}`)
    assert.ok(pool.hidden.length >= 20 && pool.units.length >= 20, level)
    const cats = new Set([...pool.hidden, ...pool.units].map((s) => s.cat))
    assert.ok(cats.size >= 4, `${level}: ${[...cats]}`)
  }
})

test('every puzzle: two distinct options, exactly one correct, and it is the right one (re-derived from the printed cards)', () => {
  for (const level of LEVELS) {
    for (const { spec, swap, puzzle } of allPuzzles(level)) {
      const where = `${level} ${spec.key} swap=${swap}`
      const q = JSON.parse(puzzle.question)
      assert.equal(puzzle.puzzleType, 'dualcard')
      assert.equal(puzzle.timer, TIMERS[level])
      assert.equal(puzzle.options.length, 2, where)
      assert.notEqual(puzzle.options[0], puzzle.options[1], where)
      assert.deepEqual([...puzzle.options].sort(), [q.cardA.name, q.cardB.name].sort(), where)
      const norm = (s) => s.toLowerCase().trim()
      assert.equal(puzzle.options.filter((o) => norm(o) === norm(puzzle.answer)).length, 1, `${where}: not exactly one correct option`)

      const d = directionOf(q.comparison, q.cardA)
      assert.ok(d, `${where}: unknown question ${q.comparison}`)
      const stat = STATS[d.stat]
      const valueOf = (card) => {
        const label = stat.label
        const text = card[label]
        assert.ok(text !== undefined, `${where}: card has no "${label}"`)
        const kind = UNITS[stat.unit].kind
        const parsed = parseQuantity(text, kind === 'plain' ? undefined : kind)
        // everything is compared in the stat's native unit; temperatures through kelvin
        const native = parsed.unit && parsed.unit !== 'people' ? convert(parsed.number, parsed.unit, stat.unit) : parsed.number
        return native
      }
      let va, vb
      if (spec.variant === 'hidden' && stat.derived) {
        // derived stats: recompute from the printed inputs, then it must also agree with the printed derived value
        const inputs = (card) => stat.derived.map((k) => {
          const st = STATS[k]
          const p = parseQuantity(card[st.label], UNITS[st.unit].kind === 'plain' ? undefined : UNITS[st.unit].kind)
          return p.number
        })
        va = stat.fn(...inputs(q.cardA))
        vb = stat.fn(...inputs(q.cardB))
        assert.ok(ratio(va, valueOf(q.cardA)) < 1.1 || Math.abs(va - valueOf(q.cardA)) < 0.06, `${where}: printed derived value disagrees`)
        assert.ok(ratio(vb, valueOf(q.cardB)) < 1.1 || Math.abs(vb - valueOf(q.cardB)) < 0.06, `${where}: printed derived value disagrees`)
      } else {
        va = valueOf(q.cardA)
        vb = valueOf(q.cardB)
      }
      const winnerName = (d.dir === 'max' ? va > vb : va < vb) ? q.cardA.name : q.cardB.name
      assert.equal(winnerName, puzzle.answer, `${where}: ${q.cardA.name}=${va} ${q.cardB.name}=${vb} ${q.comparison}`)
    }
  }
})

test('mixed units: both cards use different units or styles, values convert and compare correctly, never a near tie', () => {
  for (const level of LEVELS) {
    for (const { spec, puzzle } of allPuzzles(level).filter((x) => x.spec.variant === 'units')) {
      const q = JSON.parse(puzzle.question)
      assert.equal(q.variant, 'units')
      const st = STATS[spec.target]
      const kind = UNITS[st.unit].kind
      const pa = parseQuantity(q.cardA[st.label], kind)
      const pb = parseQuantity(q.cardB[st.label], kind)
      assert.ok(q.cardA[st.label] !== q.cardB[st.label])
      // different unit, or (population) a different number style
      assert.ok(pa.unit !== pb.unit || kind === 'count', `${spec.key}: same unit on both cards`)
      const a = convert(pa.number, pa.unit || 'people', pa.unit ? st.unit : 'people')
      const b = convert(pb.number, pb.unit || 'people', pb.unit ? st.unit : 'people')
      if (st.unit === 'C') {
        assert.ok(Math.abs(convert(a, 'C', 'K') - convert(b, 'C', 'K')) >= TEMP_GAP_K[level], `${spec.key}: temperature near tie`)
      } else {
        assert.ok(ratio(a, b) >= RATIO[level], `${spec.key} ${level}: ratio ${ratio(a, b)} below ${RATIO[level]}`)
        assert.ok(ratio(a, b) >= 1.25)
      }
      // the reveal normalises both to the native unit and agrees with the cards
      assert.ok(q.units && q.units.a && q.units.b && q.units.unit)
      const ra = parseQuantity(q.units.a, kind === 'count' ? 'count' : kind)
      const rb = parseQuantity(q.units.b, kind === 'count' ? 'count' : kind)
      const ea = entityOf(spec.cat, q.cardA.name === entityOf(spec.cat, spec.a).name ? spec.a : spec.b)
      assert.ok(ea)
      assert.ok(near(ra.number, a, 0.01) || near(ra.number, b, 0.01), `${spec.key}: reveal does not match the card`)
      assert.ok(near(rb.number, a, 0.01) || near(rb.number, b, 0.01))
    }
  }
})

test('easy units: exactly one card is in the native unit; hard can ask for the smaller one', () => {
  const easy = allPuzzles('easy').filter((x) => x.spec.variant === 'units' && x.spec.target !== 'pop')
  assert.ok(easy.length > 10)
  for (const { spec } of easy) {
    const native = STATS[spec.target].unit
    assert.equal([spec.ua, spec.ub].filter((u) => u === native).length, 1, spec.key)
  }
  const hard = getPool('hard').units
  assert.ok(hard.some((s) => s.dir === 'min') && hard.some((s) => s.dir === 'max'))
  assert.ok(getPool('easy').units.every((s) => s.dir === 'max'))
})

// ----- hidden values ---------------------------------------------------------------------------------------------

test('hidden values: fairness rule holds for every puzzle in every difficulty', () => {
  for (const level of LEVELS) {
    let decoyed = 0
    for (const { spec, swap, puzzle } of allPuzzles(level).filter((x) => x.spec.variant === 'hidden')) {
      const where = `${level} ${spec.key} swap=${swap}`
      const q = JSON.parse(puzzle.question)
      const cat = CATEGORIES.find((c) => c.id === spec.cat)
      const plan = cat.hidden[spec.planIndex]
      const target = STATS[spec.target].label
      const maskedA = q.hidden.a
      const maskedB = q.hidden.b
      // the item name is never masked; every masked key exists on the card
      for (const m of [...maskedA, ...maskedB]) assert.notEqual(m, 'name')
      for (const m of maskedA) assert.ok(m in q.cardA, where)
      for (const m of maskedB) assert.ok(m in q.cardB, where)
      // the asked stat is masked (easy: on one card; medium and hard: on both)
      const onA = maskedA.includes(target)
      const onB = maskedB.includes(target)
      if (level === 'easy') assert.equal(Number(onA) + Number(onB), 1, `${where}: easy masks the asked stat on exactly one card`)
      else assert.ok(onA && onB, `${where}: asked stat masked on both cards`)
      // inputs / clue stay visible on both cards
      for (const need of plan.requires) {
        const label = STATS[need].label
        assert.ok(!maskedA.includes(label) && !maskedB.includes(label), `${where}: required "${label}" is masked`)
        assert.ok(label in q.cardA && label in q.cardB, `${where}: required "${label}" missing`)
      }
      // basis-specific checks, on the printed numbers
      const num = (card, stat) => {
        const st = STATS[stat]
        const k = UNITS[st.unit].kind
        const p = parseQuantity(card[st.label], k === 'plain' ? undefined : k)
        return p.unit && p.unit !== 'people' ? convert(p.number, p.unit, st.unit) : p.number
      }
      const d = directionOf(q.comparison, q.cardA)
      assert.equal(d.stat, spec.target)
      if (plan.basis === 'derived') {
        const st = STATS[spec.target]
        const fa = st.fn(...st.derived.map((k) => num(q.cardA, k)))
        const fb = st.fn(...st.derived.map((k) => num(q.cardB, k)))
        assert.ok(ratio(fa, fb) >= HIDDEN_RATIO[level], `${where}: derived values too close (${fa} vs ${fb})`)
      } else if (plan.basis === 'clue') {
        const ca = num(q.cardA, plan.clue)
        const cb = num(q.cardB, plan.clue)
        const ta = num(q.cardA, spec.target)
        const tb = num(q.cardB, spec.target)
        assert.equal(Math.sign(ca - cb), Math.sign(ta - tb), `${where}: the visible clue points the wrong way`)
        assert.ok(ratio(ta, tb) >= HIDDEN_RATIO[level], where)
      } else {
        assert.equal(plan.basis, 'common')
        const ta = num(q.cardA, spec.target)
        const tb = num(q.cardB, spec.target)
        assert.ok(ratio(ta, tb) >= COMMON_MIN_RATIO, `${where}: common-knowledge gap below 3x`)
      }
      // sourced ranges never overlap (Nile/Amazon/Yangtze, Denali, Mont Blanc ... cannot be paired near each other)
      const A = entityOf(spec.cat, spec.a)
      const B = entityOf(spec.cat, spec.b)
      const ra = A.r[spec.target] || [shownValue(A, spec.target), shownValue(A, spec.target)]
      const rb = B.r[spec.target] || [shownValue(B, spec.target), shownValue(B, spec.target)]
      assert.ok(ra[1] < rb[0] || rb[1] < ra[0], `${where}: source ranges overlap`)
      assert.ok(q.explain && q.explain.length > 10)
      if (maskedA.length > 1 || maskedB.length > 1) decoyed++
    }
    // difficulty changes how much is masked: hard adds a decoy mask, easy/medium never do
    if (level === 'hard') assert.ok(decoyed > 0, 'hard has extra masks')
    else assert.equal(decoyed, 0, `${level} must mask only the asked stat`)
  }
})

test('the masked value is not printed anywhere a screen reader or a viewer would see it before the answer', () => {
  // The payload carries the true value so the reveal needs no second request; the component must not render it while masked.
  // (Rendering is checked in the SSR test below; here: the masked key exists and has a value to reveal.)
  const puzzle = allPuzzles('medium').find((x) => x.spec.variant === 'hidden').puzzle
  const q = JSON.parse(puzzle.question)
  const rows = cardRows(q.cardA, new Set(q.hidden.a))
  assert.ok(rows.some((r) => r.masked && r.value))
})

// ----- session / draws --------------------------------------------------------------------------------------------

test('no repeat of a pair+stat within 20 draws, for every difficulty and many seeds; mixes both variants', () => {
  for (const level of LEVELS) {
    for (let seed = 1; seed <= 25; seed++) {
      const rng = makeRng(seed * 7919)
      const s = createSession()
      const keys = []
      const variants = new Set()
      for (let i = 0; i < 20; i++) {
        const p = drawPuzzle(level, s, rng)
        const m = p.puzzleId.match(/^local-dual-(hidden|units)-(.+?)(?:-\d+)?$/)
        assert.ok(m, p.puzzleId)
        keys.push(m[2])
        variants.add(m[1])
        assert.equal(p.difficulty, level)
        assert.equal(p.timer, TIMERS[level])
      }
      assert.equal(new Set(keys).size, 20, `${level} seed ${seed}: repeat in ${keys.join(',')}`)
      if (seed === 1) assert.equal(variants.size, 2, 'both variants appear')
    }
  }
})
test('puzzle ids are unique per draw even when the pool is exhausted and starts over', () => {
  const s = createSession()
  const rng = makeRng(5)
  const total = getPool('easy').hidden.length + getPool('easy').units.length
  const ids = new Set()
  for (let i = 0; i < total + 30; i++) ids.add(drawPuzzle('easy', s, rng).puzzleId)
  assert.equal(ids.size, total + 30)
})

test('difficulty names and numbers map to the same timers the component always used', () => {
  assert.deepEqual([1, 2, 3, 'easy', 'Medium', 'HARD', undefined, 'zzz', '3'].map(normalizeDifficulty), ['easy', 'medium', 'hard', 'easy', 'medium', 'hard', 'medium', 'medium', 'hard'])
  assert.deepEqual(TIMERS, { easy: '0:30', medium: '0:20', hard: '0:15' })
})

test('difficulty changes the mix: easy asks only max questions with one native-unit card; hard has extra masks and min questions', () => {
  const e = getPool('easy')
  const h = getPool('hard')
  assert.ok(e.hidden.every((s) => s.dir === 'max'))
  assert.ok(h.hidden.some((s) => s.dir === 'min'))
  // stricter gaps on easy: its pool is a subset (by key) of medium's, which is a subset of hard's
  const keys = (p) => new Set([...p.hidden, ...p.units].map((s) => s.key))
  for (const k of keys(e)) assert.ok(keys(getPool('medium')).has(k), k)
  for (const k of keys(getPool('medium'))) assert.ok(keys(h).has(k), k)
})

// ----- old payloads ----------------------------------------------------------------------------------------------

test('old payload shape (no variant): same rows, nothing masked, no extras', () => {
  const old = {
    category: 'Countries',
    cardA: { name: 'Russia', area: '17.1M km²', pop: '144M', continent: 'Europe/Asia' },
    cardB: { name: 'Canada', area: '10M km²', pop: '38M', continent: 'North America' },
    comparison: 'Which has a larger area?',
  }
  const r = readPayload(old)
  assert.equal(r.variant, 'plain')
  assert.equal(r.hiddenA.size, 0)
  assert.equal(r.hiddenB.size, 0)
  assert.equal(r.units, null)
  assert.equal(r.explain, '')
  // exactly what the component used to compute inline
  const oldRows = Object.entries(old.cardA).filter(([k]) => k !== 'name')
  assert.deepEqual(cardRows(r.cardA, r.hiddenA).map((x) => [x.key, x.value]), oldRows)
  assert.ok(cardRows(r.cardA, r.hiddenA).every((x) => !x.masked))
  // a `hidden` field on a payload that is not marked as the hidden variant is ignored (never masks an old card)
  assert.equal(readPayload({ ...old, hidden: ['area'] }).hiddenA.size, 0)
  // plain string question falls back like before
  assert.equal(readPayload(null, 'Which is larger?').comparison, 'Which is larger?')
  assert.equal(readPayload(null, 'x').variant, 'plain')
})

test('old payload renders the same text as the original component (golden captured from main); new variants mask and reveal', async () => {
  const { createServer } = await import('vite')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const React = (await import('react')).default
  const root = path.resolve(here, '..', '..')
  const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  try {
    const Comp = (await server.ssrLoadModule('/src/components/puzzles/DualCardPuzzle.jsx')).default
    const strip = (h) => h.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')
    const golden = JSON.parse(fs.readFileSync(path.join(here, 'old-payload-golden.json'), 'utf8'))
    assert.equal(golden.length, 3)
    for (const g of golden) {
      const html = renderToStaticMarkup(React.createElement(Comp, { puzzle: g.puzzle, onAnswer() {} }))
      assert.equal(strip(html), g.text)
      assert.ok(!html.includes('hidden value') && !html.includes('Convert before'))
    }

    // hidden variant: masked cells say "hidden value" and the real value is absent from the markup
    const spec = getPool('medium').hidden.find((s) => s.target === 'density')
    const puzzle = buildPuzzle(spec, { rng: makeRng(1) })
    const q = JSON.parse(puzzle.question)
    const html = renderToStaticMarkup(React.createElement(Comp, { puzzle, onAnswer() {} }))
    assert.equal((html.match(/aria-label="hidden value"/g) || []).length, 2)
    assert.ok(!strip(html).includes(`|${q.cardA['People per km²']}|`) && !strip(html).includes(`|${q.cardB['People per km²']}|`), 'masked value leaked into the markup')
    assert.ok(html.includes('Some values are hidden'))

    // units variant: both cards show their own unit and the hint line is present
    const us = getPool('medium').units[0]
    const up = buildPuzzle(us, { rng: makeRng(2) })
    const uh = renderToStaticMarkup(React.createElement(Comp, { puzzle: up, onAnswer() {} }))
    assert.ok(uh.includes('Convert before you compare'))
    assert.ok(!uh.includes('hidden value'))

    // an empty puzzle (play page found nothing on the server) still triggers the local generator path without throwing
    renderToStaticMarkup(React.createElement(Comp, { puzzle: { puzzleId: 'local-dualcard-1', puzzleType: 'dualcard', question: '', answer: '', options: [], timer: '1:30', difficulty: 1 }, onAnswer() {} }))
  } finally {
    await server.close()
  }
})
