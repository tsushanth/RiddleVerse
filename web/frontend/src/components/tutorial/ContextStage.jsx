import { SkipForward, Check, X, Trophy } from 'lucide-react'
import { ContextSwitchBoard } from '../puzzles/ContextSwitchPuzzle.jsx'
import PuzzleTimer from '../puzzles/PuzzleTimer.jsx'
import DifficultySelector from '../DifficultySelector.jsx'
import ShareButton from '../ShareButton.jsx'
import { REWARD, roundOf, isRight } from './contextModel.js'
import { Pointer } from './GuidedParts.jsx'

const DIM = 'opacity-45'
// Static class strings (Tailwind only builds what it can read): dims one part of the round's card.
const DIM_PART = {
  label: '[&_[data-part=label]]:opacity-45',
  word: '[&_[data-part=word]]:opacity-45',
  sentence: '[&_[data-part=sentence]]:opacity-45',
  prompt: '[&_[data-part=prompt]]:opacity-45',
  options: '[&_[data-part=options]]:opacity-45',
}
const noop = () => {}

/**
 * The Context Switch practice board: the signed-in puzzle page as it really looks (counters, Difficulty card, streak badge, the
 * round card), with the round drawn by the game's own ContextSwitchBoard, clock (PuzzleTimer) and Difficulty card. The result
 * banner and the Next Puzzle button repeat the markup of pages/PuzzlePage.jsx (test/play/tutorial.test.mjs keeps them equal).
 * Props: state (contextModel), step (`look` lists the regions kept bright: header, difficulty, streak, timer, word, sentence,
 *        prompt, options, result; `show` is 'result' for the right-answer result or 'wrong' for the wrong-answer example),
 *        target ({ kind, id, label } from guidedLogic), onAct(id) (every control reports a press; the player decides what it means).
 * Exactly one control is lit and pressable; every other control is dimmed and does nothing.
 */
export default function ContextStage({ state, step, target, onAct }) {
  const look = step.look
  const bright = (region) => !look || look.includes(region)
  const wrapRegion = (region, node, inert) => (
    <div className={`transition-opacity ${bright(region) ? '' : DIM}`} {...(inert ? { inert: '' } : {})}>{node}</div>
  )
  const isTarget = (id) => target.kind === 'action' && target.id === id
  // A control: lit (ring, pulse, label) when it is the target, otherwise dimmed and inert. The label sits above its right end,
  // clear of the answer's own text.
  const lit = (id, node, round) => (
    <span className="relative block" data-guided-target={id}>
      <span aria-hidden="true" className={`pointer-events-none absolute -inset-1.5 ${round ? 'rounded-full' : 'rounded-2xl'} ring-4 ring-yellow-300 motion-safe:animate-pulse`} />
      <span className="pointer-events-none absolute bottom-full right-20 h-0 w-0"><Pointer>{target.label}</Pointer></span>
      {node}
    </span>
  )

  const wrong = step.show === 'wrong'
  const round = wrong ? roundOf({ round: 0 }) : roundOf(state)
  const result = wrong || (step.show === 'result' && state.round === 0 && state.picked !== null)
  // What the page header shows: nothing earned yet, one right answer earned (the result and later), or the streak lost after a wrong one.
  const earned = wrong || step.show === 'result' || state.round >= 1
  const tally = { score: earned ? REWARD.score : 0, coins: earned ? REWARD.coins : 0, streak: wrong ? 0 : earned ? REWARD.streak : 0 }
  const picked = wrong ? 0 : state.picked
  const answered = picked !== null
  const dimOptions = target.kind === 'action' // while a control is lit, the other answers are dim

  const optionWrap = (node, i) => {
    if (isTarget(`pick:${i}`)) return lit(`pick:${i}`, node, false)
    return <span className={`block transition-opacity [&_button]:cursor-default [&_button:hover]:!bg-white/10 ${dimOptions && !answered ? DIM : ''}`}>{node}</span>
  }

  const nextButton = (
    <button
      type="button" onClick={() => onAct('nextpuzzle')}
      className="w-full flex items-center justify-center gap-2 bg-purple-500 hover:bg-purple-600 text-white font-semibold py-3 rounded-xl transition-colors"
    >
      <SkipForward size={20} />
      Next Puzzle
    </button>
  )
  const nextWrapped = isTarget('nextpuzzle')
    ? lit('nextpuzzle', nextButton, false)
    : <span className={`block transition-opacity [&_button]:cursor-default ${bright('result') && !wrong ? '' : DIM}`}>{nextButton}</span>

  const banner = (
    <div className="space-y-4">
      {wrong ? (
        <div className="rounded-xl p-4 text-center bg-red-500/20 border border-red-500/30">
          <div className="space-y-2">
            <div className="flex items-center justify-center gap-2 text-red-400">
              <X size={24} />
              <span className="text-xl font-bold">Incorrect</span>
            </div>
            <p className="text-white/70">Your answer: <span className="text-white">{round.options[picked]}</span></p>
            <p className="text-white/70">Correct answer:{' '}<span className="text-green-400">{round.answer}</span></p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl p-4 text-center bg-green-500/20 border border-green-500/30">
          <div className="flex items-center justify-center gap-2 text-green-400">
            <Check size={24} />
            <span className="text-xl font-bold">Correct! +10 points</span>
          </div>
          <div className="flex items-center justify-center gap-1 mt-2">
            <span className="text-yellow-400 font-semibold">+10</span>
            <span className="text-yellow-400">{'💰'}</span>
            <span className="text-yellow-400/70 text-sm">coins earned</span>
          </div>
        </div>
      )}
      {!wrong && (
        <div className={`flex justify-center transition-opacity ${DIM}`} inert="">
          <ShareButton title="RiddleVerse Challenge" text="" url="" />
        </div>
      )}
      {nextWrapped}
    </div>
  )

  const dimParts = ['label', 'word', 'sentence', 'prompt', 'options'].filter((r) => !bright(r) && !(r === 'label' && bright('word'))).map((r) => DIM_PART[r]).join(' ')

  return (
    <div className="w-full space-y-3 rounded-2xl border border-white/10 bg-gray-900 px-3 py-3" role="group" aria-label="Practice board">
      <div className="flex justify-center">
        <span className="rounded-full border border-white/30 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/70">
          {wrong ? 'Example only: a wrong answer. Nothing here counts' : 'Practice board: nothing here counts'}
        </span>
      </div>
      <div className="space-y-4">
        {wrapRegion('header', (
          <div className="flex items-center justify-end gap-3 text-white">
            <div className="flex items-center gap-1 relative">
              <span className="text-sm">{'💰'}</span>
              <span className="font-semibold text-yellow-400 text-sm" aria-label={`Coins ${tally.coins}`}>{tally.coins}</span>
            </div>
            <div className="flex items-center gap-1">
              <Trophy size={18} className="text-yellow-400" />
              <span className="font-semibold" aria-label={`Trophy points ${tally.score}`}>{tally.score}</span>
            </div>
          </div>
        ))}
        {wrapRegion('difficulty', <DifficultySelector currentLevel={1} onSelect={noop} unlockedLevels={1} />, true)}
        {tally.streak > 0 && wrapRegion('streak', (
          <div className="text-center">
            <span className="bg-orange-500/20 text-orange-400 px-3 py-1 rounded-full text-sm font-medium">
              {'🔥'} {tally.streak} streak!
            </span>
          </div>
        ))}
        <div className="glass rounded-2xl p-6 space-y-4">
          {result ? (
            <div className={`transition-opacity ${bright('result') ? '' : DIM}`}>{banner}</div>
          ) : (
            <div className={`space-y-5 ${dimParts}`}>
              <div className={`transition-opacity ${bright('timer') ? '' : DIM}`}>
                <PuzzleTimer timerStr={round.timer} onTimeUp={noop} paused={answered} />
              </div>
              <ContextSwitchBoard
                word={round.word}
                sentence={round.sentence}
                options={round.options}
                correctAnswer={round.answer}
                selected={answered ? round.options[picked] : null}
                revealed={answered}
                onSelect={(opt, i) => onAct(`pick:${i}`)}
                wrapOption={optionWrap}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
