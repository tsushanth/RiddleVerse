// City Geography and Country Geography (phone: GeographyDragDropPuzzleScreen, GeographyCountryDragDropPuzzleScreen).
// For each place: tap its continent, then its cell(s) on the continent's 6 x 8 grid. Maps: Natural Earth (public domain),
// drawn inside the phone's latitude/longitude box for each continent (geographyMaps.json, scripts/build-geography-maps.mjs).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PuzzleTimer from '../PuzzleTimer'
import { useTutorialOpen } from '../../../utils/tutorialPause'
import MAPS from './geographyMaps.json'
import { BOUNDS, CONTINENTS, PICKER_ROWS, GRID_ROWS, GRID_COLS, mapLon } from './geographyData.js'
import {
  CONTINENT_POINTS, MAX_PER_QUESTION, levelOf, pickQuestions, cityCell, scoreCity, cityHintCells, nearbyCells,
  geographicHint, scoreCountry, expandedArea, finalPercent, passed,
} from './geographyLogic.js'

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const CONT = Object.fromEntries(CONTINENTS.map((c) => [c.id, c]))
const has = (list, r, c) => !!list && list.some(([a, b]) => a === r && b === c)

function ContinentMap({ continent, highlightA3, className = '' }) {
  const m = MAPS.continents[continent]
  return (
    <svg viewBox={`0 0 ${m.width} ${m.height}`} className={`block w-full h-full ${className}`} aria-hidden="true" preserveAspectRatio="none">
      <rect width={m.width} height={m.height} fill="#87ceeb" />
      {m.features.map((f) => (
        <path key={f.a3} d={f.d} fill={f.a3 === highlightA3 ? '#f97316' : '#efe8cf'} stroke="#64748b" strokeWidth="0.8" strokeLinejoin="round" />
      ))}
    </svg>
  )
}

function PlaceCard({ place, kind }) {
  return (
    <div className="shrink-0 min-w-[120px] max-w-[170px] rounded-xl bg-white/90 text-slate-900 px-3 py-2 text-center shadow-lg">
      <div className="text-2xl leading-none" aria-hidden="true">{place.flag}</div>
      <div className="font-bold text-sm mt-1">{place.name}</div>
      {kind === 'cities' && place.capital && <div className="text-xs font-medium text-emerald-700">Capital</div>}
    </div>
  )
}

export default function GeographyGame({ kind, puzzle, onAnswer }) {
  const level = useMemo(() => levelOf(puzzle?.difficulty), [puzzle?.difficulty])
  const questions = useMemo(() => pickQuestions(kind, level.questions), [kind, level, puzzle?.puzzleId]) // eslint-disable-line react-hooks/exhaustive-deps
  const n = questions.length
  const [index, setIndex] = useState(0)
  const [stage, setStage] = useState('continent') // continent | place | done
  const [total, setTotal] = useState(0)
  const [answered, setAnswered] = useState(0)
  const [notice, setNotice] = useState(null) // { ok, text } after a continent pick
  const [result, setResult] = useState(null) // placement result being shown
  const [picked, setPicked] = useState(null) // city: [r, c]
  const [selected, setSelected] = useState([]) // country: [[r, c], ...]
  const [showHints, setShowHints] = useState(false)
  const timers = useRef([])
  const finished = useRef(false)
  const totalRef = useRef(0)
  totalRef.current = total

  // The feedback pauses (continent result, placement result) wait while the how-to-play tutorial is open, like the countdown.
  const helpOpen = useTutorialOpen()
  const helpRef = useRef(helpOpen)
  helpRef.current = helpOpen
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const later = (fn, ms) => {
    const run = () => { if (helpRef.current) timers.current.push(setTimeout(run, 300)); else fn() }
    timers.current.push(setTimeout(run, ms))
  }

  const place = questions[index]
  const correctCells = useMemo(() => {
    if (!place) return []
    return kind === 'countries' ? MAPS.countryCells[place.id] : [cityCell(place)]
  }, [kind, place])
  const hintCells = useMemo(
    () => (place ? (kind === 'countries' ? expandedArea(correctCells) : cityHintCells(correctCells[0])) : []),
    [kind, place, correctCells],
  )

  const finish = useCallback((count) => {
    if (finished.current) return
    finished.current = true
    timers.current.forEach(clearTimeout)
    setAnswered(count)
    setStage('done')
    const score = totalRef.current
    onAnswer(passed(score, n), `Score ${score} of ${n * MAX_PER_QUESTION} (${finalPercent(score, n)}%)`)
  }, [n, onAnswer])

  const next = useCallback(() => {
    const count = index + 1
    setNotice(null); setResult(null); setPicked(null); setSelected([]); setShowHints(false)
    if (count >= n) { finish(count); return }
    setIndex(count)
    setStage('continent')
  }, [index, n, finish])

  const onTimeUp = useCallback(() => finish(index), [finish, index])

  const chooseContinent = (id) => {
    if (notice || stage !== 'continent') return
    if (id === place.continent) {
      setTotal((t) => t + CONTINENT_POINTS)
      setNotice({ ok: true, text: 'Correct continent! Now place it precisely.' })
      later(() => { setNotice(null); setStage('place') }, 1500)
    } else {
      setNotice({ ok: false, text: `Wrong continent. ${place.name} is in ${CONT[place.continent].name}.` })
      later(next, 2000)
    }
  }

  const tapCell = (r, c) => {
    if (result) return
    if (kind === 'cities') {
      const res = scoreCity(correctCells[0], [r, c])
      setPicked([r, c])
      setResult(res)
      setTotal((t) => t + res.score)
      later(next, 2500)
    } else {
      setSelected((s) => (has(s, r, c) ? s.filter(([a, b]) => a !== r || b !== c) : [...s, [r, c]]))
    }
  }

  const submitCountry = () => {
    if (result || selected.length === 0) return
    const res = scoreCountry(correctCells, selected)
    setResult(res)
    setTotal((t) => t + res.score)
    later(next, 2500)
  }

  const header = (
    <div className="flex items-center gap-3">
      <div className="flex-1"><PuzzleTimer timerStr={fmt(level.questions * level.secondsEach)} onTimeUp={onTimeUp} paused={stage === 'done'} /></div>
      <div className="rounded-lg bg-white/15 px-3 py-1 text-white text-sm font-bold" aria-live="polite">Score {total}</div>
    </div>
  )

  if (stage === 'done') {
    const pct = finalPercent(total, n)
    return (
      <div className="space-y-4" data-testid={`geography-${kind}`}>
        {header}
        <div className="rounded-2xl bg-white/10 p-6 text-center text-white space-y-2" role="status">
          <h2 className="text-xl font-bold">Geography Challenge Complete!</h2>
          <p className="text-sm text-white/70">Final score</p>
          <p className="text-3xl font-bold text-green-300">{total}</p>
          <p>{kind === 'countries' ? 'Countries' : 'Cities'} placed: {answered}</p>
          <p>Accuracy: {pct}%</p>
          <p className="text-xs text-white/60">{pct >= 60 ? 'Round won (60% or more).' : 'Score 60% or more to win the round.'}</p>
        </div>
      </div>
    )
  }

  const question = (
    <div className="flex items-center gap-3">
      <PlaceCard place={place} kind={kind} />
      <div className="min-w-0">
        <p className="text-white/70 text-sm">Question {index + 1} of {n}{stage === 'place' ? ' - Precise Placement' : ''}</p>
        <h2 className="text-white text-lg font-semibold">
          {stage === 'continent'
            ? `Which continent is ${place.name} located in?`
            : kind === 'cities' ? `Click the grid section where ${place.name} is located` : `Select grid sections where ${place.name} is located`}
        </h2>
      </div>
    </div>
  )

  if (stage === 'continent') {
    return (
      <div className="space-y-4" data-testid={`geography-${kind}`}>
        {header}
        {question}
        <div className="relative rounded-xl bg-sky-300/80 p-2">
          <div className="grid grid-cols-3 gap-2">
            {PICKER_ROWS.flat().map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => chooseContinent(id)}
                disabled={!!notice}
                aria-label={CONT[id].name}
                className="flex flex-col items-center rounded-lg bg-white/40 hover:bg-white/60 focus:outline-none focus-visible:ring-4 focus-visible:ring-yellow-300 p-1 disabled:cursor-default"
              >
                <span className="w-full aspect-[4/3] overflow-hidden rounded"><ContinentMap continent={id} /></span>
                <span className="text-slate-900 text-xs sm:text-sm font-bold py-1">{CONT[id].name}</span>
              </button>
            ))}
          </div>
          {notice && (
            <p role="status" className={`absolute inset-x-2 bottom-2 rounded-lg px-3 py-2 text-center text-sm font-semibold shadow-lg ${notice.ok ? 'bg-green-500 text-white' : 'bg-red-500 text-white'}`}>
              {notice.text}
            </p>
          )}
        </div>
      </div>
    )
  }

  // Precise placement
  const cont = place.continent
  const m = MAPS.continents[cont]
  const b = BOUNDS[cont]
  const done = !!result
  const dot = kind === 'cities' && done
    ? { x: ((mapLon(cont, place.lon) - b.west) / (b.east - b.west)) * 100, y: ((b.north - place.lat) / (b.north - b.south)) * 100 }
    : null
  const cellClass = (r, c) => {
    const isRight = done && has(correctCells, r, c)
    const isSel = kind === 'cities' ? picked && picked[0] === r && picked[1] === c : has(selected, r, c)
    if (isRight) return 'bg-green-500/45 ring-4 ring-inset ring-green-500'
    if (isSel) return 'bg-orange-500/60 ring-2 ring-inset ring-orange-500'
    if (done && kind === 'cities' && has(nearbyCells(correctCells[0]), r, c)) return 'bg-green-400/20'
    if (showHints && has(hintCells, r, c)) return 'bg-yellow-300/45'
    return 'hover:bg-white/25'
  }

  return (
    <div className="space-y-3" data-testid={`geography-${kind}`}>
      {header}
      {question}
      <div className="flex flex-wrap items-center gap-2">
        {kind === 'countries' && <span className="text-white text-sm font-medium flex-1">Selected: {selected.length}</span>}
        {kind === 'countries' && (
          <button type="button" onClick={() => setSelected([])} disabled={done || selected.length === 0}
            className="min-h-[44px] px-4 rounded-lg border border-rose-300/70 text-white text-sm disabled:opacity-40">Clear</button>
        )}
        {!done && (
          <button type="button" onClick={() => setShowHints((v) => !v)} aria-pressed={showHints}
            className="min-h-[44px] px-4 rounded-lg bg-yellow-300 text-slate-900 text-sm font-bold">
            {kind === 'countries' ? (showHints ? 'Hide hints' : 'Show hints') : showHints ? 'Hide' : 'Hint'}
          </button>
        )}
        {showHints && !done && kind === 'cities' && <span className="text-white text-sm">{place.name} is near the highlighted areas</span>}
      </div>

      <div
        className="relative mx-auto rounded-xl border-4 overflow-hidden"
        style={{ borderColor: CONT[cont].color, aspectRatio: `${m.width} / ${m.height}`, width: `min(100%, calc(62vh * ${m.width} / ${m.height}))` }}
      >
        <ContinentMap continent={cont} highlightA3={done && kind === 'countries' ? place.a3 : undefined} />
        <div role="grid" aria-label={`${CONT[cont].name} map grid, ${GRID_ROWS} rows by ${GRID_COLS} columns`}
          className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${GRID_COLS}, 1fr)`, gridTemplateRows: `repeat(${GRID_ROWS}, 1fr)` }}>
          {Array.from({ length: GRID_ROWS }, (_, r) => Array.from({ length: GRID_COLS }, (_, c) => (
            <button
              key={`${r},${c}`}
              type="button"
              role="gridcell"
              data-cell={`${r},${c}`}
              aria-label={`Row ${r + 1}, column ${c + 1}`}
              aria-pressed={kind === 'countries' ? has(selected, r, c) : undefined}
              onClick={() => tapCell(r, c)}
              className={`border border-slate-700/40 transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-yellow-300 ${cellClass(r, c)}`}
            />
          )))}
        </div>
        {dot && (
          <span className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-red-600 ring-2 ring-white pointer-events-none" style={{ left: `${dot.x}%`, top: `${dot.y}%` }} aria-hidden="true" />
        )}
        {result && (
          <div role="status" className={`absolute inset-x-2 bottom-2 rounded-lg px-3 py-2 text-center shadow-lg text-slate-900 ${result.score >= 40 ? 'bg-green-400' : result.score >= 25 ? 'bg-sky-300' : result.score >= 15 ? 'bg-yellow-300' : 'bg-red-400'}`}>
            <p className="font-bold">{result.accuracy}</p>
            <p className="text-sm">+{result.score} points</p>
            {kind === 'cities' && !result.isCorrect && (
              <>
                <p className="text-xs">Exact location: Row {correctCells[0][0] + 1}, Column {correctCells[0][1] + 1}</p>
                <p className="text-xs">Tip: {place.name} is {geographicHint(place, CONT[cont].name)}</p>
              </>
            )}
            {kind === 'countries' && (
              <>
                <p className="text-xs">Expected: {correctCells.length} cells | You selected: {selected.length}</p>
                {!result.isCorrect && result.score >= 15 && <p className="text-xs">Close enough! Geography is tricky.</p>}
              </>
            )}
          </div>
        )}
      </div>

      {kind === 'countries' && !done && (
        <button type="button" onClick={submitCountry} disabled={selected.length === 0}
          className="w-full min-h-[52px] rounded-xl bg-purple-500 hover:bg-purple-600 disabled:opacity-40 text-white font-bold">
          Submit
        </button>
      )}
      <p className="text-[10px] text-white/40 text-center">Map data: Natural Earth</p>
    </div>
  )
}
