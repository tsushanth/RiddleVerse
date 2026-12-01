import { Peg, Feedback } from '../puzzles/word/CodeCrackerPuzzle.jsx'
import { ActionButton } from '../puzzles/word/WordPuzzleUi.jsx'
import { COLOR_NAMES, COLOR_SYMBOLS } from '../puzzles/word/lib/codeCrackerLogic.js'
import { PRACTICE, isCracked } from './crackerModel.js'
import { Pointer } from './GuidedParts.jsx'

const DIM = 'opacity-45'

/**
 * The Code Cracker practice board, drawn with the game's own Peg and Feedback so it looks like the real one.
 * Props: state (crackerModel), step (its `look` lists the regions kept bright on an explaining step: 'palette', 'row:<n>', 'board'),
 *        target ({ kind, id, label } from guidedLogic), onAct(id) (every control reports a press; the player decides what it means).
 * Exactly one control is lit and pressable, the one the instruction names; every other control is dimmed and does nothing.
 */
export default function CrackerStage({ state, step, target, onAct }) {
  const look = step.look
  const all = !!look && look.includes('board')
  const rowBright = (i) => !look || all || look.includes(`row:${i}`)
  const guessBright = !look || all
  const paletteBright = !!look && (all || look.includes('palette'))
  const checkBright = false
  const isTarget = (id) => target.kind === 'action' && target.id === id
  const cracked = isCracked(state)
  const nextSlot = state.current.indexOf(-1)
  // A control: lit (ring, pulse, label) when it is the target, otherwise dimmed and inert.
  const control = (id, node, round, bright) => (isTarget(id) ? (
    <span className="relative inline-block" data-guided-target={id}>
      <span aria-hidden="true" className={`pointer-events-none absolute -inset-1.5 ${round ? 'rounded-full' : 'rounded-2xl'} ring-4 ring-yellow-300 motion-safe:animate-pulse`} />
      <Pointer>{target.label}</Pointer>
      {node}
    </span>
  ) : <span className={`inline-block transition-opacity [&_button]:cursor-default ${bright ? '' : DIM}`}>{node}</span>)

  return (
    <div className="flex w-full flex-col items-center gap-2 rounded-2xl border border-white/10 bg-gray-900 px-3 py-3" role="group" aria-label="Practice board">
      <span className="rounded-full border border-white/30 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/70">Practice board: nothing here counts</span>
      <div className="space-y-1.5">
        {state.guesses.map((g, r) => (
          <div key={r} className={`flex items-center justify-center gap-1.5 transition-opacity ${rowBright(r) ? '' : DIM}`} data-row={r}>
            <span className="w-4 text-right text-xs font-semibold text-white/70" aria-hidden="true">{r + 1}</span>
            {g.pegs.map((c, i) => <Peg key={i} color={c} size={36} label={`Guess ${r + 1}, position ${i + 1}`} />)}
            <Feedback fb={g.fb} positions={PRACTICE.positions} label={`Guess ${r + 1} clue`} dot={14} />
          </div>
        ))}
        {cracked ? (
          <p className={`pt-1 text-center text-sm font-bold text-green-300 transition-opacity ${guessBright ? '' : DIM}`}>Cracked in {state.guesses.length} tries</p>
        ) : (
          <div className={`flex items-center justify-center gap-1.5 pt-1 transition-opacity ${guessBright ? '' : DIM}`}>
            <span className="w-4" aria-hidden="true" />
            {state.current.map((c, i) => <Peg key={i} color={c} size={48} label={`Your guess, position ${i + 1}`} selected={i === nextSlot} />)}
            <span className="w-[34px]" aria-hidden="true" />
          </div>
        )}
      </div>
      {!cracked && <p className={`text-xs text-white/70 transition-opacity ${guessBright ? '' : DIM}`}>Try {state.guesses.length + 1} of {PRACTICE.tries}</p>}
      <div className="flex flex-wrap justify-center gap-2 pt-8" role="group" aria-label="Colours">
        {Array.from({ length: PRACTICE.colors }, (_, c) => (
          <span key={c} className="contents">
            {control(`pick:${c}`, <Peg color={c} size={48} label="Choose peg" selected={undefined} onClick={() => onAct(`pick:${c}`)} />, true, paletteBright)}
          </span>
        ))}
      </div>
      <div className="pt-8">
        {control('check', <ActionButton primary onClick={() => onAct('check')}>Check</ActionButton>, false, checkBright)}
      </div>
    </div>
  )
}
