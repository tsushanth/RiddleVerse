// One small "mini board" picture per game, used by the home tiles, the /play index and each game's page header.
// Decorative (aria-hidden) by default because it always sits next to the game's name; pass `label` (the game name)
// where the picture stands alone. Types without art fall back to `fallback` (the tile's old lucide icon) or a puzzle piece.
import { Puzzle } from 'lucide-react'
import { ART, ALIASES } from './gameIconArt'

// Each game's home-tile colour, used as the picture's accent where the caller does not pass one (the /play pages).
export const GAME_ACCENTS = {
  anagram: '#ec4899', letterset: '#3b82f6', wordsnake: '#eab308', wordsearch: '#14b8a6', wordprefix: '#22c55e',
  synonyms: '#8b5cf6', antonyms: '#f97316', crossword: '#6366f1', sentencetransitions: '#f43f5e', crypto: '#0ea5e9',
  contextswitch: '#7c3aed', connotationwords: '#a16207', wordguess: '#16a34a', wordladder: '#3b82f6',
  letterballoons: '#ef4444', wordhive: '#f59e0b', codecracker: '#9b5de5', linkup: '#06b6d4',
  trivia: '#f97316', math: '#2563eb', mathcrossword: '#0d9488', mathexpression: '#3b82f6', numbersequence: '#0ea5e9',
  numbersum: '#22c55e', mathcomparison: '#8b5cf6', mathestimation: '#f59e0b', percentages: '#ef4444', average: '#06b6d4',
  division: '#a855f7', subtraction: '#ec4899', discounts: '#10b981', mathtipping: '#f97316', purchasing: '#6366f1',
  conversion: '#14b8a6', dualcard: '#f43f5e',
  sudoku: '#6366f1', binarygrid: '#14b8a6', cagemath: '#f59e0b', signgrid: '#ec4899',
  memorystory: '#22c55e', memoryretention: '#8b5cf6', memorypreviouspair: '#f97316', imagevortex: '#0d9488',
  pinballdeflector: '#6366f1', colormatching: '#e11d48', memorysequencing: '#0ea5e9', memoryprevioussingle: '#ec4899',
  uniqueobject: '#3b82f6', colortextmatching: '#ef4444',
  imagepuzzle: '#f97316', colorshapematching: '#8b5cf6', memorysquares: '#3b82f6', triangledotmemory: '#22c55e',
  symmetry: '#06b6d4', realorai: '#f43f5e', progressiverevelation: '#d946ef',
  find_object: '#0ea5e9', waldopuzzle: '#22c55e', find_differences: '#f59e0b', imagequestion: '#a855f7', imagematch: '#ec4899',
  symbolswipe: '#f59e0b', musicidentification: '#8b5cf6',
  pixellogic: '#3b82f6', tubetint: '#10b981', piecepack: '#f59e0b', crateshift: '#8b5cf6', conduit: '#0ea5e9', trail: '#7c3aed',
  tilemerge: '#f97316', slidetiles: '#3b82f6', lightflip: '#eab308', safesweep: '#22c55e', disctower: '#a855f7', flowpuzzle: '#06b6d4',
  geography_cities: '#16a34a', geography_countries: '#0284c7',
  riddles: '#f59e0b', crowns: '#e11d48',
}

const DEFAULT_ACCENT = '#6366f1'

// The art key for a game type or any spelling of it ('memoryStory', 'synonymgrouping', ...), or null.
export function gameIconKey(type) {
  if (!type) return null
  const raw = String(type)
  if (ART[raw]) return raw
  const low = raw.toLowerCase()
  if (ART[low]) return low
  if (ALIASES[low]) return ALIASES[low]
  return null
}

export const hasGameIcon = (type) => gameIconKey(type) !== null

export default function GameIcon({ type, accent, size = 44, label, fallback: Fallback = Puzzle, className = '' }) {
  const key = gameIconKey(type)
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true }
  if (!key) {
    return (
      <span className={`inline-flex items-center justify-center rounded-[22%] bg-white/20 shrink-0 ${className}`} style={{ width: size, height: size }} {...a11y}>
        <Fallback className="text-white" size={Math.round(size * 0.46)} aria-hidden="true" />
      </span>
    )
  }
  const a = accent || GAME_ACCENTS[key] || DEFAULT_ACCENT
  return (
    <svg
      viewBox="0 0 48 48" width={size} height={size} className={`shrink-0 ${className}`} focusable="false" data-game-icon={key}
      fontFamily="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" fontWeight="700"
      textAnchor="middle" dominantBaseline="central" {...a11y}
    >
      <rect x="1" y="1" width="46" height="46" rx="11" fill="#fff" />
      {ART[key](a)}
    </svg>
  )
}
