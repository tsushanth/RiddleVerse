// Memory Pairs (type key `memorypreviouspair`), ported from the Android app.
// Source of truth: android/.../MemoryPreviousPairGenerator.kt (generator), MemoryPreviousPairScreen.kt (rules, animals, score)
// and PuzzleScreenWrappers3.kt (timer). Pure functions, no DOM: imported by the game and by the Node tests.
//
// Rules (as on the phone): the first screen shows animals to remember for 3 seconds. Every next screen shows a new set; exactly
// one of its animals was on the screen just before. Tap it. Feedback shows for 1.5 seconds and the game moves on whether the tap
// was right or wrong. You pass with at least 60% right (rounded down, like the phone). The countdown ends the game as a loss.

/**
 * The phone's animals, by number. 1-6 are the set the live Android screen draws; 7-12 are the extra animals of the phone's
 * adaptive Memory Pairs screen (AdaptivePreviousPairPuzzleScreen.kt, default set), needed because the phone's Medium and Hard
 * generator uses numbers up to 8 and 10 (the live screen only has 6, so it drops those animals: a phone bug not copied here).
 */
export const ANIMALS = {
  1: { name: 'Lion', emoji: '🦁', color: '#D4A574' },
  2: { name: 'Hippo', emoji: '🦛', color: '#8B7D6B' },
  3: { name: 'Elephant', emoji: '🐘', color: '#A8A8A8' },
  4: { name: 'Tiger', emoji: '🐅', color: '#FF8C00' },
  5: { name: 'Giraffe', emoji: '🦒', color: '#DAA520' },
  6: { name: 'Monkey', emoji: '🐵', color: '#CD853F' },
  7: { name: 'Bear', emoji: '🐻', color: '#8B4513' },
  8: { name: 'Wolf', emoji: '🐺', color: '#696969' },
  9: { name: 'Fox', emoji: '🦊', color: '#D2691E' },
  10: { name: 'Panda', emoji: '🐼', color: '#4B5563' },
  11: { name: 'Zebra', emoji: '🦓', color: '#4B5563' },
  12: { name: 'Rhino', emoji: '🦏', color: '#6B7280' },
}

/**
 * The site's 5 levels. Easy, Medium and Hard are the phone generator's easy/medium/hard exactly. Expert is the phone's adaptive
 * Expert (20 screens, 5 animals, pool of 12). Master continues the same steps (the phone has no fifth level).
 * secondsPerScreen is the phone wrapper's timer (easy x8, medium x6, hard x4 seconds per screen).
 */
export const PAIR_LEVELS = {
  1: { label: 'Easy', sequenceLength: 10, objectsPerScreen: 2, maxObjectPool: 6, secondsPerScreen: 8, phone: 'easy' },
  2: { label: 'Medium', sequenceLength: 16, objectsPerScreen: 3, maxObjectPool: 8, secondsPerScreen: 6, phone: 'medium' },
  3: { label: 'Hard', sequenceLength: 20, objectsPerScreen: 4, maxObjectPool: 10, secondsPerScreen: 4, phone: 'hard' },
  4: { label: 'Expert', sequenceLength: 20, objectsPerScreen: 5, maxObjectPool: 12, secondsPerScreen: 4, phone: 'expert' },
  5: { label: 'Master', sequenceLength: 24, objectsPerScreen: 6, maxObjectPool: 12, secondsPerScreen: 3, phone: 'expert' },
}

export const FIRST_SCREEN_MS = 3000 // phone: first screen shown for 3 seconds
export const FEEDBACK_MS = 1500 // phone: feedback for 1.5 seconds, then the next screen
export const PASS_RATIO = 0.6

/** 1..5 from the page's level number, or the stored rows' 'easy'/'medium'/'hard'. */
export function levelOf(value) {
  const n = Number(value)
  if (Number.isInteger(n) && n >= 1 && n <= 5) return n
  const s = String(value ?? '').toLowerCase()
  return { easy: 1, medium: 2, hard: 3, expert: 4, master: 5 }[s] || 1
}

const shuffle = (list, rng) => {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const pick = (list, count, rng) => {
  if (list.length < count) throw new Error(`Not enough numbers available. Need ${count}, have ${list.length}`)
  return shuffle(list, rng).slice(0, count)
}

/**
 * The phone generator: screen 1 is random; each next screen keeps one random number from the screen before (the linking
 * number) and fills the rest with numbers that were NOT on the screen before. Numbers are sorted, as on the phone.
 * Returns screens as lists of numbers plus the linking number of each screen after the first.
 */
export function generateSequence(level, rng = Math.random) {
  const cfg = PAIR_LEVELS[levelOf(level)]
  const pool = Array.from({ length: cfg.maxObjectPool }, (_, i) => i + 1)
  const screens = []
  const links = []
  for (let i = 0; i < cfg.sequenceLength; i++) {
    if (i === 0) {
      screens.push(pick(pool, cfg.objectsPerScreen, rng).sort((a, b) => a - b))
      continue
    }
    const prev = screens[i - 1]
    const link = prev[Math.floor(rng() * prev.length)]
    const fresh = pick(pool.filter((n) => !prev.includes(n)), cfg.objectsPerScreen - 1, rng)
    screens.push([link, ...fresh].sort((a, b) => a - b))
    links.push(link)
  }
  return { screens, links }
}

/** A puzzle in the phone's stored shape (question.sequence + answer.linkingNumbers), so the page's stored-shape reader takes it. */
export function generatePairPuzzle(level, rng = Math.random) {
  const lv = levelOf(level)
  const cfg = PAIR_LEVELS[lv]
  const { screens, links } = generateSequence(lv, rng)
  const sequence = screens.map((numbers, i) => ({ screenNumber: i + 1, numbers, linkingNumber: i === 0 ? null : links[i - 1], isFirstScreen: i === 0 }))
  return {
    question: JSON.stringify({ sequence, totalScreens: screens.length, objectsPerScreen: cfg.objectsPerScreen, maxObjectPool: cfg.maxObjectPool, difficulty: cfg.phone }),
    answer: JSON.stringify({ linkingNumbers: sequence.slice(1).map((s) => ({ screenNumber: s.screenNumber, linkingNumber: s.linkingNumber })), totalCorrectAnswers: links.length, maxScore: links.length * 10 }),
  }
}

/** Every screen after the first shares exactly one number with the screen before, and it is the linking number. */
export function isValidSequence(screens, links) {
  if (!Array.isArray(screens) || screens.length < 2 || links.length !== screens.length - 1) return false
  for (let i = 1; i < screens.length; i++) {
    const shared = screens[i].filter((n) => screens[i - 1].includes(n))
    if (shared.length !== 1 || shared[0] !== links[i - 1]) return false
    if (new Set(screens[i]).size !== screens[i].length) return false
  }
  return true
}

/** Seconds for the whole game: the phone gives secondsPerScreen for each screen. */
export const timeLimitSeconds = (level, screenCount) => Math.max(30, screenCount * PAIR_LEVELS[levelOf(level)].secondsPerScreen)

/** Phone: success = correct >= (total * 0.6).toInt(). */
export const passed = (correct, total) => total > 0 && correct >= Math.floor(total * PASS_RATIO)

/** The phone's calculatePairMemoryScore, unchanged (difficulty points 25/35/45/55, Master 65). */
export function pairMemoryScore({ correct, total, avgReactionMs, level, bestStreak, memoryLoads, screenCount }) {
  if (correct === 0) return 0
  const base = [0, 25, 35, 45, 55, 65][levelOf(level)] * correct
  const complexity = screenCount <= 3 ? 1.0 : screenCount <= 6 ? 1.3 : screenCount <= 10 ? 1.6 : 2.0
  const accuracy = total > 0 ? correct / total : 0
  const recall = accuracy >= 0.95 ? base * 0.4 : accuracy >= 0.85 ? base * 0.25 : accuracy >= 0.75 ? base * 0.1 : 0
  const secs = avgReactionMs / 1000
  const speed = secs <= 2 ? base * 0.25 : secs <= 3 ? base * 0.15 : secs <= 4 ? base * 0.05 : 0
  const avgLoad = memoryLoads.length ? memoryLoads.reduce((a, b) => a + b, 0) / memoryLoads.length : 0
  const load = avgLoad >= 4 ? base * 0.2 : avgLoad >= 3 ? base * 0.1 : 0
  const streak = bestStreak >= total ? base * 0.3 : bestStreak >= total * 0.7 ? base * 0.15 : bestStreak >= total * 0.5 ? base * 0.05 : 0
  const final = Math.floor(base * complexity) + Math.floor(recall) + Math.floor(speed) + Math.floor(load) + Math.floor(streak) + Math.floor(base * 0.15) + Math.floor(base * 0.1)
  return Math.max(final, Math.floor(base / 4))
}
