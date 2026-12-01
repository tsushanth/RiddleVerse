import { useEffect, useMemo, useRef, useState } from 'react'
import * as wl from './lib/wordLadderLogic.js'
import {
  stats, seedFor, difficultyOf, useWordLists, ListsGate, useGameSession, useMessage, Announcer,
  usePhysicalKeys, Keyboard, ActionButton, ResultCard, withWordGame,
} from './WordPuzzleUi.jsx'

function Row({ word, prev, label, goal }) {
  return (
    <div className="flex gap-1.5 justify-center">
      {[...word].map((c, i) => {
        const changed = prev && prev[i] !== c
        const cls = goal ? 'bg-emerald-600 border-emerald-600' : changed ? 'bg-purple-500 border-purple-500' : 'bg-white/10 border-white/30'
        return (
          <div key={i} aria-label={`${label}, letter ${i + 1}, ${c.toUpperCase()}${changed ? ', changed' : ''}`}
            className={`w-12 h-12 flex items-center justify-center rounded-md border-2 text-xl font-extrabold text-white ${cls}`}>
            {c.toUpperCase()}
          </div>
        )
      })}
    </div>
  )
}

/** Padlock icon (inline SVG, decorative: the text label carries the meaning). */
function LockIcon({ className = 'w-4 h-4' }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor" fillOpacity="0.25" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  )
}

/** Small arrow that points at the row the player should work on. */
function PointerIcon({ className = 'w-4 h-4' }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className={className} fill="currentColor">
      <path d="M12 20 4 9h16z" />
    </svg>
  )
}

/**
 * Row 1 of the ladder: the fixed start word. It is a static, read-only display, not an input: no button, no tabindex,
 * no handlers, so it never takes focus, clicks or key presses. The text label means it is not shown by style alone.
 */
export function LockedStartRow({ word }) {
  const shown = word.toUpperCase()
  return (
    <div data-testid="ladder-start-row" data-locked="true" role="group" aria-disabled="true"
      aria-label={`Start word, locked: ${shown}`} className="select-none cursor-default">
      <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-white/80 mb-1">
        <LockIcon /> <span>Start word (locked)</span>
      </p>
      <div className="flex gap-1.5 justify-center" aria-hidden="true">
        {[...shown].map((c, i) => (
          <div key={i} data-locked-tile="true"
            className="w-12 h-12 flex items-center justify-center rounded-md border-2 border-transparent bg-black/35 text-xl font-extrabold text-white/85">
            {c}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Text for the pointer above the row the player is editing. Row 1 is the locked start word, so editing starts at row 2. */
export function activeRowLabel(steps) {
  return steps === 0 ? 'Start here: change one letter' : `Row ${steps + 2}: change one letter`
}

/** The one row the player can change: highlighted with a ring AND a text pointer, so it is not colour-only. */
export function EditableRow({ candidate, last, selected, onSelect, steps }) {
  return (
    <div data-testid="ladder-active-row" data-active="true">
      <p className="flex items-center justify-center gap-1.5 text-xs font-bold text-yellow-200 mt-2 mb-2">
        <PointerIcon /> <span>{activeRowLabel(steps)}</span>
      </p>
      <div className="flex gap-1.5 justify-center rounded-lg ring-2 ring-yellow-300 ring-offset-4 ring-offset-transparent w-fit mx-auto">
        {[...candidate].map((c, i) => (
          <button key={i} type="button" onClick={() => onSelect(i)}
            aria-label={`Your word, row ${steps + 2}, letter ${i + 1}, ${c.toUpperCase()}${i === selected ? ', selected' : ''}. Press to change this letter`}
            aria-pressed={i === selected}
            className={`w-12 h-12 rounded-md border-2 text-xl font-extrabold text-white touch-manipulation ${
              i === selected ? 'bg-purple-400/50 border-white' : c !== last[i] ? 'bg-white/10 border-amber-400' : 'bg-white/10 border-white/40'}`}>
            {c.toUpperCase()}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Ladder({ lists, puzzle, onAnswer }) {
  const difficulty = difficultyOf(puzzle)
  const p = useMemo(() => wl.generateWithFallback(lists, difficulty, seedFor(puzzle, 'wordladder')), [lists, puzzle, difficulty])
  const graph = useMemo(() => new wl.WordLadderGraph([...wl.poolFor(lists, p.length), ...p.solution]), [lists, p])
  const session = useGameSession('wordladder', difficulty)
  const [chain, setChain] = useState([p.start])
  const [candidate, setCandidate] = useState(p.start)
  const [selected, setSelected] = useState(-1)
  const [hints, setHints] = useState(0)
  const [gaveUp, setGaveUp] = useState(false)
  const [msg, show] = useMessage(2500)
  const recorded = useRef(false)
  const [snap, setSnap] = useState(null)
  const last = chain[chain.length - 1]
  const solved = last === p.target
  const over = solved || gaveUp
  const steps = chain.length - 1
  const score = solved ? wl.score(steps, p.par, hints) : 0

  useEffect(() => {
    if (over && !recorded.current) {
      recorded.current = true
      stats.record('wordladder', solved)
      setSnap(stats.snapshot('wordladder'))
      session.finish(solved, score)
    }
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps

  const letter = (c) => {
    if (selected < 0) { show('Tap a tile to choose which letter to change'); return }
    setCandidate((w) => w.slice(0, selected) + c + w.slice(selected + 1))
  }
  const reset = () => { setCandidate(last); setSelected(-1) }
  const add = () => {
    const why = wl.rejection(graph, chain, candidate)
    if (why) { session.mistake(); show(why); return }
    session.move()
    setChain([...chain, candidate]); setCandidate(candidate); setSelected(-1)
    show(`Added ${candidate.toUpperCase()}`)
  }
  const undo = () => {
    if (chain.length < 2) return
    const c = chain.slice(0, -1)
    setChain(c); setCandidate(c[c.length - 1]); setSelected(-1); session.undo()
  }
  const hint = () => {
    const path = graph.shortestPath(last, p.target)
    if (path && path.length > 1) {
      const nxt = path[1]
      const pos = [...nxt].findIndex((ch, i) => ch !== last[i])
      setHints((h) => h + 1); session.hint()
      show(`Change letter ${pos + 1} to ${nxt[pos].toUpperCase()}`)
    } else show('No path from here - undo a step')
  }
  usePhysicalKeys((k) => {
    if (k === 'Enter') add()
    else if (k === 'Backspace') reset()
    else if (k === 'ArrowLeft') setSelected((s) => (s <= 0 ? p.length - 1 : s - 1))
    else if (k === 'ArrowRight') setSelected((s) => (s + 1) % p.length)
    else letter(k)
  }, !over)

  return (
    <div className="space-y-3 flex flex-col items-center">
      <p className="text-white/70 text-sm text-center">
        Change one letter at a time to turn <b>{p.start.toUpperCase()}</b> into <b>{p.target.toUpperCase()}</b>
      </p>
      {!over && (
        <p data-testid="ladder-helper" className="text-white text-sm text-center font-semibold">
          The first word is locked. Change one letter per row, starting with row 2.
        </p>
      )}
      <p className="text-white font-bold">Par {p.par} steps &nbsp; You: {steps}</p>
      <div className="space-y-1.5 w-full">
        <LockedStartRow word={chain[0]} />
        {chain.slice(1).map((w, j) => <Row key={j + 1} word={w} prev={chain[j]} label={`Step ${j + 1}`} goal={w === p.target} />)}
        {!over && <EditableRow candidate={candidate} last={last} selected={selected} onSelect={setSelected} steps={steps} />}
        {gaveUp && !solved && (
          <div className="space-y-1.5 pt-2">
            <p className="text-white font-semibold text-center text-sm">One shortest path:</p>
            {p.solution.map((w, i) => <Row key={i} word={w} prev={p.solution[i - 1]} label={`Solution step ${i}`} />)}
          </div>
        )}
      </div>
      <Announcer message={msg} />
      {!over ? (
        <>
          <div className="flex gap-2 flex-wrap justify-center">
            <ActionButton onClick={undo} disabled={chain.length < 2}>Undo</ActionButton>
            <ActionButton onClick={hint} label="Hint: show the next word on a shortest path">Hint</ActionButton>
            <ActionButton onClick={() => setGaveUp(true)} label="Give up and reveal the solution">Give up</ActionButton>
          </div>
          <Keyboard enterLabel="ADD" onLetter={letter} onDelete={reset} onEnter={add} />
        </>
      ) : (
        <ResultCard
          success={solved} score={score}
          headline={solved ? `Ladder complete in ${steps}! ${'★'.repeat(wl.stars(steps, p.par))}` : 'Better luck next time'}
          lines={solved ? [steps <= p.par ? 'You matched the shortest route.' : `Shortest route: ${p.par} steps.`] : []}
          snapshot={snap}
          shareText={solved ? `RiddleVerse Word Ladder ${p.start.toUpperCase()} to ${p.target.toUpperCase()}: ${steps} steps (par ${p.par})` : null}
          onContinue={() => onAnswer(solved, `${steps} steps`)}
        />
      )}
    </div>
  )
}

function Inner({ puzzle, onAnswer }) {
  const state = useWordLists()
  return <ListsGate state={state}>{(lists) => <Ladder lists={lists} puzzle={puzzle} onAnswer={onAnswer} />}</ListsGate>
}
export default withWordGame(Inner, 'wordladder')
