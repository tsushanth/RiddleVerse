import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as lb from './lib/letterBalloonsLogic.js'
import {
  stats, seedFor, difficultyOf, useGameSession, SrOnly, usePhysicalKeys, Keyboard, ActionButton, ResultCard, withWordGame,
} from './WordPuzzleUi.jsx'

const BALLOON = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#f97316', '#ec4899', '#14b8a6']
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// CSS (not SMIL) so the burst starts when the popped balloon is drawn, not at page load.
const POP_CSS = `
.lb-burst{transform-box:fill-box;transform-origin:center;animation:lb-burst .3s ease-out forwards}
.lb-ray{opacity:0;animation:lb-flash .6s ease-out forwards}
.lb-poptext{opacity:0;animation:lb-flash 1s ease-out forwards}
@keyframes lb-burst{from{transform:scale(1);opacity:1}to{transform:scale(1.7);opacity:0}}
@keyframes lb-flash{0%{opacity:0}20%{opacity:1}70%{opacity:1}100%{opacity:0}}
`

/** The balloon bunch. Balloons [0, left) fly; the rest are popped. `pop` = { i, n }: balloon i just popped (n restarts the burst). */
function Balloons({ left, total, height, pop }) {
  const W = 320
  const gap = Math.min(40, (W - 40) / Math.max(total, 1))
  const x0 = W / 2 - (gap * (total - 1)) / 2
  const animate = !reducedMotion()
  return (
    <svg viewBox="0 0 320 130" style={{ height, width: 'auto', maxWidth: '100%' }} role="img" aria-label={`${left} of ${total} balloons left`}>
      <style>{POP_CSS}</style>
      <rect x="145" y="112" width="30" height="14" fill="#8d6e63" />
      {Array.from({ length: total }, (_, i) => {
        const cx = x0 + gap * i
        const cy = 30 + (i % 2 ? 14 : 0)
        const color = BALLOON[i % BALLOON.length]
        if (i < left) {
          return (
            <g key={i}>
              <line x1={cx} y1={cy + 18} x2={160} y2={112} stroke="#d1c4e9" strokeWidth="1.5" />
              <ellipse cx={cx} cy={cy} rx="15" ry="18" fill={color} />
              <path d={`M${cx - 3} ${cy + 21} l3 -4 l3 4 z`} fill={color} />
            </g>
          )
        }
        const bursting = animate && pop && pop.i === i
        return (
          <g key={bursting ? `pop-${i}-${pop.n}` : `gone-${i}`} data-popped="1">
            {/* what is left of a popped balloon: a limp string and a torn scrap */}
            <path d={`M${cx} ${cy + 22} q 6 30 ${(160 - cx) * 0.5} 60`} stroke="#d1c4e9" strokeWidth="1.2" strokeDasharray="3 3" fill="none" opacity=".6" />
            <path d={`M${cx - 9} ${cy + 12} l6 10 l3 -4 l3 4 l6 -10 l-5 -4 l-4 4 l-4 -4 z`} fill={color} opacity=".85" />
            {bursting && (
              <g>
                <ellipse className="lb-burst" cx={cx} cy={cy} rx="15" ry="18" fill={color} />
                {Array.from({ length: 8 }, (_, k) => {
                  const a = (k * Math.PI) / 4
                  return (
                    <line key={k} className="lb-ray" x1={cx + Math.cos(a) * 10} y1={cy + Math.sin(a) * 10} x2={cx + Math.cos(a) * 24} y2={cy + Math.sin(a) * 24}
                      stroke={color} strokeWidth="3" strokeLinecap="round" />
                  )
                })}
                <text className="lb-poptext" x={cx} y={cy - 22} textAnchor="middle" fontSize="12" fontWeight="800" fill="#fff">POP!</text>
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/** Sizes the balloon bunch and keys so the game (word, keys) fits in the window without scrolling, as on the phone. */
const B_MAX = 130
const B_MIN = 64
const K_MAX = 48
const K_MIN = 34
function docTop(el) {
  let y = 0
  for (let e = el; e; e = e.offsetParent) y += e.offsetTop
  return y
}
function useFit(rootRef, bunchRef, keysRef, deps) {
  const [fit, setFit] = useState({ b: B_MAX, k: K_MAX })
  const refit = useCallback(() => {
    const root = rootRef.current
    if (!root) return
    const nav = document.querySelector('nav.fixed.bottom-0')
    const navH = nav && getComputedStyle(nav).display !== 'none' ? nav.offsetHeight : 0
    // window height minus everything above the game, the bottom tab bar, and the card's bottom padding plus a margin
    const avail = window.innerHeight - docTop(root) - navH - 36
    const bunchH = bunchRef.current?.offsetHeight || 0
    const keysH = keysRef.current?.offsetHeight || 0
    const fixed = root.offsetHeight - bunchH - keysH // everything that does not shrink
    const rowGaps = keysRef.current ? 12 : 0
    const room = avail - fixed - rowGaps
    // keys keep their full size while the bunch can shrink; then both shrink to their floors
    const k = keysRef.current ? Math.round(Math.min(K_MAX, Math.max(K_MIN, (room - B_MIN) / 3))) : K_MAX
    const b = Math.round(Math.min(B_MAX, Math.max(B_MIN, room - (keysRef.current ? 3 * k : 0))))
    setFit((f) => (Math.abs(f.b - b) > 1 || f.k !== k ? { b, k } : f))
  }, [rootRef, bunchRef, keysRef])
  useLayoutEffect(() => { refit() }, [refit, ...deps]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    window.addEventListener('resize', refit)
    const t = setTimeout(refit, 450) // after the card's entry animation and web fonts
    return () => { window.removeEventListener('resize', refit); clearTimeout(t) }
  }, [refit])
  return fit
}

function Game({ puzzle, onAnswer }) {
  const difficulty = difficultyOf(puzzle)
  // The level (1..5) picks the word length and balloon count: Expert and Master get fewer balloons than Hard.
  const level = lb.levelName(puzzle?.level ?? puzzle?.difficulty)
  const data = useMemo(() => lb.generate(level, seedFor(puzzle, 'letterballoons')), [puzzle, level])
  const session = useGameSession('letterballoons', difficulty)
  const [g, setG] = useState(() => lb.newGame(data.word, data.category, data.lives))
  const [announce, setAnnounce] = useState('')
  const [pop, setPop] = useState(null)
  const rootRef = useRef(null)
  const bunchRef = useRef(null)
  const keysRef = useRef(null)
  const resultRef = useRef(null)
  const recorded = useRef(false)
  const [snap, setSnap] = useState(null)
  const over = lb.isOver(g)
  const won = lb.isWon(g)
  const score = lb.score(g)

  useEffect(() => {
    if (over && !recorded.current) {
      recorded.current = true
      stats.record('letterballoons', won)
      setSnap(stats.snapshot('letterballoons'))
      session.finish(won, score)
    }
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (next, c) => {
    if (next === g) return
    session.move()
    if (c) {
      const hit = g.word.includes(c)
      if (!hit) { session.mistake(); setPop({ i: lb.livesLeft(next), n: Date.now() }) }
      setAnnounce(hit ? `${c.toUpperCase()} is in the word` : `${c.toUpperCase()} is not in the word. ${lb.livesLeft(next)} balloons left`)
    }
    setG(next)
  }
  const press = (c) => apply(lb.guess(g, c), c)
  usePhysicalKeys((k) => { if (k.length === 1) press(k) }, !over)

  const masked = lb.maskedLetters(g)
  const groups = []
  let cur = []
  masked.forEach((ch, i) => {
    if (ch === ' ') { groups.push(cur); cur = [] } else cur.push({ ch, real: g.word[i], pos: i + 1 })
  })
  groups.push(cur)
  const states = {}
  g.guessed.forEach((c) => { states[c] = g.word.includes(c) ? 'correct' : 'absent' })
  const wrong = lb.wrongLetters(g)
  // Tiles share the row: up to 36px each, narrower for long words (13 letters on a phone) so the word never overflows.
  const longest = Math.max(1, ...groups.map((grp) => grp.length))
  const tileW = `min(36px, calc((100cqw - ${(longest - 1) * 4}px) / ${longest}))`
  const tileStyle = { width: tileW, fontSize: `min(18px, calc(${tileW} * 0.6))` }
  const fit = useFit(rootRef, bunchRef, keysRef, [over, groups.length, wrong.length > 0])
  useEffect(() => {
    if (over) resultRef.current?.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [over])

  return (
    <div ref={rootRef} className="space-y-2 flex flex-col items-center">
      <div className="text-center">
        <p className="text-yellow-200 font-bold leading-tight">Category: {g.category}</p>
        <p className="text-white/60 text-xs">Guess the word before the balloons are all popped</p>
      </div>
      <div ref={bunchRef} className="w-full flex justify-center">
        <Balloons left={lb.livesLeft(g)} total={g.maxLives} height={fit.b} pop={pop} />
      </div>
      <div className="space-y-1.5 w-full" style={{ containerType: 'inline-size' }} aria-label="Word">
        {groups.map((grp, gi) => (
          <div key={gi} className="flex gap-1 justify-center w-full">
            {grp.map((t) => {
              const shown = t.ch || (lb.isLost(g) ? t.real : '')
              return (
                <div key={t.pos} aria-label={`Letter ${t.pos}, ${shown ? shown.toUpperCase() : 'hidden'}`}
                  style={tileStyle}
                  className={`shrink-0 h-11 flex items-center justify-center rounded-md border-2 font-extrabold bg-white/10 ${
                    !t.ch && lb.isLost(g) ? 'border-red-400 text-red-300' : 'border-white/40 text-white'}`}>
                  {shown.toUpperCase()}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <p className="text-white text-sm">
          Balloons left: {lb.livesLeft(g)}/{g.maxLives}
          {wrong.length > 0 && <>&nbsp;&nbsp;Missed: {wrong.map((c) => c.toUpperCase()).join(' ')}</>}
        </p>
        {!over && (
          <ActionButton onClick={() => { session.hint(); setG(lb.hint(g)) }} label="Hint: reveal one letter for a score penalty">Hint (-20 pts)</ActionButton>
        )}
      </div>
      <SrOnly>{announce}</SrOnly>
      {!over ? (
        <div ref={keysRef} className="w-full">
          <Keyboard keyStates={states} onLetter={press} showActions={false} keyHeight={fit.k} />
        </div>
      ) : (
        <div ref={resultRef} className="w-full">
        <ResultCard
          success={won} score={score}
          headline={won ? 'You saved the balloons!' : `The word was ${g.word.toUpperCase()}`}
          snapshot={snap}
          onContinue={() => onAnswer(won, g.guessed.join(''))}
        />
        </div>
      )}
    </div>
  )
}
export default withWordGame(Game, 'letterballoons')
