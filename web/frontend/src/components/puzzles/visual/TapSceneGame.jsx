// Find Object, Find It (waldopuzzle) and Find Differences: tap the targets in the picture before the time runs out.
// Rules, tolerances and scores: visualLogic.js (ported from the phone screens).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Lightbulb, Check } from 'lucide-react'
import { PuzzleDataProblem } from '../PuzzleFallback'
import { SCENE, levelOf, levelSettings } from './visualLogic.js'
import { useCountdown, Clock, PictureFailed, Summary } from './visualCommon.jsx'
import { clientToImagePercent, imagePercentToBoxPercent } from './pictureGeometry.js'

const HINT_MS = 4000

export default function TapSceneGame({ type, puzzle, onAnswer }) {
  const rules = SCENE[type]
  const model = useMemo(() => rules.normalize(puzzle), [rules, puzzle])
  if (!model) return <PuzzleDataProblem puzzleType={type} puzzle={puzzle} detail="no playable picture puzzle" />
  return <Scene key={puzzle?.puzzleId} type={type} rules={rules} model={model} level={levelOf(puzzle)} onAnswer={onAnswer} />
}

function Scene({ type, rules, model, level, onAnswer }) {
  const settings = levelSettings(level)
  const isDiff = type === 'find_differences'
  const total = model.targets.length
  const timeLimit = Math.max(10, Math.round(model.timeLimit * settings.timeScale))
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [found, setFound] = useState([])          // [{ id, x, y }]
  const [wrong, setWrong] = useState(0)
  const [hints, setHints] = useState(0)
  const [hint, setHint] = useState(null)          // target shown by the hint marker
  const [miss, setMiss] = useState(null)          // last wrong tap, flashed briefly
  const [done, setDone] = useState(null)          // { passed, score, secondsLeft }
  const [box, setBox] = useState(null)            // { w, h, nw, nh }: the <img> box and the picture's natural size
  const imgRef = useRef(null)
  const foundIds = found.map((f) => f.id)

  const finish = useCallback((foundCount, secondsLeft) => {
    setDone((d) => d || {
      passed: foundCount >= total,
      score: rules.score({ found: foundCount, total, wrong, hints, secondsLeft }),
      found: foundCount,
    })
  }, [rules, total, wrong, hints])

  const left = useCountdown(timeLimit, loaded && !done, () => finish(found.length, 0))

  useEffect(() => {
    if (!hint) return undefined
    const id = setTimeout(() => setHint(null), HINT_MS)
    return () => clearTimeout(id)
  }, [hint])
  useEffect(() => {
    if (!miss) return undefined
    const id = setTimeout(() => setMiss(null), 700)
    return () => clearTimeout(id)
  }, [miss])

  // The <img> box and the picture's natural size, kept current so markers can be placed over the drawn picture.
  const measure = useCallback(() => {
    const img = imgRef.current
    if (!img || !img.naturalWidth) return
    const r = img.getBoundingClientRect()
    setBox({ w: r.width, h: r.height, nw: img.naturalWidth, nh: img.naturalHeight })
  }, [])
  useEffect(() => {
    if (!loaded) return undefined
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [loaded, measure])

  const onTap = (e) => {
    if (done || !loaded) return
    const img = imgRef.current
    if (!img) return
    // Click -> percent of the picture file, measured on the drawn picture (letterbox bands excluded).
    const p = clientToImagePercent(e.clientX, e.clientY, img.getBoundingClientRect(), img.naturalWidth, img.naturalHeight)
    if (!p) return
    const { x, y } = p
    const hit = rules.hit(model, x, y, foundIds, { w: img.naturalWidth, h: img.naturalHeight })
    if (hit) {
      // Find Object and Find It mark the spot that was clicked (as the phone does). Find Differences marks the stored
      // difference on both halves of the picture.
      const at = isDiff ? { x: hit.x, y: hit.y } : { x, y }
      const next = [...found, { id: hit.id, ...at }]
      setFound(next)
      if (hint?.id === hit.id) setHint(null)
      if (next.length >= total) finish(next.length, left)
    } else {
      setWrong((w) => w + 1)
      setMiss({ x, y, k: Date.now() })
    }
  }

  const useHint = () => {
    if (done || hints >= settings.maxHints) return
    const t = model.targets.find((tt) => !foundIds.includes(tt.id))
    if (!t) return
    setHints((h) => h + 1)
    setHint(t)
  }

  if (failed) return <PictureFailed onSkip={() => onAnswer(false, 'Picture did not load')} />

  // Picture percent -> percent of the <img> box (they differ only if the box is letterboxed).
  const place = (x, y) => (box ? imagePercentToBoxPercent(x, y, box.w, box.h, box.nw, box.nh) : { x, y })
  const marker = (x, y, cls, key, label) => {
    const at = place(x, y)
    return <span key={key} aria-label={label} className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none ${cls}`} style={{ left: `${at.x}%`, top: `${at.y}%` }} />
  }
  // A difference is drawn on both halves of the picture, like the phone.
  const mirrored = (x) => (x >= 50 ? x - 50 : x + 50)
  const missed = done ? model.targets.filter((t) => !foundIds.includes(t.id)) : []
  const hintsLeft = Math.max(0, settings.maxHints - hints)

  return (
    <div className="space-y-3" data-testid={`visual-${type}`}>
      <div className="text-center space-y-1">
        <p className="text-white/50 text-xs uppercase tracking-widest font-semibold">{model.theme}</p>
        <p className="text-white/90 text-sm">{model.instructions}</p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-white text-sm">
        <Clock seconds={left} />
        <span>Found {found.length}/{total}</span>
        <span className={wrong > 5 ? 'text-red-300' : 'text-white/70'}>Wrong: {wrong}</span>
        {settings.maxHints > 0 && (
          <button type="button" onClick={useHint} disabled={!!done || hintsLeft === 0 || !loaded}
            className="inline-flex items-center gap-1 bg-yellow-500/20 hover:bg-yellow-500/30 disabled:opacity-40 text-yellow-200 px-3 py-1 rounded-lg">
            <Lightbulb size={14} /> Hint ({hintsLeft})
          </button>
        )}
      </div>

      <div className="flex justify-center">
        <div className="relative inline-block max-w-full select-none touch-manipulation" onClick={onTap} role="button" tabIndex={-1} aria-label="Picture: tap the objects you find">
          <img
            ref={imgRef}
            src={model.imageUrl}
            alt={model.theme}
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className="block max-w-full w-auto h-auto max-h-[62vh] object-contain rounded-xl cursor-crosshair"
            // The picture keeps its own shape. The rows' imageWidth/imageHeight are not used for layout: every Find Object
            // row says 1024x512 for a 1024x1024 file, which squashed the picture to half height.
            style={loaded ? undefined : { minWidth: '12rem', minHeight: '12rem' }}
          />
          {!loaded && <p className="absolute inset-0 flex items-center justify-center text-white/70 text-sm">Loading picture...</p>}
          {isDiff && loaded && <span className="absolute top-0 bottom-0 left-1/2 w-px bg-white/30 pointer-events-none" />}
          {found.map((f) => (
            <span key={f.id}>
              {marker(f.x, f.y, 'w-9 h-9 border-[3px] border-green-400 bg-green-400/20 flex items-center justify-center', `f-${f.id}`, 'Found')}
              {isDiff && marker(mirrored(f.x), f.y, 'w-9 h-9 border-[3px] border-green-400/70', `fm-${f.id}`, 'Found')}
            </span>
          ))}
          {found.map((f) => {
            const at = place(f.x, f.y)
            return <Check key={`c-${f.id}`} size={16} className="absolute -translate-x-1/2 -translate-y-1/2 text-green-300 pointer-events-none" style={{ left: `${at.x}%`, top: `${at.y}%` }} />
          })}
          {hint && marker(hint.x, hint.y, 'w-12 h-12 border-[3px] border-yellow-300 bg-yellow-300/25 animate-pulse', 'hint', 'Hint')}
          {miss && marker(miss.x, miss.y, 'w-6 h-6 border-2 border-red-400 bg-red-400/30', `m-${miss.k}`, 'Miss')}
          {missed.map((t) => marker(t.x, t.y, 'w-10 h-10 border-[3px] border-dashed border-yellow-300', `x-${t.id}`, `Missed: ${t.name || t.description}`))}
        </div>
      </div>

      {hint && <p className="text-center text-yellow-200 text-sm">{hint.hint || hint.name || 'Look around the marked spot'}</p>}

      <TargetList type={type} targets={model.targets} foundIds={foundIds} reveal={!!done} />

      {done && (
        <Summary
          passed={done.passed}
          title={done.passed ? (isDiff ? 'All differences found!' : 'You found them all!') : "Time's up"}
          lines={[`Found ${done.found} of ${total}`, `Score: ${done.score}`]}
          onContinue={() => onAnswer(done.passed, `Found ${done.found} of ${total} (score ${done.score})`)}
        />
      )}
    </div>
  )
}

function TargetList({ type, targets, foundIds, reveal }) {
  if (type === 'find_differences') {
    // Descriptions give the answer away, so each shows only once it is found (or at the end).
    return (
      <ul className="flex flex-wrap justify-center gap-2 text-sm">
        {targets.map((t, i) => {
          const isFound = foundIds.includes(t.id)
          return (
            <li key={t.id} className={`px-3 py-1 rounded-full ${isFound ? 'bg-green-500/25 text-green-200' : 'bg-white/10 text-white/70'}`}>
              {isFound || reveal ? t.description : `Difference ${i + 1}`}
            </li>
          )
        })}
      </ul>
    )
  }
  return (
    <ul className="flex flex-wrap justify-center gap-2 text-sm">
      {targets.map((t) => {
        const isFound = foundIds.includes(t.id)
        return (
          <li key={t.id} title={t.description || t.hint} className={`px-3 py-1 rounded-full capitalize ${isFound ? 'bg-green-500/25 text-green-200 line-through' : 'bg-white/10 text-white'}`}>
            {t.name}
          </li>
        )
      })}
    </ul>
  )
}
