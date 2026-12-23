// Drift guard: every web puzzle type is rendered through PuzzleRenderer with the payload the backend really stores for it
// (fixtures in test/play/fixtures, built from the generators and the Android parsers) and with the page's empty fallback
// puzzle, and must show its board or the friendly fallback, never a blank card, a raw JSON prompt or a timer alone.
// Games whose stored rows do not fit the component are listed in KNOWN_GAPS with the reason: they must still render without
// throwing (so the boundary is never needed for data), and the list is the to-do for the next fix. Add a game to the
// registries and this test fails until it renders.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as FA from './fixtures/generatorPayloadsA.mjs'
import * as FB from './fixtures/generatorPayloadsB.mjs'
import * as FC from './fixtures/storedShapePayloads.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
let server, R, S
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  R = await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')
  S = await server.ssrLoadModule('/src/components/puzzles/storedShapes.js')
})
after(async () => { await server?.close() })

const strip = (h) => h.replace(/<!-- -->/g, '')
const render = (type, puzzle) => strip(renderToStaticMarkup(React.createElement(R.default, { puzzleType: type, puzzle, onAnswer() {} })))
const interactive = (html) => (html.match(/<(button|input|select|textarea)\b|data-row=|role="button"|<canvas|role="group"/g) || []).length
const fallbackPage = (type) => ({ puzzleId: `local-${type}-1`, puzzleType: type, question: '', answer: '', hint: '', options: [], timer: '1:30', difficulty: 1 })

// Rows exactly as the backend stores them for the types that have a generator.
const payloads = { ...FA.payloads, ...FB.payloads }
const GRID = Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (_, c) => 'XZQJKV'[(r * 3 + c) % 6]))
const WORDS = ['CAT', 'DOG', 'BIRD']
WORDS.forEach((w, i) => [...w].forEach((ch, c) => { GRID[i][c] = ch }))
payloads.wordsearch = { puzzleId: 'ws-1', puzzleType: 'wordsearch', question: JSON.stringify({ matrix: GRID, words: WORDS.map((w) => ({ word: w, hint: `hint ${w}`, direction: 'horizontal', length: w.length })), width: 6, height: 6 }), answer: '[]', hint: '', difficulty: 'easy', options: [] }
payloads.cryptoword = { puzzleId: 'cw-1', puzzleType: 'crypto', question: 'Be the change you wish to see in the world.', answer: 'Mahatma Gandhi', hint: 'Quote by "Mahatma Gandhi"', difficulty: 'easy', options: [] }
payloads.colortextmatching = { ...FB.payloads.colortextmatching } // Android's config row, the only shape that exists

// Stored shapes the component cannot play yet (see fixtures notes for each). They must not throw and must show something.
const KNOWN_GAPS = {
  percentage: 'stored as "percentages", a type name the web never asks for, so no row reaches the component; the page plays the local generator (browser-smoke-tested)',
  discountprice: 'stored as "discounts" (never served) and a different game (rank by final price); the page plays the local generator',
  tipbubble: 'stored as "mathtipping" (never served), tipPercentage vs tipPercent, no total; the page plays the local generator',
  subscription: 'stored as "purchasing" (never served) and a different game (yearly total); the page plays the local generator',
  numbersum: 'Android stub is plain text',
  numbersequence: 'no backend generator; Android builds a tap game',
  mathexpression: 'no backend generator; the page generates an expression for the level (mathExpressionData.js, test/mathexpression)',
  triangledotmemory: 'Android config only',
  symmetry: 'Android draw game vs web pick-the-mirror',
  dualcard: 'Android stub, different game',
  colorshapematching: 'Android uses another key; local web game only',
  progressivereveal: 'stored type progressiverevelation is not mapped; hint carries the answer',
  qa: 'reached via storypuzzle/riddle rows',
}
// Lazy-loaded game families cannot render on the server; the headless-browser sweep covers them (see PR description).
const LAZY = new Set(['trail', 'pixellogic', 'tubetint', 'piecepack', 'crateshift', 'conduit', 'crowns', 'tilemerge', 'slidetiles', 'lightflip', 'safesweep', 'disctower', 'linkup', 'riddles'])

test('every registered game has a renderer and is covered here or in the lazy list', () => {
  const canon = [...new Set(Object.values(R.typeMap))].filter((c) => R.renderers[c])
  assert.ok(canon.length >= 60, `expected the full registry, got ${canon.length}`)
  for (const c of LAZY) assert.equal(typeof R.renderers[c], 'function', c)
  for (const c of Object.keys(KNOWN_GAPS)) assert.ok(R.renderers[c], `${c} in KNOWN_GAPS but not registered`)
})

const textOf = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
const rawJson = (text) => /\{"|\[\{|"question"/.test(text)
// Server render runs no effects, so games that build their board in an effect show only their frame here; the headless-browser
// sweep (PR description) checks those. What can be checked here: no throw, not just a timer, no raw JSON shown as the prompt.

test('the empty fallback puzzle the page serves when the API has none renders, never throws, never shows raw JSON', () => {
  const failures = []
  for (const c of new Set(Object.values(R.typeMap))) {
    if (!R.renderers[c] || LAZY.has(c)) continue
    let html
    try { html = render(c, fallbackPage(c)) } catch (e) { failures.push(`${c}: threw ${e.message.slice(0, 80)}`); continue }
    const text = textOf(html)
    if (text.length < 8) failures.push(`${c}: blank card`)
    if (rawJson(text)) failures.push(`${c}: raw JSON on screen: ${text.slice(0, 60)}`)
  }
  assert.deepEqual(failures, [])
})

test('stored generator payloads: no throw, and every game whose rows fit shows real content, not a timer or raw JSON', () => {
  const failures = []
  const gaps = []
  for (const [type, puzzle] of Object.entries(payloads)) {
    const canon = R.typeMap[puzzle.puzzleType] || R.typeMap[type] || type
    if (!R.renderers[canon] || LAZY.has(canon)) continue
    let html
    try { html = render(puzzle.puzzleType, puzzle) } catch (e) { failures.push(`${type}: threw ${e.message.slice(0, 80)}`); continue }
    const text = textOf(html).replace(/^\d+:\d\d\s*/, '')
    const good = text.length >= 20 && !rawJson(text) && !/Reload/.test(html)
    if (KNOWN_GAPS[type]) { gaps.push(`${type} (${good ? 'renders, not verified playable' : 'degenerate'}): ${KNOWN_GAPS[type]}`); continue }
    if (!good) failures.push(`${type}: nothing but a frame for its stored payload: "${text.slice(0, 60)}"`)
  }
  assert.deepEqual(failures, [])
  console.log(`known gaps, ${gaps.length}:\n  ${gaps.join('\n  ')}`)
})

test('games that only play server data show the friendly fallback when the page found no puzzle (no empty frame, no "null")', () => {
  assert.equal(R.isEmptyPuzzle(fallbackPage('trivia')), true)
  assert.equal(R.isEmptyPuzzle(payloads.trivia), false)
  for (const c of ['trivia', 'qa', 'anagram', 'antonymballoon', 'synonymgrouping', 'letterset', 'wordsnake', 'sentencetransitions', 'uniqueobject', 'memorystory', 'memorypreviouspair', 'memorysequencing']) {
    const html = render(c, fallbackPage(c))
    assert.match(html, />Reload</, c)
    assert.match(html, />Back to puzzles</, c)
  }
  // a real puzzle is never mistaken for an empty one
  assert.doesNotMatch(render('trivia', payloads.trivia), /Reload/)
})

test('Colour Match builds its rounds when the puzzle is the Android config or empty, and plays them', async () => {
  const D = await server.ssrLoadModule('/src/components/puzzles/colorTextData.js')
  for (const q of [payloads.colortextmatching.question, '', '{}', null]) {
    const r = D.normalizeColorText({ puzzleId: 'c1', question: q, answer: q === '' ? '' : 'generated', difficulty: 'easy', options: [] })
    assert.equal(r.mode, 'multi')
    assert.ok(r.items.length >= 5)
    assert.equal(r.items.length, r.answers.length)
    for (const [i, it] of r.items.entries()) {
      assert.equal(it.options.length, 4)
      assert.ok(it.options.includes(r.answers[i]), 'the right colour is one of the four options')
      assert.equal(new Set(it.options).size, 4)
    }
    const html = render('colortextmatching', { puzzleId: 'c1', puzzleType: 'colortextmatching', question: q, answer: '', options: [], difficulty: 'easy' })
    assert.equal((html.match(/<button/g) || []).length, 4, 'four colour buttons')
    assert.match(html, /What COLOR is the text displayed in\?/)
  }
  assert.equal(D.normalizeColorText({ puzzleId: 'c1', question: '{"totalQuestions": 15}', difficulty: 'easy' }).items.length, 15)
  assert.deepEqual(D.normalizeColorText({ puzzleId: 'a', question: '', difficulty: 'easy' }), D.normalizeColorText({ puzzleId: 'a', question: '', difficulty: 'easy' }), 'same id, same rounds')
  // a ready single question or ready items are left alone
  assert.equal(D.normalizeColorText({ puzzleId: 'a', question: 'What colour is the sky?', answer: 'blue', options: ['red', 'blue', 'green', 'pink'] }).mode, 'single')
  assert.equal(D.normalizeColorText({ puzzleId: 'a', question: JSON.stringify({ items: [{ text: 'RED', displayColor: 'blue', options: ['red', 'blue'] }] }), answer: JSON.stringify({ answers: ['blue'] }) }).items.length, 1)
})

// ---------------------------------------------------------------------------------------------------------------------
// Stored shapes the components could not read (PR: fix/web-stored-shape-games). Each stored row renders its board and a
// correct answer scores correct while a wrong one scores wrong. The components call the same pure functions
// (storedShapes.js) for the checks; the headless-browser smoke plays the real components.
// ---------------------------------------------------------------------------------------------------------------------

test('Conversion: the stored {value1,unit1,value2,unit2} row shows the question and checks the converted value, never "placeholder"', () => {
  const stored = payloads.conversion
  assert.equal(JSON.parse(stored.question).answer, 'placeholder', 'fixture is the real wrapper row (answer "placeholder" inside it, answer column empty)')
  assert.equal(stored.answer, '')
  const html = render('conversion', stored)
  const text = textOf(html)
  assert.match(text, /Miles to Kilometers/)
  assert.match(text, /150/)
  assert.match(text, /kilometers/)
  assert.ok(!rawJson(text), 'no raw JSON as the prompt')
  const n = S.normalizeStoredPuzzle('conversion', stored)
  assert.equal(n.puzzleId, stored.puzzleId)
  assert.equal(n.answer, '241.4')
  assert.ok(S.conversionMatch('241.4', n.answer) && S.conversionMatch('241', n.answer) && S.conversionMatch(' 240 ', n.answer))
  assert.ok(!S.conversionMatch('150', n.answer) && !S.conversionMatch('', n.answer) && !S.conversionMatch('placeholder', n.answer) && !S.conversionMatch('300', n.answer))
  // the "not equal" rows carry a wrong value2: the answer still comes from the units
  const wrong = FC.conversionRow({ value1: 150, unit1: 'miles', value2: 300, unit2: 'kilometers', comparison: 'not equal' })
  assert.equal(S.normalizeStoredPuzzle('conversion', wrong).answer, '241.4')
  // temperature, including 0 (a falsy value the component used to read as "no value")
  const t0 = S.normalizeStoredPuzzle('conversion', FC.conversionRow({ value1: 0, unit1: 'Celsius', value2: 32, unit2: 'Fahrenheit', comparison: 'equal' }))
  assert.equal(t0.answer, '32')
  assert.equal(JSON.parse(t0.question).value, 0)
  assert.match(textOf(render('conversion', FC.conversionRow({ value1: 0, unit1: 'Celsius', value2: 32, unit2: 'Fahrenheit', comparison: 'equal' }))), /Celsius to Fahrenheit/)
  assert.equal(S.normalizeStoredPuzzle('conversion', FC.conversionRow({ value1: 212, unit1: 'Fahrenheit', value2: 100, unit2: 'Celsius', comparison: 'equal' })).answer, '100')
  assert.equal(S.normalizeStoredPuzzle('conversion', FC.conversionRow({ value1: 2000, unit1: 'grams', value2: 70.55, unit2: 'ounces', comparison: 'equal' })).answer, '70.55')
  // small answers keep a meaningful tolerance (the old floor of 0.5 accepted 0 for 0.15 tons)
  assert.ok(!S.conversionMatch('0', '0.15') && S.conversionMatch('0.15', '0.15'))
  // unknown units and no trustworthy value2: build a local puzzle instead of a game that cannot be won
  const odd = S.normalizeStoredPuzzle('conversion', FC.conversionRow({ value1: 5, unit1: 'parsecs', value2: 9, unit2: 'furlongs', comparison: 'not equal' }))
  assert.equal(odd.question, ''); assert.equal(odd.answer, '')
  // a plain "placeholder" answer with a text question is never kept as the answer
  const text2 = S.normalizeStoredPuzzle('conversion', { puzzleId: 'x', question: 'Convert 5 km to miles', answer: 'placeholder', options: [] })
  assert.equal(text2.answer, '')
})

test('Average, Division, Subtraction: stored problem rows show a real question and compare numbers by value', () => {
  const avg = payloads.average, div = payloads.division, sub = payloads.subtraction
  assert.match(textOf(render('average', avg)), /÷ 5 = \?/)
  assert.ok(!rawJson(textOf(render('average', avg))))
  assert.match(textOf(render('division', div)), /72 ÷ 8 = \?/)
  assert.match(textOf(render('subtraction', sub)), /183 - 64 = \?/)
  const a = S.normalizeStoredPuzzle('average', avg), d = S.normalizeStoredPuzzle('division', div), u = S.normalizeStoredPuzzle('subtraction', sub)
  assert.deepEqual([a.answer, d.answer, u.answer], ['44', '9', '119'])
  assert.equal(a.question, 'Find the average of [42, 37, 51, 46, 44]')
  for (const [n, right, wrong] of [[a, ['44', '44.0', ' 44 '], ['4.4', '440', '43', '', 'abc']], [d, ['9'], ['90', '0.9', '8']], [u, ['119', '119.0'], ['1.19', '1190', '120']]]) {
    for (const g of right) assert.ok(S.numericMatch(g, n.answer), `${g} is right for ${n.answer}`)
    for (const g of wrong) assert.ok(!S.numericMatch(g, n.answer), `${g} is wrong for ${n.answer}`)
  }
  // decimals: the decimal point is not dropped any more (1.5 used to pass for 15, 100 for 1000)
  assert.ok(!S.numericMatch('1.5', '15') && !S.numericMatch('100', '1000') && !S.numericMatch('15', '1.5'))
  assert.ok(S.numericMatch('3.75', '3.8') && S.numericMatch('3.8', '3.8') && S.numericMatch('$13.5', '13.50') && S.numericMatch('15%', '15'))
  // a row with no usable numbers builds a local puzzle
  assert.equal(S.normalizeStoredPuzzle('average', { puzzleId: 'x', question: '{"numbers":[],"average":0}', answer: '', options: [] }).question, '')
  assert.equal(S.normalizeStoredPuzzle('division', { puzzleId: 'x', question: '{"problems":[[5,0,0]]}', answer: '', options: [] }).question, '')
})

test('Math Estimation: a stored numbers + sum row gets a prompt and four options, one of them the sum', () => {
  const p = payloads.mathestimation
  const n = S.normalizeStoredPuzzle('mathestimation', p)
  assert.equal(n.question, '23.47 + 18.9 + 41.25 + 9.76 + 31.08')
  assert.equal(n.answer, '124.46')
  assert.equal(n.options.length, 4)
  assert.equal(new Set(n.options).size, 4)
  assert.ok(n.options.includes(n.answer))
  assert.deepEqual(S.normalizeStoredPuzzle('mathestimation', p), n, 'same row, same options')
  const html = render('mathestimation', p)
  assert.equal((html.match(/<button/g) || []).length, 4)
  assert.match(textOf(html), /23\.47 \+ 18\.9/)
  assert.ok(!rawJson(textOf(html)))
})

test('Math Comparison: a stored sequence row plays its first pair and maps left/right/equal to > < =', () => {
  const p = payloads.mathcomparison
  const n = S.normalizeStoredPuzzle('mathcomparison', p)
  assert.deepEqual(JSON.parse(n.question), { left: '7 + 9', right: '12 + 3' })
  assert.equal(n.answer, '>')
  const html = textOf(render('mathcomparison', p))
  assert.match(html, /7 \+ 9/); assert.match(html, /12 \+ 3/)
  const eq = JSON.parse(p.question); eq.sequence = [{ leftValue: '4 + 4', rightValue: '2 × 4', leftNumeric: 8, rightNumeric: 8, correctAnswer: 'equal' }]
  assert.equal(S.normalizeStoredPuzzle('mathcomparison', { ...p, question: JSON.stringify(eq) }).answer, '=')
  eq.sequence = [{ leftValue: '1 + 1', rightValue: '9', correctAnswer: 'right' }]
  assert.equal(S.normalizeStoredPuzzle('mathcomparison', { ...p, question: JSON.stringify(eq) }).answer, '<')
  assert.equal(S.normalizeStoredPuzzle('mathcomparison', { ...p, question: JSON.stringify({ sequence: [] }) }).question, '')
})

test('Memory Story: with the answer column empty the correct items come from the question, and nothing passes by default', () => {
  const stored = FC.memoryStoryEmptyAnswer
  assert.equal(stored.answer, '')
  const n = S.normalizeStoredPuzzle('memorystory', stored)
  assert.deepEqual(JSON.parse(n.answer), ['🥚 eggs', '🌾 flour', '🥛 milk'])
  assert.match(textOf(render('memorystory', stored)), /Memorize this story/)
  assert.match(textOf(render('memorystory', stored)), /Emma is making pancakes/)
  const items = S.memoryStoryCorrectItems(n)
  assert.equal(S.gradeMemoryStory(['🥚 eggs', '🌾 flour', '🥛 milk'], items), true, 'all three')
  assert.equal(S.gradeMemoryStory(['🥚 eggs', '🥛 milk'], items), true, 'two of three')
  assert.equal(S.gradeMemoryStory(['🧈 butter', '🍯 honey', '🧄 garlic'], items), false, 'all wrong')
  assert.equal(S.gradeMemoryStory(['🥚 eggs'], items), false, 'one of three')
  assert.equal(S.gradeMemoryStory([], items), false, 'nothing picked')
  assert.equal(S.gradeMemoryStory(['🥚 eggs', '🌾 flour', '🥛 milk', '🧈 butter', '🍯 honey', '🧄 garlic'], items), false, 'picking every option is not recall')
  assert.equal(S.gradeMemoryStory(['eggs', 'FLOUR!'], items), true, 'case, emoji and punctuation do not matter')
  // the old bug: no correct items meant every submission passed
  assert.equal(S.gradeMemoryStory(['anything'], []), false)
  assert.equal(S.gradeMemoryStory([], []), false)
  // a non-Latin story still compares (the old \w strip turned every Cyrillic option into "" which matched everything)
  assert.equal(S.gradeMemoryStory(['молоко'], ['молоко', 'яйца']), true)
  assert.equal(S.gradeMemoryStory(['масло'], ['молоко', 'яйца']), false)
  // the fixture row whose answer column holds the array still works
  assert.deepEqual(JSON.parse(S.normalizeStoredPuzzle('memorystory', payloads.memorystory).answer), ['🥚 eggs', '🌾 flour', '🥛 milk'])
  // no answer anywhere, or an answer that is none of the options: the friendly fallback, not a game that cannot be failed
  for (const bad of [FC.memoryStoryNoAnswer, FC.memoryStoryAnswerNotInOptions]) {
    assert.equal(S.normalizeStoredPuzzle('memorystory', bad), null)
    const html = render('memorystory', bad)
    assert.match(html, />Reload</); assert.doesNotMatch(html, /Memorize this story/)
  }
})

test('Memory Previous Pair: the stored sequence + linkingNumbers row plays and checks each linking number', () => {
  const stored = payloads.memorypreviouspair
  const html = textOf(render('memorypreviouspair', stored))
  assert.match(html, /Screen 1 of 10/)
  assert.match(html, /Remember these animals/) // the phone's animal game (Memory Pairs), not numbers
  const n = S.normalizeStoredPuzzle('memorypreviouspair', stored)
  const screens = JSON.parse(n.question).screens
  assert.equal(screens.length, 10)
  assert.deepEqual(screens[0], [2, 5])
  const answers = JSON.parse(n.answer).correctAnswers
  const storedAnswers = JSON.parse(JSON.parse(stored.question).answer).linkingNumbers.map((l) => l.linkingNumber)
  assert.deepEqual(answers, storedAnswers, 'derived from the screens equals what the generator stored')
  assert.equal(answers.length, 9)
  assert.deepEqual(S.gradeLinkingAnswers(answers.map(String), answers), { correct: 9, total: 9, passed: true })
  const off = answers.map((a) => String(a === 1 ? 2 : 1))
  assert.equal(S.gradeLinkingAnswers(off.map((x, i) => (String(answers[i]) === x ? '9' : x)), answers).passed, false)
  assert.equal(S.gradeLinkingAnswers(['9', '9', '9', '9', '9', '9', '9', '9', '9'], answers).passed, false)
  assert.equal(S.gradeLinkingAnswers(['5'], []).passed, false, 'nothing to check never passes')
  // a row whose screens share no number cannot be checked
  const bad = JSON.stringify({ sequence: [{ screenNumber: 1, numbers: [1, 2] }, { screenNumber: 2, numbers: [3, 4] }] })
  assert.equal(S.normalizeStoredPuzzle('memorypreviouspair', { ...stored, question: bad }), null)
  assert.equal(S.normalizeStoredPuzzle('memorypreviouspair', fallbackPage('memorypreviouspair')), null)
})

test('Memory Pairs: a browser-generated puzzle reads through the stored-shape reader with its level, and renders animals', async () => {
  const L = await server.ssrLoadModule('/src/components/puzzles/phonememory/localPuzzles.js')
  for (const level of [1, 3, 5]) {
    const p = L.localPhonePuzzle('memorypreviouspair', level)
    const n = S.normalizeStoredPuzzle('memorypreviouspair', p)
    assert.ok(n, `level ${level} readable`)
    assert.equal(n.level, level)
    assert.deepEqual(JSON.parse(n.answer).correctAnswers, JSON.parse(p.answer).linkingNumbers.map((x) => x.linkingNumber))
    assert.match(textOf(render('memorypreviouspair', p)), /Remember these animals/)
  }
  assert.match(textOf(render('imagevortex', L.localPhonePuzzle('imagevortex', 2))), /Tap the image to start/)
  assert.match(textOf(render('symbolswipe', L.localPhonePuzzle('symbolswipe', 1))), /Symbol Swipe|swipe/i)
  assert.match(textOf(render('pinballdeflector', L.localPhonePuzzle('pinballdeflector', 3))), /Memorize deflector positions/)
  // Easy keeps the deflectors on the board while the player predicts (no memory step); Medium and up show them first.
  const easy = render('pinballdeflector', L.localPhonePuzzle('pinballdeflector', 1))
  assert.match(textOf(easy), /Select where the ball will end up/)
  assert.equal((easy.match(/data-deflector=/g) || []).length, 2)
  assert.equal((render('pinballdeflector', L.localPhonePuzzle('pinballdeflector', 3)).match(/data-deflector=/g) || []).length, 4)
  assert.match(textOf(render('colormatching', L.localPhonePuzzle('colormatching', 5))), /YES/)
})

test('Memory Sequencing: the correct order is the items sorted by correctOrder, however the row lists them', () => {
  const stored = payloads.memorysequencing
  const html = textOf(render('memorysequencing', stored))
  assert.match(html, /Early Inventions/)
  const n = S.normalizeStoredPuzzle('memorysequencing', stored)
  const order = JSON.parse(n.answer)
  assert.deepEqual(order, ['The telephone', 'The light bulb', 'The automobile', 'The airplane', 'Commercial radio', 'Television'])
  // items listed out of order in the row
  const q = JSON.parse(stored.question); q.items = [...q.items].reverse()
  assert.deepEqual(JSON.parse(S.normalizeStoredPuzzle('memorysequencing', { ...stored, question: JSON.stringify(q) }).answer), order)
  assert.deepEqual(S.gradeOrder(order, order), { correct: 6, total: 6, passed: true })
  assert.equal(S.gradeOrder([...order].reverse(), order).passed, false)
  assert.equal(S.gradeOrder([...order].reverse(), order).correct, 0)
  assert.equal(S.gradeOrder(order.map((x) => x.toUpperCase()), order).passed, true, 'case does not matter')
  assert.equal(S.gradeOrder(['a'], []).passed, false)
  // an answer column in the component's own shape still works when the items carry no correctOrder
  const noOrder = { ...q, items: q.items.map(({ correctOrder, ...i }) => i) }
  assert.deepEqual(JSON.parse(S.normalizeStoredPuzzle('memorysequencing', { ...stored, question: JSON.stringify(noOrder), answer: JSON.stringify(order) }).answer), order)
  // no order anywhere: friendly fallback
  assert.equal(S.normalizeStoredPuzzle('memorysequencing', { ...stored, question: JSON.stringify(noOrder), answer: '' }), null)
  assert.equal(S.normalizeStoredPuzzle('memorysequencing', fallbackPage('memorysequencing')), null)
})

test('Memory Squares reads the generator shape (size + [row, col] positions)', () => {
  const html = render('memorysquares', payloads.memorysquares)
  assert.match(html, /Remember the 4 highlighted squares/)
})

test('a failed game chunk is retried, then the page reloads once, then the error reaches the boundary', async () => {
  const L = await server.ssrLoadModule('/src/utils/lazyWithRetry.js')
  const chunkErr = () => new TypeError('Failed to fetch dynamically imported module: https://x/assets/ConduitGame-abc.js')
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) } }
  const base = () => ({ sleep: async () => {}, storage: mem(), reloads: 0 })
  // transient: fails twice, third try works, no reload
  { let n = 0; const d = base(); d.reload = () => { d.reloads++ }
    const v = await L.importWithRecovery(async () => { if (++n <= 2) throw chunkErr(); return 'ok' }, d)
    assert.equal(v, 'ok'); assert.equal(d.reloads, 0) }
  // persistent: reloads once and never settles (the page is going away)
  { const d = base(); d.reload = () => { d.reloads++ }
    const out = await Promise.race([L.importWithRecovery(async () => { throw chunkErr() }, d), new Promise((r) => setTimeout(() => r('pending'), 50))])
    assert.equal(out, 'pending'); assert.equal(d.reloads, 1)
    // a second failure inside the window surfaces the error instead of reloading again
    await assert.rejects(L.importWithRecovery(async () => { throw chunkErr() }, d), /dynamically imported module/)
    assert.equal(d.reloads, 1) }
  // other errors are not retried or reloaded
  { const d = base(); d.reload = () => { d.reloads++ }; let n = 0
    await assert.rejects(L.importWithRecovery(async () => { n++; throw new Error('boom') }, d), /boom/)
    assert.equal(n, 1); assert.equal(d.reloads, 0) }
  assert.ok(L.isChunkLoadError(new Error('error loading dynamically imported module')))
  assert.ok(!L.isChunkLoadError(new Error('Objects are not valid as a React child')))
})
