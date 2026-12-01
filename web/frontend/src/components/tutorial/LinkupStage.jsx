import { Banner, Tile } from '../puzzles/linkup/LinkupPuzzle.jsx'
import { ActionButton } from '../puzzles/word/WordPuzzleUi.jsx'
import * as L from '../puzzles/linkup/linkupLogic.js'
import { PRACTICE_PUZZLE, PRACTICE_PROFILE, tilesOf } from './linkupModel.js'
import { Pointer } from './GuidedParts.jsx'

const DIM = 'opacity-45'

/**
 * The Linkup practice board, drawn with the game's own Tile, Banner and buttons so it looks like the real one.
 * Props: state (linkupModel), step (its `look` lists the regions kept bright on an explaining step: 'tiles', 'mistakes', 'tools', 'tile:<WORD>'),
 *        target ({ kind, id, label } from guidedLogic), onAct(id) (every control reports a press; the player decides what it means).
 * Exactly one control is lit and pressable, the one the instruction names; every other control is dimmed and does nothing.
 */
export default function LinkupStage({ state, step, target, onAct }) {
  const look = step.look
  const bright = (region) => !look || look.includes(region)
  const isTarget = (id) => target.kind === 'action' && target.id === id
  const tiles = tilesOf(state)
  const left = L.mistakesLeft(state)
  const hintsLeft = L.hintsLeft(state, PRACTICE_PROFILE)
  const four = state.selected.length === L.GROUP_SIZE
  // A control: lit (ring, pulse, label) when it is the target, otherwise dimmed and not doing anything.
  const control = (id, node, keepBright, cls = '') => (isTarget(id) ? (
    <span className={`relative block ${cls}`} data-guided-target={id}>
      <span aria-hidden="true" className="pointer-events-none absolute -inset-1.5 rounded-2xl ring-4 ring-yellow-300 motion-safe:animate-pulse" />
      <Pointer>{target.label}</Pointer>
      {node}
    </span>
  ) : <span className={`block transition-opacity [&_button]:cursor-default ${keepBright ? '' : DIM} ${cls}`}>{node}</span>)
  const wide = '[&_button]:h-full [&_button]:w-full'

  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-col items-center gap-3 rounded-2xl border border-white/10 bg-gray-900 px-3 py-3" role="group" aria-label="Practice board">
      <span className="rounded-full border border-white/30 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/70">Practice board: nothing here counts</span>
      <p className="text-center text-sm text-white/80">Pick four tiles that share a link</p>
      <p className={`font-semibold text-white transition-opacity ${bright('mistakes') ? '' : DIM}`} data-testid="linkup-mistakes">
        <span aria-label={`Mistakes left: ${left} of ${L.MAX_MISTAKES}`}>Mistakes left: {'●'.repeat(left)}{'○'.repeat(L.MAX_MISTAKES - left)}</span>
      </p>
      {state.solved.map((i) => <Banner key={i} group={PRACTICE_PUZZLE.groups[i]} missed={false} />)}
      <div className="grid w-full grid-cols-4 gap-2 pt-7" role="group" aria-label="Tiles">
        {tiles.map((w) => {
          const selected = state.selected.includes(w)
          const keep = selected || (look ? look.includes('tiles') || look.includes(`tile:${w}`) : true)
          return (
            <span key={w} className="contents">
              {control(`tile:${w}`, <Tile word={w} selected={selected} hinted={false} onToggle={() => onAct(`tile:${w}`)} />, keep, wide)}
            </span>
          )
        })}
      </div>
      <div className={`flex flex-wrap justify-center gap-2 pt-7 transition-opacity ${bright('tools') ? '' : DIM}`} role="group" aria-label="Tools">
        <ActionButton onClick={() => onAct('tool:shuffle')} label="Shuffle the remaining tiles">Shuffle</ActionButton>
        <ActionButton onClick={() => onAct('tool:clear')} disabled={!state.selected.length} label="Deselect all tiles">Clear</ActionButton>
        {control('submit', <ActionButton primary onClick={() => onAct('submit')} disabled={!four} label="Submit the four selected tiles">Submit</ActionButton>, bright('tools'))}
        <ActionButton onClick={() => onAct('tool:hint')} disabled={hintsLeft === 0} label={`Hint: mark one tile of the easiest group. ${hintsLeft} hints left`}>Hint ({hintsLeft} left)</ActionButton>
      </div>
    </div>
  )
}
