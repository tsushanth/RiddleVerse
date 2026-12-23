// Image Questions (study the picture, then answer from memory) and Image Match (a photo and a question about it).
// Rules and scores: visualLogic.js (ported from the phone screens).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Eye, Check, X, Grid3x3 } from 'lucide-react'
import { PuzzleDataProblem } from '../PuzzleFallback'
import {
  normalizeImageQuestion, normalizeImageMatch, levelOf, levelSettings, sameAnswer,
  scoreImageQuestion, imageQuestionPassed, scoreImageMatch, imageMatchPassed, IMAGE_REVEAL_PENALTY,
} from './visualLogic.js'
import { useCountdown, Clock, PictureFailed, Summary } from './visualCommon.jsx'
import { containRect } from './pictureGeometry.js'
import { GRID_LINES, ROW_NAMES, COL_NAMES } from '../../../../../shared/imageGrid.mjs'

export default function ImageQuizGame({ type, puzzle, onAnswer }) {
  const model = useMemo(() => (type === 'imagematch' ? normalizeImageMatch(puzzle) : normalizeImageQuestion(puzzle)), [type, puzzle])
  if (!model) return <PuzzleDataProblem puzzleType={type} puzzle={puzzle} detail="no playable picture puzzle" />
  const Game = type === 'imagematch' ? ImageMatch : ImageQuestions
  return <Game key={puzzle?.puzzleId} model={model} level={levelOf(puzzle)} onAnswer={onAnswer} />
}

const optionClass = (state) => ({
  idle: 'bg-white/10 hover:bg-white/20 border-white/20 text-white',
  picked: 'bg-purple-500/40 border-purple-300 text-white',
  right: 'bg-green-500/30 border-green-400 text-green-100',
  wrong: 'bg-red-500/30 border-red-400 text-red-100',
  dim: 'bg-white/5 border-white/10 text-white/50',
}[state])

function Options({ options, stateOf, onPick, disabled }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {options.map((o) => (
        <button key={o} type="button" disabled={disabled} onClick={() => onPick(o)}
          className={`border rounded-xl px-3 py-3 text-left font-medium transition-colors ${optionClass(stateOf(o))}`}>
          {o}
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// 3x3 grid over the picture for position questions ("Top Left" ... "Bottom Right"). The lines sit at GRID_LINES of the
// DRAWN picture (shared/imageGrid.mjs, the same thirds the generator measured the answers on), so the overlay is placed on
// the rectangle the picture is actually painted in: the <img> box minus any object-fit: contain letterbox bands.

function useDrawnRect(imgRef, wrapRef) {
  const [rect, setRect] = useState(null)
  const measure = useCallback(() => {
    const img = imgRef.current
    const wrap = wrapRef.current
    if (!img || !wrap || !img.naturalWidth) return setRect(null)
    const fit = window.getComputedStyle(img).objectFit
    const box = { w: img.clientWidth, h: img.clientHeight }
    const c = fit === 'contain' || fit === 'scale-down' ? containRect(box.w, box.h, img.naturalWidth, img.naturalHeight) : { x: 0, y: 0, w: box.w, h: box.h }
    const ir = img.getBoundingClientRect()
    const wr = wrap.getBoundingClientRect()
    const cs = window.getComputedStyle(img)
    const bl = parseFloat(cs.borderLeftWidth) || 0
    const bt = parseFloat(cs.borderTopWidth) || 0
    const pl = parseFloat(cs.paddingLeft) || 0
    const pt = parseFloat(cs.paddingTop) || 0
    setRect({ left: ir.left - wr.left + bl + pl + c.x, top: ir.top - wr.top + bt + pt + c.y, width: c.w, height: c.h })
  }, [imgRef, wrapRef])
  useLayoutEffect(() => {
    measure()
    const img = imgRef.current
    if (!img) return undefined
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure) }
    // load: also when the picture finished before React's onLoad was attached; the frame after, in case layout settles late
    const onLoad = () => { measure(); requestAnimationFrame(measure) }
    img.addEventListener('load', onLoad)
    if (img.complete) onLoad()
    const ro = new ResizeObserver(measure)
    ro.observe(img)
    if (wrapRef.current) ro.observe(wrapRef.current)
    window.addEventListener('resize', measure)
    return () => { img.removeEventListener('load', onLoad); ro.disconnect(); window.removeEventListener('resize', measure) }
  }, [measure, imgRef, wrapRef])
  return [rect, measure]
}

const pct = (v) => `${v * 100}%`
const LINE = 'absolute pointer-events-none bg-white/70 shadow-[0_0_0_1px_rgba(0,0,0,0.35)]'
const LABEL = 'absolute pointer-events-none px-1 rounded bg-black/55 text-white/90 text-[10px] leading-4 font-semibold whitespace-nowrap'

export function GridOverlay({ rect, labels = true }) {
  if (!rect || !(rect.width > 0 && rect.height > 0)) return null
  const centers = [GRID_LINES[0] / 2, (GRID_LINES[0] + GRID_LINES[1]) / 2, (GRID_LINES[1] + 1) / 2]
  return (
    <div data-testid="imagequestion-grid" aria-hidden="true" className="absolute pointer-events-none"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
      {GRID_LINES.map((l) => <div key={`v${l}`} data-grid-line="v" className={LINE} style={{ left: pct(l), top: 0, bottom: 0, width: 1, transform: 'translateX(-0.5px)' }} />)}
      {GRID_LINES.map((l) => <div key={`h${l}`} data-grid-line="h" className={LINE} style={{ top: pct(l), left: 0, right: 0, height: 1, transform: 'translateY(-0.5px)' }} />)}
      {labels && COL_NAMES.map((n, i) => (
        <span key={n} className={LABEL} style={{ left: pct(centers[i]), top: 2, transform: 'translateX(-50%)' }}>{n.toLowerCase()}</span>
      ))}
      {labels && ROW_NAMES.map((n, i) => (
        <span key={n} className={LABEL} style={{ top: pct(centers[i]), left: 2, transform: 'translateY(-50%)' }}>{n.toLowerCase()}</span>
      ))}
    </div>
  )
}

/** The picture with an optional grid on it. `grid` turns the overlay on; the caller owns the toggle. */
function GriddedPicture({ src, alt, grid, onLoad, onError, className }) {
  const imgRef = useRef(null)
  const wrapRef = useRef(null)
  const [rect, measure] = useDrawnRect(imgRef, wrapRef)
  return (
    <div ref={wrapRef} className="relative">
      <img ref={imgRef} src={src} alt={alt} draggable={false} className={className}
        onLoad={(e) => { measure(); onLoad?.(e) }} onError={onError} />
      {grid && <GridOverlay rect={rect} />}
    </div>
  )
}

function GridToggle({ on, onToggle }) {
  return (
    <button type="button" onClick={onToggle} aria-pressed={on} data-testid="imagequestion-grid-toggle"
      className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-sm ${on ? 'bg-purple-500/40 text-white' : 'bg-white/10 hover:bg-white/20 text-white/80'}`}>
      <Grid3x3 size={14} /> Grid {on ? 'on' : 'off'}
    </button>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Image Questions: the picture shows for a few seconds, then it hides and the questions come one by one. Looking again
// costs 20 points (the phone's rule). Pass with 60 percent right.

function ImageQuestions({ model, level, onAnswer }) {
  const settings = levelSettings(level)
  const total = model.questions.length
  const timeLimit = Math.max(10, Math.round(model.timeLimit * settings.timeScale))
  const [phase, setPhase] = useState('study')      // study -> questions -> done
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState([])       // [{ id, picked, correct }]
  const [revealed, setRevealed] = useState(false)
  const [reveals, setReveals] = useState(0)
  const [grid, setGrid] = useState(!!model.hasPositionQuestion)   // default on when any question asks where something is

  const study = useCountdown(settings.studySeconds, phase === 'study' && loaded, () => setPhase('questions'))
  const left = useCountdown(timeLimit, phase === 'questions', () => setPhase('done'))

  const pick = (option) => {
    const q = model.questions[index]
    const next = [...answers.filter((a) => a.id !== q.id), { id: q.id, picked: option, correct: sameAnswer(option, q.answer) }]
    setAnswers(next)
    if (index < total - 1) setIndex(index + 1)
    else setPhase('done')
  }

  if (failed) return <PictureFailed onSkip={() => onAnswer(false, 'Picture did not load')} />

  const correct = answers.filter((a) => a.correct).length
  const picture = (
    <GriddedPicture src={model.imageUrl} alt={model.theme} grid={grid} onLoad={() => setLoaded(true)} onError={() => setFailed(true)}
      className="block mx-auto max-w-full h-auto max-h-[52vh] rounded-xl object-contain" />
  )
  const gridToggle = model.hasPositionQuestion ? <GridToggle on={grid} onToggle={() => setGrid((g) => !g)} /> : null

  if (phase === 'study') {
    return (
      <div className="space-y-3 text-center" data-testid="visual-imagequestion">
        <p className="text-white/50 text-xs uppercase tracking-widest font-semibold">{model.theme}</p>
        <p className="text-white/90 text-sm">Study the picture. {total} {total === 1 ? 'question' : 'questions'} about it follow once it hides.</p>
        <p className="text-yellow-300 text-2xl font-bold" aria-live="polite">{loaded ? study : '...'}</p>
        {picture}
        {!loaded && <p className="text-white/60 text-sm">Loading picture...</p>}
        {loaded && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            {gridToggle}
            <button type="button" onClick={() => setPhase('questions')} className="text-sm text-white/70 underline">I am ready</button>
          </div>
        )}
      </div>
    )
  }

  if (phase === 'done') {
    const score = scoreImageQuestion(correct, total, left, timeLimit, reveals)
    const passed = imageQuestionPassed(correct, total)
    return (
      <div className="space-y-3" data-testid="visual-imagequestion">
        {picture}
        {gridToggle && <div className="flex justify-center">{gridToggle}</div>}
        <ul className="space-y-1 text-sm">
          {model.questions.map((q) => {
            const a = answers.find((x) => x.id === q.id)
            return (
              <li key={q.id} className="flex items-start gap-2 text-white/85">
                {a?.correct ? <Check size={16} className="text-green-400 mt-0.5 shrink-0" /> : <X size={16} className="text-red-400 mt-0.5 shrink-0" />}
                <span>{q.question} <span className="text-green-300">{q.answer}</span>{a && !a.correct ? <span className="text-red-300"> (you: {a.picked})</span> : null}{!a ? <span className="text-white/50"> (not answered)</span> : null}</span>
              </li>
            )
          })}
        </ul>
        <Summary passed={passed} title={passed ? 'Well remembered!' : 'Not quite'}
          lines={[`${correct} of ${total} right`, reveals ? `Score: ${score} (${reveals * IMAGE_REVEAL_PENALTY} off for looking again)` : `Score: ${score}`]}
          onContinue={() => onAnswer(passed, `${correct} of ${total} right (score ${score})`)} />
      </div>
    )
  }

  const q = model.questions[index]
  return (
    <div className="space-y-3" data-testid="visual-imagequestion">
      <div className="flex flex-wrap items-center justify-between gap-2 text-white text-sm">
        <Clock seconds={left} />
        <span>Question {index + 1} of {total}</span>
        {settings.allowReveal && !revealed && (
          <button type="button" onClick={() => { setRevealed(true); setReveals((n) => n + 1) }}
            className="inline-flex items-center gap-1 bg-white/10 hover:bg-white/20 px-3 py-1 rounded-lg">
            <Eye size={14} /> Show picture (-{IMAGE_REVEAL_PENALTY})
          </button>
        )}
      </div>
      {revealed && picture}
      {revealed && gridToggle && <div className="flex justify-center">{gridToggle}</div>}
      <p className="text-white text-lg font-semibold text-center">{q.question}</p>
      <Options options={q.options} stateOf={() => 'idle'} onPick={pick} />
      {q.hint && <p className="text-white/50 text-xs text-center">{q.hint}</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Image Match: pick an answer, Submit, see right or wrong for two seconds, next question. Pass with every answer right.

const FEEDBACK_MS = 2000

function ImageMatch({ model, level, onAnswer }) {
  const settings = levelSettings(level)
  const total = model.questions.length
  const timeLimit = Math.max(10, Math.round(model.timeLimit * settings.timeScale))
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState(null)
  const [feedback, setFeedback] = useState(null)   // { correct }
  const [correct, setCorrect] = useState(0)
  const [wrong, setWrong] = useState(0)
  const [done, setDone] = useState(null)
  const [failed, setFailed] = useState(false)

  const finish = useCallback((c, w, secondsLeft) => setDone((d) => d || { correct: c, score: scoreImageMatch(c, total, w, secondsLeft), passed: imageMatchPassed(c, total) }), [total])
  const left = useCountdown(timeLimit, !done, () => finish(correct, wrong, 0))

  useEffect(() => {
    if (!feedback) return undefined
    const id = setTimeout(() => {
      setFeedback(null)
      setPicked(null)
      if (index < total - 1) setIndex(index + 1)
      else finish(correct, wrong, left)
    }, FEEDBACK_MS)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedback])

  const q = model.questions[index]
  const submit = () => {
    if (!picked || feedback || done) return
    const ok = picked === q.answer
    if (ok) setCorrect((c) => c + 1)
    else setWrong((w) => w + 1)
    setFeedback({ correct: ok })
  }

  if (failed) return <PictureFailed onSkip={() => onAnswer(false, 'Picture did not load')} />

  if (done) {
    return (
      <div className="space-y-3" data-testid="visual-imagematch">
        <Summary passed={done.passed} title={done.passed ? 'All correct!' : 'Not all correct'}
          lines={[`${done.correct} of ${total} right`, `Score: ${done.score}`]}
          onContinue={() => onAnswer(done.passed, `${done.correct} of ${total} right (score ${done.score})`)} />
      </div>
    )
  }

  const stateOf = (o) => {
    if (feedback) return o === q.answer ? 'right' : o === picked ? 'wrong' : 'dim'
    return o === picked ? 'picked' : 'idle'
  }
  return (
    <div className="space-y-3" data-testid="visual-imagematch">
      <div className="flex flex-wrap items-center justify-between gap-2 text-white text-sm">
        <Clock seconds={left} />
        <span className="text-white/60 text-xs uppercase tracking-widest font-semibold">{model.theme}</span>
        <span>{index + 1}/{total} &middot; {correct} right</span>
      </div>
      <img key={q.imageUrl} src={q.imageUrl} alt="" draggable={false} onError={() => setFailed(true)}
        className="block mx-auto max-w-full h-auto max-h-[42vh] rounded-xl object-contain" />
      <p className="text-white text-lg font-semibold text-center">{q.question}</p>
      <Options options={q.options} stateOf={stateOf} onPick={(o) => !feedback && setPicked(o)} disabled={!!feedback} />
      {feedback ? (
        <p className={`text-center font-semibold ${feedback.correct ? 'text-green-300' : 'text-red-300'}`} aria-live="polite">
          {feedback.correct ? `Correct! ${q.answer}` : `Wrong. The answer is ${q.answer}`}
        </p>
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={submit} disabled={!picked}
            className="flex-1 bg-purple-500 hover:bg-purple-600 disabled:opacity-40 text-white font-semibold py-2.5 rounded-xl">Submit</button>
          <button type="button" onClick={() => finish(correct, wrong, left)}
            className="px-4 bg-white/10 hover:bg-white/20 text-white rounded-xl">Skip</button>
        </div>
      )}
      {q.hint && !feedback && <p className="text-white/50 text-xs text-center">{q.hint}</p>}
    </div>
  )
}
