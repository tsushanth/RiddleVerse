// Pure parts of the Context Switch game (no React), shared by the game and by its tutorial's practice board.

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
