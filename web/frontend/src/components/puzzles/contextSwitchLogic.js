// Pure parts of the Context Switch game (no React), shared by the game and by its tutorial's practice board.

import { levelIndex } from '../../utils/puzzleLevel.js'

export const wordBank = [
  { word: 'bank', contexts: [{ meaning: 'Financial institution', sentence: 'I need to go to the ___ to deposit a check.' }, { meaning: 'River edge', sentence: 'We sat on the ___ of the river.' }] },
  { word: 'bat', contexts: [{ meaning: 'Flying mammal', sentence: 'A ___ flew out of the cave at dusk.' }, { meaning: 'Sports equipment', sentence: 'She swung the baseball ___ with precision.' }] },
  { word: 'bark', contexts: [{ meaning: 'Dog sound', sentence: 'The dog\'s ___ woke up the neighbors.' }, { meaning: 'Tree covering', sentence: 'The ___ of the oak tree was rough and textured.' }] },
  { word: 'spring', contexts: [{ meaning: 'Season', sentence: 'Flowers bloom in ___.' }, { meaning: 'Water source', sentence: 'We found a natural ___ in the mountains.' }, { meaning: 'Coiled metal', sentence: 'The ___ in the mattress was broken.' }] },
  { word: 'light', contexts: [{ meaning: 'Not heavy', sentence: 'The bag was surprisingly ___.' }, { meaning: 'Illumination', sentence: 'Turn on the ___ so I can see.' }] },
  { word: 'rock', contexts: [{ meaning: 'Stone', sentence: 'She threw a ___ into the lake.' }, { meaning: 'Music genre', sentence: 'They played ___ music at the concert.' }, { meaning: 'To sway', sentence: 'The boat began to ___ in the waves.' }] },
  { word: 'match', contexts: [{ meaning: 'Fire starter', sentence: 'He lit the candle with a ___.' }, { meaning: 'Competition', sentence: 'The tennis ___ lasted three hours.' }, { meaning: 'To correspond', sentence: 'These socks don\'t ___ each other.' }] },
  { word: 'fly', contexts: [{ meaning: 'Insect', sentence: 'A ___ was buzzing around the kitchen.' }, { meaning: 'To travel by air', sentence: 'We will ___ to Paris tomorrow.' }] },
  { word: 'nail', contexts: [{ meaning: 'Metal fastener', sentence: 'He hammered the ___ into the wall.' }, { meaning: 'Fingertip covering', sentence: 'She painted her ___ a bright red.' }] },
  { word: 'date', contexts: [{ meaning: 'Calendar day', sentence: 'What is today\'s ___?' }, { meaning: 'Fruit', sentence: 'The ___ palm grows in desert climates.' }, { meaning: 'Romantic outing', sentence: 'They went on a ___ to the movies.' }] },
  { word: 'bolt', contexts: [{ meaning: 'Metal fastener', sentence: 'Tighten the ___ with a wrench.' }, { meaning: 'Lightning', sentence: 'A ___ of lightning struck the tree.' }, { meaning: 'To run', sentence: 'The horse began to ___ across the field.' }] },
  { word: 'ring', contexts: [{ meaning: 'Jewelry', sentence: 'He gave her a diamond ___.' }, { meaning: 'Sound', sentence: 'I heard the phone ___.' }, { meaning: 'Boxing area', sentence: 'The fighters entered the ___.' }] },
  { word: 'crane', contexts: [{ meaning: 'Bird', sentence: 'A ___ stood gracefully in the marsh.' }, { meaning: 'Machine', sentence: 'The construction ___ lifted the steel beam.' }] },
  { word: 'seal', contexts: [{ meaning: 'Marine animal', sentence: 'We saw a ___ sunbathing on the rocks.' }, { meaning: 'To close', sentence: '___ the envelope before mailing it.' }] },
  { word: 'cast', contexts: [{ meaning: 'Actors', sentence: 'The ___ of the play took a bow.' }, { meaning: 'To throw', sentence: 'He ___ his fishing line into the water.' }, { meaning: 'Medical wrap', sentence: 'Her broken arm was in a ___.' }] },
]

/** The game's own answer check (case and spacing do not matter). */
export const isCorrectOption = (opt, correctAnswer) => String(opt).toLowerCase().trim() === String(correctAnswer).toLowerCase()

// What each level (Easy..Master) plays. The server has no rows for this game, so every round is generated in the browser
// from the level the page puts on the puzzle (a number 1..5). The old generator only knew 'easy' / 'hard' strings, so
// every level played the same 4 answers in 0:20. options: answers to choose from (one right); timer: time to answer.
export const CONTEXT_SWITCH_LEVELS = [
  { name: 'Easy', options: 3, timer: '0:30' },
  { name: 'Medium', options: 4, timer: '0:20' },
  { name: 'Hard', options: 4, timer: '0:15' },
  { name: 'Expert', options: 5, timer: '0:15' },
  { name: 'Master', options: 6, timer: '0:15' },
]

export const contextSwitchLevel = (difficulty) => CONTEXT_SWITCH_LEVELS[levelIndex(difficulty)]

function shuffled(list, random) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** A fresh round for the level: a word in one of its contexts, the right meaning and wrong meanings of other words. */
export function generateContextSwitch(difficulty, random = Math.random) {
  const cfg = contextSwitchLevel(difficulty)
  const entry = wordBank[Math.floor(random() * wordBank.length)]
  const correct = entry.contexts[Math.floor(random() * entry.contexts.length)]
  const own = new Set(entry.contexts.map((c) => c.meaning))
  const pool = [...new Set(wordBank.filter((w) => w.word !== entry.word).flatMap((w) => w.contexts.map((c) => c.meaning)))]
    .filter((m) => !own.has(m))
  const wrong = shuffled(pool, random).slice(0, cfg.options - 1)
  return {
    puzzleId: `local-ctx-${Date.now()}`,
    puzzleType: 'contextswitch',
    question: JSON.stringify({ word: entry.word, sentence: correct.sentence, allContexts: entry.contexts.map((c) => c.meaning) }),
    answer: correct.meaning,
    options: shuffled([correct.meaning, ...wrong], random),
    hint: `The word "${entry.word}" has ${entry.contexts.length} different meanings`,
    timer: cfg.timer,
    difficulty,
  }
}
