// Pair Match (type colorshapematching) themes: each theme swaps the six shapes for six symbols of its own (emoji, so no image assets and no
// licences). A card keeps its stored `shape`; the theme maps that shape's index to its symbol, so matching (colour plus
// symbol) is unchanged and switching theme mid-game just redraws the same board. On emoji themes the colour is shown as
// a thick ring and a tinted disc behind the symbol (emoji cannot be recoloured).

export const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'star', 'hexagon']

// The colours being matched, and the dark face every turned card shows them on: each colour is at least 4:1 against it
// (the old see-through face let Purple sit on the purple page at about 1.3:1).
export const COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#f97316', '#ec4899', '#06b6d4']
export const COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange', 'Pink', 'Cyan']
export const CARD_FACE = '#0f172a'

/** WCAG contrast ratio of two #rrggbb colours. */
export function contrastRatio(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// Six symbols per theme, picked to differ in outline and main colour at 40px.
export const THEMES = [
  { id: 'shapes', label: 'Shapes', icon: '\u{1F537}', symbols: null },
  { id: 'animals', label: 'Animals', icon: '\u{1F43E}', symbols: [['\u{1F418}', 'elephant'], ['\u{1F992}', 'giraffe'], ['\u{1F422}', 'turtle'], ['\u{1F427}', 'penguin'], ['\u{1F98A}', 'fox'], ['\u{1F430}', 'rabbit']] },
  { id: 'food', label: 'Fruits & Food', icon: '\u{1F34E}', symbols: [['\u{1F34E}', 'apple'], ['\u{1F34C}', 'banana'], ['\u{1F347}', 'grapes'], ['\u{1F355}', 'pizza'], ['\u{1F955}', 'carrot'], ['\u{1F369}', 'doughnut']] },
  { id: 'vehicles', label: 'Vehicles', icon: '\u{1F697}', symbols: [['\u{1F697}', 'car'], ['\u2708\uFE0F', 'airplane'], ['\u{1F6B2}', 'bicycle'], ['\u{1F682}', 'train'], ['\u26F5', 'sailboat'], ['\u{1F681}', 'helicopter']] },
  { id: 'space', label: 'Space', icon: '\u{1F680}', symbols: [['\u{1F680}', 'rocket'], ['\u{1F319}', 'moon'], ['\u2B50', 'star'], ['\u{1FA90}', 'planet'], ['\u{1F6F8}', 'flying saucer'], ['\u{1F30D}', 'earth']] },
  { id: 'sea', label: 'Sea Creatures', icon: '\u{1F419}', symbols: [['\u{1F419}', 'octopus'], ['\u{1F420}', 'fish'], ['\u{1F980}', 'crab'], ['\u{1F433}', 'whale'], ['\u{1F421}', 'blowfish'], ['\u{1F41A}', 'shell']] },
  { id: 'sports', label: 'Sports', icon: '\u26BD', symbols: [['\u26BD', 'soccer ball'], ['\u{1F3C0}', 'basketball'], ['\u{1F3C8}', 'football'], ['\u{1F3BE}', 'tennis ball'], ['\u26F3', 'golf flag'], ['\u{1F94A}', 'boxing glove']] },
  { id: 'weather', label: 'Weather', icon: '\u{1F308}', symbols: [['\u2600\uFE0F', 'sun'], ['\u2601\uFE0F', 'cloud'], ['\u26A1', 'lightning'], ['\u{1F308}', 'rainbow'], ['\u2744\uFE0F', 'snowflake'], ['\u2614', 'umbrella']] },
  { id: 'bugs', label: 'Bugs', icon: '\u{1F41E}', symbols: [['\u{1F41D}', 'bee'], ['\u{1F41E}', 'ladybug'], ['\u{1F98B}', 'butterfly'], ['\u{1F41B}', 'caterpillar'], ['\u{1F40C}', 'snail'], ['\u{1F577}\uFE0F', 'spider']] },
]

export const DEFAULT_THEME = 'shapes'
export const THEME_STORAGE_KEY = 'rv_colorshape_theme'
export const THEME_PARAM = 'theme'

const ALIASES = { fruits: 'food', fruit: 'food', 'fruits-food': 'food', 'sea-creatures': 'sea', ocean: 'sea', insects: 'bugs', shape: 'shapes', animal: 'animals', vehicle: 'vehicles', sport: 'sports' }

/** A known theme id for any input (case, aliases), else null. */
export function normalizeTheme(value) {
  if (typeof value !== 'string') return null
  const v = value.trim().toLowerCase().replace(/[\s_&]+/g, '-').replace(/-+/g, '-')
  const id = ALIASES[v] || v
  return THEMES.some((t) => t.id === id) ? id : null
}

export function themeById(id) {
  return THEMES.find((t) => t.id === id) || THEMES[0]
}

/** URL ?theme= wins (shared links), then the saved choice, then Shapes. */
export function resolveTheme(search, getStorage) {
  try {
    const fromUrl = normalizeTheme(new URLSearchParams(search || '').get(THEME_PARAM))
    if (fromUrl) return fromUrl
  } catch { /* bad query string: ignore */ }
  try {
    const saved = normalizeTheme(getStorage?.()?.getItem(THEME_STORAGE_KEY))
    if (saved) return saved
  } catch { /* private mode */ }
  return DEFAULT_THEME
}

/** The theme in use on this page (browser only; Shapes elsewhere). Read by the page for analytics. */
export function currentTheme() {
  if (typeof window === 'undefined') return DEFAULT_THEME
  return resolveTheme(window.location.search, () => window.localStorage)
}

/** Save the choice and put it in the address bar so the link shares the theme (Shapes = no parameter). */
export function saveTheme(id) {
  const theme = normalizeTheme(id) || DEFAULT_THEME
  if (typeof window === 'undefined') return theme
  try { window.localStorage.setItem(THEME_STORAGE_KEY, theme) } catch { /* private mode: not remembered */ }
  try {
    const url = new URL(window.location.href)
    if (theme === DEFAULT_THEME) url.searchParams.delete(THEME_PARAM)
    else url.searchParams.set(THEME_PARAM, theme)
    window.history.replaceState(window.history.state, '', url.toString())
  } catch { /* no history API */ }
  return theme
}

/** { glyph, name } for a card's shape under a theme; glyph is null on Shapes (drawn with CSS). */
export function symbolFor(themeId, shape) {
  const idx = Math.max(0, SHAPES.indexOf(shape))
  const theme = themeById(themeId)
  if (!theme.symbols) return { glyph: null, name: SHAPES[idx] }
  const [glyph, name] = theme.symbols[idx % theme.symbols.length]
  return { glyph, name }
}

/** Spoken/tooltip name, e.g. "Red elephant". */
export function cardLabel(themeId, card) {
  const { name } = symbolFor(themeId, card?.shape)
  const colour = card?.colorName || ''
  return `${colour} ${name}`.trim()
}

// Boards per level (1..5): an even number of cards in a full rectangle, so no cell is ever left empty.
// Easy 4x3 (6 pairs), Medium 4x4 (8), Hard 5x4 (10), Expert 6x5 (15), Master 6x6 (18). Fits the 8 colours x 6 symbols.
const BOARDS = { 1: [4, 3], 2: [4, 4], 3: [5, 4], 4: [6, 5], 5: [6, 6] }
const LABEL_LEVEL = { easy: 1, medium: 2, hard: 3, expert: 4, master: 5 }

/** The page's level (1..5) or a stored label as 1..5; unknown -> Medium. */
export function levelOf(difficulty) {
  const n = LABEL_LEVEL[String(difficulty ?? '').toLowerCase()] ?? Number(difficulty)
  if (!Number.isFinite(n) || n < 1) return 2
  return Math.min(5, Math.round(n))
}

/** { cols, rows, pairs } for a level; cols >= rows (the board may be turned on a tall screen). */
export function boardFor(difficulty) {
  const [cols, rows] = BOARDS[levelOf(difficulty)]
  return { cols, rows, pairs: (cols * rows) / 2 }
}

/** Countdown for a board: 15 seconds a pair (Easy 1:30 ... Master 4:30). */
export function timerFor(pairs) {
  const s = Math.max(60, pairs * 15)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Columns, rows and card size (px) that fit a box: the board turned whichever way gives bigger cards.
 * width/height = room for the board, gap = px between cards.
 */
export function fitBoard({ cols, rows }, width, height, gap = 6, maxCell = 88, minCell = 34) {
  const cell = (c, r) => Math.floor(Math.max(minCell, Math.min(maxCell, (width - gap * (c - 1)) / c, (height - gap * (r - 1)) / r)))
  const wide = cell(cols, rows)
  const tall = cell(rows, cols)
  // Turn it only when that gives bigger cards (at the size cap both ways it stays wide)
  return tall > wide ? { cols: rows, rows: cols, cell: tall } : { cols, rows, cell: wide }
}
