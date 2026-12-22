// City Geography and Country Geography rules (phone: GeographyCitiesSelect.kt, GeographyCountriesSelect.kt). Pure logic.
// A round asks a number of places. For each: pick its continent (25 points; a wrong continent scores nothing and moves
// on), then place it on that continent's 6 x 8 grid (up to 50 points). The round is won with at least 60% of the
// maximum (75 points a question), as on the phone.
import { CITIES, COUNTRIES, GRID_ROWS, GRID_COLS, cellOf } from './geographyData.js'
import { tierOf, shuffled } from './rng.js'

export const CONTINENT_POINTS = 25
export const MAX_PER_QUESTION = 75
export const PASS_PERCENT = 60

// Phone: easy 8, medium 12, hard 15 questions, 30 seconds each. Expert and Master keep 15 questions with less time.
export const LEVELS = [
  { questions: 8, secondsEach: 30 },
  { questions: 12, secondsEach: 30 },
  { questions: 15, secondsEach: 30 },
  { questions: 15, secondsEach: 25 },
  { questions: 15, secondsEach: 20 },
]
export const levelOf = (difficulty) => LEVELS[tierOf(difficulty)]

/** The round's places, without repeats (the phone draws at random each time and can repeat one). */
export function pickQuestions(kind, count, rng = Math.random) {
  const pool = kind === 'countries' ? COUNTRIES : CITIES
  return shuffled(rng, pool).slice(0, Math.min(count, pool.length))
}

export const cityCell = (city) => cellOf(city.continent, city.lat, city.lon)
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
const manhattan = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])
const inGrid = ([r, c]) => r >= 0 && r < GRID_ROWS && c >= 0 && c < GRID_COLS

/** GeographyGridSystem.calculateGridScore: points by how many cells away the tap is. */
export function scoreCity(correct, selected) {
  const d = manhattan(correct, selected)
  const table = [[50, 'Perfect!'], [45, 'Excellent!'], [35, 'Very Good!'], [25, 'Good!'], [20, 'Close!'], [15, 'Not Bad!'], [10, 'Keep Trying!']]
  const [score, accuracy] = table[d] || [5, 'Try Again!']
  return { score, accuracy, isCorrect: d === 0, distance: d }
}

/** getCityHints: two of the four cells beside the right one (never the right cell itself). */
export function cityHintCells(correct, rng = Math.random) {
  const around = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dr, dc]) => [correct[0] + dr, correct[1] + dc]).filter(inGrid)
  return shuffled(rng, around).slice(0, 2)
}

/** getAcceptableCells(radius 1): the right cell and the eight around it, shown after a city is placed. */
export function nearbyCells(correct) {
  const out = []
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const cell = [correct[0] + dr, correct[1] + dc]
    if (inGrid(cell)) out.push(cell)
  }
  return out
}

/** getGeographicHint */
export function geographicHint(city, continentName) {
  const named = {
    'Los Angeles': 'on the west coast of the United States', Miami: 'in the southeastern United States',
    Vancouver: 'in western Canada', 'São Paulo': 'in southeastern Brazil', 'Rio de Janeiro': "on Brazil's eastern coast",
    Barcelona: "on Spain's Mediterranean coast", Mumbai: "on India's western coast", Shanghai: "on China's eastern coast",
    'Hong Kong': "on China's southern coast", Sydney: "on Australia's eastern coast", Melbourne: 'in southeastern Australia',
  }
  if (city.capital) return `the capital of ${city.country}`
  if (named[city.name]) return named[city.name]
  if (city.lat > 50) return `in the northern part of ${continentName}`
  if (city.lat < -20) return `in the southern part of ${continentName}`
  if (city.lon < -100) return `in the western part of ${continentName}`
  if (city.lon > 100) return `in the eastern part of ${continentName}`
  return `located in ${continentName}`
}

const key = ([r, c]) => `${r},${c}`
const isAdjacent = (a, b) => { const dr = Math.abs(a[0] - b[0]), dc = Math.abs(a[1] - b[1]); return dr <= 1 && dc <= 1 && !(dr === 0 && dc === 0) }

/**
 * GeographyCountryGridSystem.calculateGridScore, with two fixes:
 * - its share thresholds round down, so for a one-cell country any selection at all scored 45: each now needs at least one cell;
 * - selecting most of the grid scored 45 for any country: more than twice the country's cells plus one scores at most 15.
 */
export function scoreCountry(correctCells, selectedCells) {
  const correct = new Map(correctCells.map((c) => [key(c), c]))
  const selected = new Map(selectedCells.map((c) => [key(c), c]))
  const total = correct.size
  const exact = [...selected.keys()].filter((k) => correct.has(k)).length
  let neighbor = 0, close = 0
  for (const s of selected.values()) for (const c of correct.values()) {
    if (isAdjacent(s, c)) neighbor++
    const d = manhattan(s, c)
    if (d === 2) close++
  }
  const nearby = (max) => [...selected.values()].some((s) => [...correct.values()].some((c) => manhattan(s, c) <= max))
  const need = (share) => Math.max(1, Math.floor(total * share))
  const perfect = exact === total && selected.size === total
  let score
  if (perfect) score = 50
  else if (exact >= need(0.7)) score = 45
  else if (exact + neighbor >= need(0.6)) score = 40
  else if (exact + neighbor + close >= need(0.5)) score = 35
  else if (exact >= need(0.4) || neighbor >= 2) score = 30
  else if (exact >= 1 || neighbor + close >= 3) score = 25
  else if (neighbor >= 1 || close >= 2) score = 20
  else if (nearby(2)) score = 15
  else if (nearby(3)) score = 10
  else score = 5
  if (!perfect && selected.size > 2 * total + 1) score = Math.min(score, 15)
  const accuracy = score >= 45 ? 'Excellent placement!' : score >= 35 ? 'Very good!' : score >= 25 ? 'Good job!' : score >= 15 ? 'Getting close!' : score >= 10 ? 'In the right area!' : 'Keep trying!'
  return { score, accuracy, isCorrect: perfect }
}

/** getExpandedValidArea: the country's cells and every cell next to them (the country game's hint). */
export function expandedArea(cells) {
  const out = new Map()
  for (const [r, c] of cells) for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const cell = [r + dr, c + dc]
    if (inGrid(cell)) out.set(key(cell), cell)
  }
  return [...out.values()]
}

/** Completion: percent of the maximum for the round's question count (phone: totalScore / (maxQuestions * 75)). */
export function finalPercent(totalScore, questions) {
  return Math.floor((totalScore / (questions * MAX_PER_QUESTION)) * 100)
}
export const passed = (totalScore, questions) => (totalScore / (questions * MAX_PER_QUESTION)) * 100 >= PASS_PERCENT
