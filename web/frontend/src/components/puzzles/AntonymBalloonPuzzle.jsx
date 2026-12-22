import { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField, shuffle } from './puzzleUtils'
import { layoutBalloons, fontPxFor } from './antonymBalloonLayout'

const balloonColors = [
  'from-red-500 to-pink-500',
  'from-blue-500 to-indigo-500',
  'from-green-500 to-emerald-500',
  'from-yellow-500 to-orange-500',
  'from-purple-500 to-violet-500',
  'from-cyan-500 to-teal-500',
  'from-rose-500 to-red-500',
  'from-amber-500 to-yellow-500',
]

function extractAntonymPairs(puzzle) {
  // Handle deeply nested JSON: question -> JSON string -> question -> JSON string
  let data = puzzle.question
  for (let i = 0; i < 4; i++) {
    if (typeof data === 'string') {
      try { data = JSON.parse(data) } catch { break }
    }
    if (data?.pairs) break
    // If data.question is present, dig deeper
    if (data?.question) { data = data.question; continue }
    // If data is already an array of pairs, use it directly
    if (Array.isArray(data) && data.length > 0 && Array.isArray(data[0])) break
  }

  let rawPairs
  if (Array.isArray(data) && data.length > 0 && Array.isArray(data[0])) {
    // Direct array format: [["hot","cold"], ["happy","sad"]]
    rawPairs = data
  } else {
    rawPairs = data?.pairs || []
  }

  // Pairs can be [{word1, word2}] or [[word1, word2]]
  return rawPairs.map(p =>
    Array.isArray(p) ? p : [p.word1, p.word2]
  ).filter(p => p[0] && p[1])
}

export default function AntonymBalloonPuzzle({ puzzle, onAnswer }) {
  const pairs = extractAntonymPairs(puzzle)

  const [balloons, setBalloons] = useState([])
  const [selectedBalloon, setSelectedBalloon] = useState(null)
  const [popped, setPopped] = useState(new Set())
  const [wrongPair, setWrongPair] = useState(null)
  const [solved, setSolved] = useState(false)
  // Layout seed for this puzzle and the area's measured width: each balloon has its own grid cell (antonymBalloonLayout.js)
  const [seed, setSeed] = useState(1)
  const [areaWidth, setAreaWidth] = useState(0)
  // Room from the area's top to the bottom of the screen, less a fixed bottom nav (phones): a round fits without scrolling
  const [maxHeight, setMaxHeight] = useState(0)
  const areaRef = useRef(null)
  const measureRef = useRef(null)

  useLayoutEffect(() => {
    const el = areaRef.current
    if (!el) return undefined
    const measure = () => {
      setAreaWidth(el.clientWidth)
      const top = el.getBoundingClientRect().top + window.scrollY
      let navH = 0
      for (const nav of document.querySelectorAll('nav')) {
        const r = nav.getBoundingClientRect()
        // a bar pinned to the bottom edge (not a full-screen menu)
        const bar = r.height > 0 && r.height < window.innerHeight / 3 && r.bottom >= window.innerHeight - 1
        if (bar && getComputedStyle(nav).position === 'fixed') navH = Math.max(navH, r.height)
      }
      setMaxHeight(Math.max(200, window.innerHeight - navH - top - 8))
    }
    measureRef.current = measure
    measure()
    window.addEventListener('resize', measure)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    ro?.observe(document.body) // content above the area can load after it and push it down
    return () => { window.removeEventListener('resize', measure); ro?.disconnect() }
  }, [])

  useEffect(() => {
    const allWords = pairs.flat()
    const shuffled = shuffle(allWords).map((word, i) => ({
      id: i,
      word,
      color: balloonColors[i % balloonColors.length],
      floatSecs: 2 + Math.random(),
    }))
    setBalloons(shuffled)
    setSeed(Math.floor(Math.random() * 2 ** 31) + 1)
    setPopped(new Set())
    setSelectedBalloon(null)
    setSolved(false)
  }, [puzzle.puzzleId])

  // Measure again once the round has rendered: the area's top can still move while the page settles
  useEffect(() => {
    const t = setTimeout(() => measureRef.current?.(), 250)
    return () => clearTimeout(t)
  }, [puzzle.puzzleId, balloons.length])

  // Popped balloons leave their cell empty: the others do not move
  const layout = useMemo(() => layoutBalloons(balloons.length, areaWidth, seed, maxHeight), [balloons.length, areaWidth, seed, maxHeight])
  const { pillH, stringH, float } = layout.size

  const findPairIndex = (w1, w2) => {
    return pairs.findIndex(
      (p) =>
        (p[0].toLowerCase() === w1.toLowerCase() && p[1].toLowerCase() === w2.toLowerCase()) ||
        (p[1].toLowerCase() === w1.toLowerCase() && p[0].toLowerCase() === w2.toLowerCase())
    )
  }

  const handleTap = (balloon) => {
    if (solved || popped.has(balloon.id)) return

    if (!selectedBalloon) {
      setSelectedBalloon(balloon)
      return
    }

    if (selectedBalloon.id === balloon.id) {
      setSelectedBalloon(null)
      return
    }

    // Check if they're a pair
    const pairIdx = findPairIndex(selectedBalloon.word, balloon.word)
    if (pairIdx !== -1) {
      // Pop both
      setPopped((prev) => new Set([...prev, selectedBalloon.id, balloon.id]))
      setSelectedBalloon(null)

      const newPoppedCount = popped.size + 2
      if (newPoppedCount >= balloons.length) {
        setSolved(true)
        setTimeout(() => onAnswer(true, 'all-popped'), 800)
      }
    } else {
      setWrongPair({ a: selectedBalloon.id, b: balloon.id })
      setTimeout(() => {
        setWrongPair(null)
        setSelectedBalloon(null)
      }, 600)
    }
  }

  const handleTimeUp = () => {
    if (!solved) onAnswer(popped.size > 0, `${popped.size / 2}/${pairs.length}`)
  }

  return (
    <div className="space-y-3 sm:space-y-5">
      <PuzzleTimer timerStr={puzzle.timer || '2:00'} onTimeUp={handleTimeUp} paused={solved} />

      <div className="text-center space-y-1">
        <p className="text-white/50 text-xs uppercase tracking-widest font-semibold">
          Pop the Antonyms
          <span className="normal-case tracking-normal text-white/70" data-testid="balloon-progress">
            {' '}· {Math.floor(popped.size / 2)} / {pairs.length} pairs found
          </span>
        </p>
        <p className="text-white/60 text-sm">Tap pairs of opposite words to pop them</p>
      </div>

      {/* Balloon area */}
      <div
        ref={areaRef}
        data-testid="balloon-area"
        data-max-height={Math.round(maxHeight)}
        data-grid={`${layout.size.name} ${layout.cols}x${layout.rows}`}
        className="relative bg-white/5 rounded-2xl overflow-hidden"
        style={{ height: areaWidth ? layout.height : 300 }}
      >
        <AnimatePresence>
          {areaWidth > 0 && balloons.map((balloon, idx) => {
            if (popped.has(balloon.id)) return null
            const box = layout.boxes[idx]
            if (!box) return null
            const isSelected = selectedBalloon?.id === balloon.id
            const isWrong = wrongPair?.a === balloon.id || wrongPair?.b === balloon.id

            return (
              <motion.button
                key={balloon.id}
                initial={{ scale: 0, opacity: 0 }}
                animate={{
                  scale: isWrong ? [1, 1.1, 0.9, 1] : 1,
                  opacity: 1,
                  y: [0, -float, 0],
                }}
                exit={{ scale: 0, opacity: 0, transition: { duration: 0.3 } }}
                transition={{
                  y: { repeat: Infinity, duration: balloon.floatSecs, ease: 'easeInOut' },
                }}
                onClick={() => handleTap(balloon)}
                className="absolute"
                aria-pressed={isSelected}
                style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
              >
                <div
                  className={`flex items-center justify-center px-1 rounded-2xl bg-gradient-to-b ${balloon.color} text-white font-bold transition-all leading-tight text-center ${
                    isSelected ? 'scale-110' : ''
                  }`}
                  style={{
                    height: pillH,
                    fontSize: fontPxFor(balloon.word, box.w),
                    overflowWrap: 'break-word',
                    // Selected: a white ring inside a dark ring, readable on every balloon colour and background; wrong pair: red
                    boxShadow: isWrong
                      ? '0 0 0 3px #f87171, 0 0 0 5px rgba(17, 24, 39, 0.9)'
                      : isSelected
                        ? '0 0 0 3px #ffffff, 0 0 0 5px rgba(17, 24, 39, 0.9)'
                        : '0 6px 12px -4px rgba(0, 0, 0, 0.35)',
                  }}
                >
                  <span className="line-clamp-2">{balloon.word}</span>
                </div>
                {/* Balloon string */}
                <div className="w-px mx-auto bg-white/30" style={{ height: stringH }} />
              </motion.button>
            )
          })}
        </AnimatePresence>
      </div>

    </div>
  )
}
