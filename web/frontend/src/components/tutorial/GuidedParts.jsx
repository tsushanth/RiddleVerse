import { useLayoutEffect, useRef, useState } from 'react'
import { COLOR_NAMES, COLOR_SYMBOLS, COLOR_HEX } from '../puzzles/word/lib/codeCrackerLogic.js'

/**
 * The label that points at the one highlighted control: a yellow speech bubble with an arrow, placed above its parent
 * (the parent must be `relative`). It keeps itself inside the screen and the arrow keeps pointing at the control.
 */
export function Pointer({ children }) {
  const ref = useRef(null)
  const [shift, setShift] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const fit = () => {
      const r = el.getBoundingClientRect()
      const vw = document.documentElement.clientWidth
      const left = r.left - shift
      const right = r.right - shift
      const want = left < 8 ? 8 - left : right > vw - 8 ? vw - 8 - right : 0
      if (Math.abs(want - shift) > 0.5) setShift(want)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  })
  return (
    <span
      ref={ref} data-testid="tutorial-pointer" role="presentation"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2.5 whitespace-nowrap rounded-lg bg-yellow-300 px-2.5 py-1 text-sm font-bold text-gray-900 shadow-lg"
      style={{ transform: `translateX(calc(-50% + ${shift}px))` }}
    >
      {children}
      <span aria-hidden="true" className="absolute top-full h-0 w-0 border-x-[7px] border-t-[8px] border-x-transparent border-t-yellow-300" style={{ left: `calc(50% - ${shift}px)`, transform: 'translateX(-50%)' }} />
    </span>
  )
}

const NAME_SRC = `(?:${COLOR_NAMES.join('|')}) (?:${COLOR_SYMBOLS.join('|')})`
const DOT_SRC = '(?:black|white) dots?|empty rings?'
const SPLIT_G = new RegExp(`(${NAME_SRC}|${DOT_SRC})`)
const PEG_RE = new RegExp(`^(${COLOR_NAMES.join('|')}) (${COLOR_SYMBOLS.join('|')})$`)

const dotClass = (kind) => (kind === 'black' ? 'bg-black border-white' : kind === 'white' ? 'bg-white border-white' : 'border-white/40')

/** Text where "Red ●" shows the real peg (colour and shape) and "black dot" / "white dot" / "empty ring" show the real clue dot. */
export function RichText({ text }) {
  const parts = text.split(SPLIT_G)
  return parts.map((part, i) => {
    if (!part) return null
    const peg = part.match(PEG_RE)
    if (peg) {
      const c = COLOR_NAMES.indexOf(peg[1])
      return (
        <span key={i} className="whitespace-nowrap font-bold">
          <span className="sr-only">{part}</span>
          <span aria-hidden="true">
            <span className="mr-1 inline-flex h-[1.3em] w-[1.3em] translate-y-[0.2em] items-center justify-center rounded-full border border-white/70 text-[0.8em]" style={{ background: COLOR_HEX[c], color: c === 3 ? '#000' : '#fff' }}>{peg[2]}</span>
            {peg[1]}
          </span>
        </span>
      )
    }
    const dot = part.match(/^(black|white|empty) (?:dots?|rings?)$/)
    if (dot) {
      const kind = dot[1] === 'empty' ? 'ring' : dot[1]
      return (
        <span key={i} className="whitespace-nowrap font-bold">
          <span aria-hidden="true" className={`mr-1 inline-block h-[0.85em] w-[0.85em] translate-y-[0.1em] rounded-full border-2 ${dotClass(kind)}`} />
          {part}
        </span>
      )
    }
    return <span key={i}>{part}</span>
  })
}
