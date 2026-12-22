// Image Vortex (type key `imagevortex`), ported from the Android app.
// Source of truth: android/.../AdaptiveImageVortexPuzzleScreen.kt (the screen the phone plays), PuzzleScreenWrappers5.kt and
// LocalPuzzleGenerator.generateImageVortexConfig (game timer). Pure functions, no DOM.
//
// Rules (as on the phone): level 1 shows one picture: tap it. From level 2 on, you study the pictures on screen, then new ones
// appear among them: tap every NEW picture before the answer timer runs out. A wrong tap or running out of time costs a heart
// and the level is played again (more new pictures are added). Clear every level to win. Three hearts; an overall countdown.

/** The phone's six emoji groups, in order, flattened with duplicates removed (the phone lists ⚽ twice). */
export const EMOJI_CATEGORIES = {
  animals: ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵'],
  food: ['🍎', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🍈', '🍑', '🍐', '🥭', '🍍', '🥥', '🥝', '🍅'],
  sports: ['⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏉', '🎱', '🏓', '🏸', '🥅', '🏆', '🥇', '🥈', '🥉'],
  nature: ['🌲', '🌳', '🌴', '🌵', '🌶️', '🌷', '🌸', '🌹', '🌺', '🌻', '🌼', '🌽', '🥦', '🥒', '🍄'],
  transport: ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🚚', '🚛', '🚜', '🏍️', '🚲'],
  objects: ['⚽', '🎈', '🎁', '🎀', '🎊', '🎉', '🎂', '🕯️', '🔔', '🎵', '🎶', '🎸', '🎹', '🎨', '🖼️'],
}
export const EMOJI_POOL = [...new Set(Object.values(EMOJI_CATEGORIES).flat())]

/**
 * The phone's five Image Vortex levels (Beginner, Easy, Medium, Hard, Expert) mapped onto the site's Easy..Master.
 * gameSeconds: the phone's game timer (LocalPuzzleGenerator: easy 180, medium 150, hard 120 seconds).
 * basePoints: the phone's DifficultyLevel.basePoints. visualHints: the phone config's showVisualHints (new pictures drawn a
 * little larger on the two easiest levels).
 */
export const VORTEX_LEVELS = {
  1: { label: 'Easy', phone: 'Beginner', startingImages: 1, imagesAddedPerLevel: 1, responseSeconds: 8, studySeconds: 3, sequenceLength: 8, visualHints: true, basePoints: 10, gameSeconds: 180 },
  2: { label: 'Medium', phone: 'Easy', startingImages: 1, imagesAddedPerLevel: 1, responseSeconds: 6, studySeconds: 2.5, sequenceLength: 10, visualHints: true, basePoints: 15, gameSeconds: 180 },
  3: { label: 'Hard', phone: 'Medium', startingImages: 1, imagesAddedPerLevel: 2, responseSeconds: 5, studySeconds: 2, sequenceLength: 12, visualHints: false, basePoints: 20, gameSeconds: 150 },
  4: { label: 'Expert', phone: 'Hard', startingImages: 1, imagesAddedPerLevel: 2, responseSeconds: 4, studySeconds: 1.5, sequenceLength: 15, visualHints: false, basePoints: 25, gameSeconds: 120 },
  5: { label: 'Master', phone: 'Expert', startingImages: 1, imagesAddedPerLevel: 3, responseSeconds: 3, studySeconds: 1, sequenceLength: 18, visualHints: false, basePoints: 30, gameSeconds: 120 },
}
export const HEARTS = 3
export const ADDING_MS = 800 // phone: new pictures pop in, then the answer timer starts
export const FEEDBACK_MS = 2000 // phone: feedback shows for 2 seconds

export function vortexLevelOf(value) {
  const n = Number(value)
  if (Number.isInteger(n) && n >= 1 && n <= 5) return n
  const s = String(value ?? '').toLowerCase()
  return { easy: 1, medium: 2, hard: 3, expert: 4, master: 5 }[s] || 1
}

const randomFrom = (list, rng) => list[Math.floor(rng() * list.length)]

/** Level 1: `count` pictures, all new. */
export function initialImages(count, rng = Math.random, startId = 1) {
  const images = []
  const used = new Set()
  for (let i = 0; i < count; i++) {
    const free = EMOJI_POOL.filter((e) => !used.has(e))
    const emoji = randomFrom(free.length ? free : EMOJI_POOL, rng)
    used.add(emoji)
    images.push({ id: startId + i, emoji, isNew: true })
  }
  return images
}

/** Marks every picture on screen as old and adds `count` new pictures never used before in this game. */
export function addNewImages(images, count, rng = Math.random) {
  const used = new Set(images.map((i) => i.emoji))
  let nextId = images.reduce((m, i) => Math.max(m, i.id), 0) + 1
  const out = images.map((i) => ({ ...i, isNew: false }))
  for (let k = 0; k < count; k++) {
    const free = EMOJI_POOL.filter((e) => !used.has(e))
    if (!free.length) break
    const emoji = randomFrom(free, rng)
    used.add(emoji)
    out.push({ id: nextId++, emoji, isNew: true })
  }
  return out
}

/** Pictures on screen at the last level when every level is cleared first time (the phone's worst case adds more on retries). */
export const picturesAtEnd = (level) => {
  const c = VORTEX_LEVELS[vortexLevelOf(level)]
  return c.startingImages + c.imagesAddedPerLevel * (c.sequenceLength - 1)
}

/**
 * One tap while answering. Returns { selected, result } where result is null (keep going), 'cleared' (every new picture
 * tapped) or 'wrong' (an old picture). Tapping a picture twice does nothing.
 */
export function tapImage(images, selected, id) {
  const img = images.find((i) => i.id === id)
  if (!img || selected.includes(id)) return { selected, result: null }
  const next = [...selected, id]
  if (!img.isNew) return { selected: next, result: 'wrong' }
  const allFound = images.filter((i) => i.isNew).every((i) => next.includes(i.id))
  return { selected: next, result: allFound ? 'cleared' : null }
}

/** The phone's calculateLevelScore. */
export function levelScore({ reactionMs, responseSeconds, basePoints, imageCount, streak }) {
  const secs = reactionMs / 1000
  const speed = secs <= responseSeconds * 0.3 ? basePoints * 0.5 : secs <= responseSeconds * 0.5 ? basePoints * 0.3 : secs <= responseSeconds * 0.75 ? basePoints * 0.1 : 0
  const complexity = (imageCount - 2) * 5
  const streakBonus = streak >= 5 ? basePoints * 0.3 : streak >= 3 ? basePoints * 0.2 : streak >= 2 ? basePoints * 0.1 : 0
  return basePoints + Math.floor(speed) + complexity + Math.floor(streakBonus)
}

/** 32-bit mixer so each picture keeps the same place for the whole game (the phone seeds Random(id)). */
function seeded(n) {
  let t = (n + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * Scattered positions in percent of the play area (10%..90% like the phone). The phone places each picture at a random spot,
 * so pictures can land on top of each other; here each new picture tries 24 seeded spots and takes the one farthest from the
 * pictures already placed, so every picture stays tappable. Positions only depend on the ids and the game seed, so a picture
 * never moves once placed.
 */
export function layoutPositions(images, seed = 1, aspect = 1) {
  const placed = []
  const out = {}
  for (const img of images) {
    let best = null
    let bestDist = -1
    for (let k = 0; k < 24; k++) {
      const x = 10 + seeded(seed * 7919 + img.id * 131 + k * 2) * 80
      const y = 10 + seeded(seed * 7919 + img.id * 131 + k * 2 + 1) * 80
      const d = placed.length ? Math.min(...placed.map((p) => Math.hypot((p.x - x) * aspect, p.y - y))) : 100
      if (d > bestDist) { bestDist = d; best = { x, y } }
    }
    placed.push(best)
    out[img.id] = best
  }
  return out
}
