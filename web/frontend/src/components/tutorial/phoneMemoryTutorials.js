// How-to-play tutorials for the phone memory games ported to the web: Memory Pairs and Image Vortex.
// Same classic board format as tutorialData.js (see README.md): one lit control per step, text that only explains.

const cell = (v, tone = '') => ({ v, tone })
const blank = cell('')

const memoryPairs = {
  slug: 'memorypreviouspair',
  title: 'Memory Pairs',
  board: { kind: 'plain', rows: 1, cols: 2, cells: [cell('🦁'), cell('🐘')] },
  steps: [
    { say: 'Screen 1 shows animals to remember: here the Lion and the Elephant. It stays for three seconds, then the next screen appears by itself.', focus: [0, 1] },
    {
      say: 'Screen 2 shows the Elephant and the Giraffe. Only one of them was on the screen before: the Elephant. Tap it.',
      apply: { 0: cell('🐘'), 1: cell('🦒') },
      tap: { cell: 0, set: { 0: cell('🐘 ✓', 'right') }, ok: 'Right answers get a tick, wrong ones a cross. Either way the next screen comes after a moment.' },
      pointer: 'Tap the Elephant',
    },
    {
      say: 'Screen 3 shows the Giraffe and the Monkey. Compare with screen 2 only (Elephant and Giraffe): the Giraffe was there. Tap it.',
      apply: { 0: cell('🦒'), 1: cell('🐵') },
      tap: { cell: 0, set: { 0: cell('🦒 ✓', 'right') } },
      pointer: 'Tap the Giraffe',
    },
    { say: 'Always compare with the screen just before, never with older ones. Harder levels show more animals on each screen, more screens and less time. Get at least 60 percent right before the countdown ends to pass.' },
  ],
}

const imageVortex = {
  slug: 'imagevortex',
  title: 'Image Vortex',
  board: { kind: 'plain', rows: 2, cols: 3, cells: [blank, cell('🐶'), blank, blank, blank, blank] },
  steps: [
    {
      say: 'Level 1 shows a single picture, the dog. Tap it to start.',
      tap: { cell: 1, set: { 1: cell('🐶 ✓', 'right') }, ok: 'Every level you clear adds to your score.' },
      pointer: 'Tap the dog',
    },
    { say: 'Each new level starts with a short study phase: remember every picture on the board. Here there is only the dog.', apply: { 1: cell('🐶') }, focus: [1] },
    {
      say: 'Now a new picture appears among the old ones: the apple. Tap every NEW picture before the answer timer runs out.',
      apply: { 3: cell('🍎') },
      tap: { cell: 3, set: { 3: cell('🍎 ✓', 'right') } },
      pointer: 'Tap the apple, the new picture',
    },
    { say: 'Tapping a picture that was already there, or running out of time, costs one of your three hearts and the level is played again. Clear every level before the overall countdown ends to win. Harder levels add more new pictures at once and give less time to study and answer.' },
  ],
}

export const PHONE_MEMORY_TUTORIALS = { memorypreviouspair: memoryPairs, imagevortex: imageVortex }
