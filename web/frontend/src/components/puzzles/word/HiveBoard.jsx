import { useEffect, useState } from 'react'

// The one hive picture. The Word Hive tutorial and the real game both draw their seven hexagons here, so the two
// cannot drift apart again. Cells come in this order: 0 1 / 2 3 4 / 5 6, and cell 3 is the centre.
export const HIVE_ROWS = [[0, 1], [2, 3, 4], [5, 6]]
export const HIVE_CENTRE = 3
// Where the six outer letters go (everything except the centre), in reading order.
export const HIVE_OUTER_SLOTS = [0, 1, 2, 4, 5, 6]

const CLIP = 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)'
// The same hexagon in the 78 x 88 cell, pulled in a little, for the centre outline and the keyboard focus ring.
const INNER = '39,7 71,25.5 71,62.5 39,81 7,62.5 7,25.5'
const NEAR_EDGE = '39,3 75,24 75,64 39,85 3,64 3,24'

/** True when the person asked the system for less motion. Safe on the server and in old browsers. */
export function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

function useReducedMotion(override) {
  const [reduced, setReduced] = useState(() => (override === undefined ? prefersReducedMotion() : override))
  useEffect(() => {
    if (override !== undefined) { setReduced(override); return undefined }
    let mq
    try { mq = window.matchMedia('(prefers-reduced-motion: reduce)') } catch { return undefined }
    const on = () => setReduced(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [override])
  return reduced
}

function hexStyle(cell) {
  const centre = !!cell.centre
  const bg = cell.selected && centre ? '#E08A00' : centre ? '#FFB020' : cell.selected ? '#8B5CF6' : 'rgba(255,255,255,0.18)'
  return { width: 78, height: 88, background: bg, color: centre ? '#3B2A00' : '#fff', clipPath: CLIP }
}

/**
 * Seven hexagons in rows of 2, 3 and 2.
 *   cells      7 items: { letter, centre?, selected?, label? } (label is the spoken name)
 *   onCell(i)  called with the cell index when a cell is tapped
 *   focus      cell indexes to pulse (the tutorial uses this to point at cells)
 *   disabled   true while nothing can be tapped
 *   enhanced   the game look: a star and inner outline on the centre cell (so colour is not the only cue),
 *              press and hover feedback, and the shuffle animation
 *   shuffleKey changes each time the outer letters are shuffled; enhanced boards animate the outer cells then
 *   reducedMotion  override for the system setting (tests); undefined follows prefers-reduced-motion
 */
export default function HiveBoard({ cells, onCell, focus = [], disabled = false, label = 'Hive', enhanced = false, shuffleKey = 0, reducedMotion }) {
  const reduced = useReducedMotion(reducedMotion)
  const animate = enhanced && !reduced && shuffleKey > 0
  return (
    <div className="flex flex-col items-center py-1" role="group" aria-label={label} data-hive-board="" data-enhanced={enhanced ? 'true' : 'false'}>
      {HIVE_ROWS.map((row, ri) => (
        <div key={ri} className="flex gap-1" style={{ marginTop: ri ? -18 : 0 }}>
          {row.map((i) => {
            const cell = cells[i]
            const isFocus = focus.includes(i)
            const centre = !!cell.centre
            const spin = animate && !centre
            return (
              <span
                key={spin ? `${i}-${shuffleKey}` : i}
                className={`${isFocus ? 'motion-safe:animate-pulse' : ''}${spin ? ' hive-shuffle' : ''}`}
                style={{ filter: isFocus ? 'drop-shadow(0 0 7px #fde047)' : undefined, ...(spin ? { animationDelay: `${HIVE_OUTER_SLOTS.indexOf(i) * 35}ms` } : null) }}
              >
                <button
                  type="button" disabled={disabled} onClick={() => onCell(i)}
                  aria-label={cell.label || `Letter ${cell.letter}${centre ? ', centre letter' : ''}`}
                  data-hive-cell={i} data-centre={centre ? 'true' : undefined}
                  className={`group relative flex items-center justify-center text-2xl font-extrabold focus:outline-none transition-colors duration-150${
                    enhanced ? ' touch-manipulation transition-transform enabled:hover:brightness-110 enabled:active:scale-90 enabled:active:brightness-95' : ''}`}
                  style={hexStyle(cell)}
                >
                  <svg viewBox="0 0 78 88" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" focusable="false">
                    {centre && enhanced && (
                      <>
                        <polygon points={INNER} fill="none" stroke="#3B2A00" strokeWidth="2" />
                        <text x="39" y="78" textAnchor="middle" fontSize="13" fill="#3B2A00">{'★'}</text>
                      </>
                    )}
                    <polygon points={NEAR_EDGE} fill="none" stroke="#fff" strokeWidth="4" className="opacity-0 group-focus-visible:opacity-100" />
                  </svg>
                  <span aria-hidden="true" className="relative">{cell.letter}</span>
                </button>
              </span>
            )
          })}
        </div>
      ))}
    </div>
  )
}
