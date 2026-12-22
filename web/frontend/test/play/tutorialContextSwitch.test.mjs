// The Context Switch tutorial against the real game: the practice round is one the game can show, the answer check is the
// game's own, every text it quotes exists on the real screen, and the one highlighted control per step is the control the text names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TUTORIALS } from '../../src/components/tutorial/tutorialData.js'
import { actionsOf, stateAt, targetAt, actResult, canAdvance, isLastStep, validateGuided } from '../../src/components/tutorial/guidedLogic.js'
import { ROUNDS, REWARD, init, reduce, isRight } from '../../src/components/tutorial/contextModel.js'
import { wordBank, isCorrectOption } from '../../src/components/puzzles/contextSwitchLogic.js'
import { tutorialSlugFor, TIMED_SLUGS } from '../../src/components/tutorial/tutorialMap.js'

const t = TUTORIALS.contextswitch
const file = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8')
const game = file('components/puzzles/ContextSwitchPuzzle.jsx')
const page = file('pages/PuzzlePage.jsx')
const stage = file('components/tutorial/ContextStage.jsx')
const diff = file('components/DifficultySelector.jsx')
const last = t.steps.length - 1
const meaningsOf = (word) => wordBank.find((w) => w.word === word).contexts.map((c) => c.meaning)

test('Context Switch has a guided tutorial that is valid, on the signed-in page, and timed (it only pulses, never opens over the clock)', () => {
  assert.ok(t && t.guided === true && t.stage === 'contextswitch')
  assert.deepEqual(validateGuided(t), [])
  assert.equal(t.steps.length, 6)
  assert.equal(tutorialSlugFor('contextswitch'), 'contextswitch')
  assert.equal(tutorialSlugFor('contextSwitch'), 'contextswitch')
  assert.ok(TIMED_SLUGS.has('contextswitch'))
  assert.match(game, /PuzzleTimer/)
})

test('practice round 1 is a round the real game can show: cast, the Actors sentence, three meanings of other words, one right answer', () => {
  const r = ROUNDS[0]
  const entry = wordBank.find((w) => w.word === r.word)
  const ctx = entry.contexts.find((c) => c.meaning === r.answer)
  assert.ok(ctx, 'the answer is one of the word\'s meanings in the game\'s bank')
  assert.equal(r.sentence, ctx.sentence, 'the sentence is the bank sentence for that meaning')
  assert.equal(r.options.length, 4)
  assert.deepEqual(r.options.filter((o) => isCorrectOption(o, r.answer)), [r.answer], 'exactly one option is right by the game\'s own check')
  for (const o of r.options.filter((x) => x !== r.answer)) {
    assert.ok(!meaningsOf(r.word).includes(o), `${o} is not a meaning of ${r.word}`)
    assert.ok(wordBank.some((w) => w.word !== r.word && w.contexts.some((c) => c.meaning === o)), `${o} is a meaning of another word, as the game builds its wrong answers`)
  }
  assert.deepEqual(r.options, ['Bird', 'Lightning', 'Actors', 'Machine'], 'same round and order as the real screen it was written from')
  assert.equal(r.timer, '0:20')
  assert.match(game, /p\.timer \|\| '0:20'/, 'the game\'s default clock')
  // round 2 is a valid round too
  const r2 = ROUNDS[1]
  const c2 = wordBank.find((w) => w.word === r2.word).contexts.find((c) => c.meaning === r2.answer)
  assert.equal(r2.sentence, c2.sentence)
  for (const o of r2.options.filter((x) => x !== r2.answer)) assert.ok(!meaningsOf(r2.word).includes(o))
  // the text says Bird, Lightning and Machine are meanings of other words: crane (Bird, Machine) and bolt (Lightning)
  assert.deepEqual(meaningsOf('crane'), ['Bird', 'Machine'])
  assert.ok(meaningsOf('bolt').includes('Lightning'))
  // and that cast can mean the actors, to throw, or a medical wrap
  assert.deepEqual(meaningsOf('cast'), ['Actors', 'To throw', 'Medical wrap'])
})

test('the practice replays on the game\'s rules: tapping C is right, one tap only, Next Puzzle needs an answer', () => {
  const s0 = init()
  assert.equal(isRight(s0), false)
  const s1 = reduce(s0, 'pick:2')
  assert.equal(isRight(s1), true)
  assert.equal(reduce(s1, 'pick:0'), s1, 'no second answer in a round (no undo)')
  assert.equal(reduce(s0, 'nextpuzzle'), s0, 'Next Puzzle only exists after an answer')
  assert.equal(reduce(s0, 'pick:9'), s0)
  const wrong = reduce(s0, 'pick:0')
  assert.equal(isRight(wrong), false, 'a wrong tap is judged wrong by the same check')
  const s2 = reduce(s1, 'nextpuzzle')
  assert.deepEqual(s2, { round: 1, picked: null })
  assert.equal(reduce(s2, 'nextpuzzle'), s2)
  // the tutorial walks exactly this
  assert.deepEqual(stateAt(t, 2, 1), s1)
  assert.deepEqual(stateAt(t, 3, 1), s2)
  assert.deepEqual(stateAt(t, last, 0), s2)
})

test('the rewards the text quotes are what the page gives for one right answer', () => {
  assert.deepEqual(REWARD, { score: 10, coins: 10, streak: 1 })
  assert.match(page, /const newScore = score \+ 10/)
  assert.match(page, /addCoins\(10,/)
  assert.match(page, /setStreak\(\(prev\) => prev \+ 1\)/)
  assert.match(page, /setStreak\(0\)/, 'a wrong answer resets the streak')
  assert.match(page, /\{streak > 0 && \(/, 'the badge only shows above 0')
  assert.match(page, /streak!/)
  assert.match(game, /setTimeout\(\(\) => onAnswer\(isCorrect, opt\), 1000\)/, 'the result follows an answer after about a second')
  assert.match(game, /onAnswer\(false, ''\)/, 'time up is a wrong answer with no answer given')
  assert.doesNotMatch(game, /disabled=\{false\}|Submit/, 'there is no Submit button')
})

test('every label the tutorial quotes is on the real screen', () => {
  const all = t.steps.map((s) => s.say).join(' ')
  for (const [text, where] of [
    ['What does the word mean in this context?', game], ['Correct! +10 points', page], ['coins earned', page], ['Incorrect', page],
    ['Your answer', page], ['Correct answer', page], ['Next Puzzle', page], ['Difficulty', diff],
  ]) {
    assert.ok(where.includes(text), `the real screen has "${text}"`)
  }
  assert.match(all, /What does the word mean in this context\?/)
  assert.match(all, /"Correct! \+10 points"/)
  assert.match(all, /"\+10 coins earned"/)
  assert.match(all, /"Incorrect"/)
  assert.match(all, /"Your answer"/)
  assert.match(all, /"Correct answer"/)
  assert.match(all, /"1 streak!"/)
  assert.match(all, /A, B, C and D/)
  // the Difficulty card: Easy first, every level open (no locks or coin prices)
  assert.deepEqual([...diff.matchAll(/label: '(\w+)'/g)].map((m) => m[1]), ['Easy', 'Medium', 'Hard', 'Expert', 'Master'])
  assert.doesNotMatch(diff, /cost|coins|Lock/)
  assert.match(all, /Medium, Hard, Expert and Master are one tap away/)
  assert.match(diff, /label: 'Easy'/)
  // the answers are lettered A to D by the game
  assert.match(game, /String\.fromCharCode\(65 \+ i\)/)
})

test('the practice board is drawn with the game\'s own parts, and the result banner repeats the page\'s markup', () => {
  assert.match(stage, /import \{ ContextSwitchBoard \} from '\.\.\/puzzles\/ContextSwitchPuzzle\.jsx'/)
  assert.match(stage, /import PuzzleTimer from '\.\.\/puzzles\/PuzzleTimer\.jsx'/)
  assert.match(stage, /import DifficultySelector from '\.\.\/DifficultySelector\.jsx'/)
  assert.match(game, /export function ContextSwitchBoard/)
  assert.match(game, /<ContextSwitchBoard/, 'the real game draws the same component')
  // markup the stage copies from PuzzlePage: if the page changes one of these, this fails and the stage must follow
  for (const s of [
    'rounded-xl p-4 text-center', 'bg-green-500/20 border border-green-500/30', 'bg-red-500/20 border border-red-500/30',
    'text-xl font-bold', 'text-yellow-400 font-semibold', 'text-yellow-400/70 text-sm', 'text-white/70', 'text-green-400',
    'w-full flex items-center justify-center gap-2 bg-purple-500 hover:bg-purple-600 text-white font-semibold py-3 rounded-xl transition-colors',
    'bg-orange-500/20 text-orange-400 px-3 py-1 rounded-full text-sm font-medium', 'glass rounded-2xl p-6 space-y-4',
    'font-semibold text-yellow-400 text-sm',
  ]) {
    assert.ok(page.includes(s), `PuzzlePage has: ${s}`)
    assert.ok(stage.includes(s), `ContextStage has: ${s}`)
  }
})

test('guided flow: one lit control per step, it is the control the text and the label name, Next is off while a press is pending', () => {
  const sayOf = (i) => t.steps[i].say
  // reading steps: the lit control is the tutorial's own Next
  for (const i of [0, 1, 4]) {
    assert.deepEqual(targetAt(t, i, 0), { kind: 'next', label: 'Press Next' })
    assert.equal(canAdvance(t, i, 0), true)
    assert.equal(actResult(t, i, 0, 'pick:2'), 'ignore', `step ${i + 1}: the board does nothing on a reading step`)
  }
  // step 3: option C, Actors
  assert.deepEqual(targetAt(t, 2, 0), { kind: 'action', id: 'pick:2', label: 'Tap option C' })
  assert.equal(canAdvance(t, 2, 0), false)
  assert.equal(actResult(t, 2, 0, 'pick:2'), 'done')
  for (const id of ['pick:0', 'pick:1', 'pick:3', 'nextpuzzle']) assert.equal(actResult(t, 2, 0, id), 'wrong', id)
  assert.equal(String.fromCharCode(65 + 2), 'C')
  assert.equal(ROUNDS[0].options[2], 'Actors')
  assert.match(sayOf(2), /Tap option C, Actors/)
  assert.equal(canAdvance(t, 2, 1), true)
  assert.equal(targetAt(t, 2, 1).kind, 'wait')
  // step 4: the Next Puzzle button
  assert.deepEqual(targetAt(t, 3, 0), { kind: 'action', id: 'nextpuzzle', label: 'Press Next Puzzle' })
  assert.match(sayOf(3), /Press Next Puzzle\.$/)
  assert.equal(canAdvance(t, 3, 0), false)
  assert.equal(actResult(t, 3, 0, 'pick:2'), 'wrong')
  assert.equal(actResult(t, 3, 0, 'nextpuzzle'), 'done')
  // the last step explains; its highlight is Play now
  assert.equal(actionsOf(t.steps[last]).length, 0)
  assert.equal(targetAt(t, last, 0).label, 'Press Play now')
  assert.equal(isLastStep(t, last), true)
  // exactly one thing is lit at every moment
  t.steps.forEach((s, i) => { for (let p = 0; p <= actionsOf(s).length; p++) assert.ok(['next', 'action', 'wait'].includes(targetAt(t, i, p).kind)) })
  // the confirmation after each press names what happened, never colour alone
  assert.match(t.steps[2].ok, /^Right: Actors turns green/)
  // the text never says "colour" alone: any colour word sits with the thing it describes
  for (const [i, s] of t.steps.entries()) for (const m of [s.say, s.ok || ''].join(' ').matchAll(/\b(green|red|yellow|purple|orange)\b/g)) {
    assert.ok(/(Actors turns green|turns red for a moment, then the card says)/.test([s.say, s.ok || ''].join(' ')), `step ${i + 1}: "${m[0]}" comes with words that say the same`)
  }
})

test('the stage lights one control, dims the rest, and never shows a demo button the player must not press', () => {
  assert.match(stage, /data-guided-target=\{id\}/)
  assert.match(stage, /\[&_button\]:cursor-default/, 'dimmed buttons look inert')
  assert.match(stage, /inert=""/, 'the Difficulty card and the Share button are inert')
  assert.match(stage, /Practice board: nothing here counts/)
  assert.match(stage, /Example only: a wrong answer/)
  assert.match(file('components/tutorial/GuidedPlayer.jsx'), /contextswitch: ContextStage/)
})
