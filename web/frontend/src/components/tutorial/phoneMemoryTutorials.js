// How-to-play tutorials for the phone games ported to the web: Memory Pairs, Image Vortex, Symbol Swipe, Pinball Physics
// Color Shape Match and Music Match; also the web's own Pair Match (colorshapematching).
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

const symbolSwipe = {
  slug: 'symbolswipe',
  title: 'Symbol Swipe',
  board: { kind: 'plain', rows: 1, cols: 3, cells: [cell('⬅ ★'), cell('★'), cell('■ ➡')] },
  steps: [
    { say: 'Each game picks two symbols: one belongs on the left side, the other on the right side. Here the star goes left and the square goes right.', focus: [0, 2] },
    {
      say: 'The card in the middle shows a star. Swipe it to the left, press the left arrow key, or tap the left button.',
      tap: { cell: 0, set: { 1: cell('✓') }, ok: 'Right swipes add points, and a streak of right swipes multiplies them.' },
      pointer: 'Tap the left side for the star',
    },
    {
      say: 'The next card shows a square, so it goes to the right side.',
      apply: { 1: cell('■') },
      tap: { cell: 2, set: { 1: cell('✓') } },
      pointer: 'Tap the right side for the square',
    },
    { say: 'A swipe to the wrong side costs a life. Sort every card before the countdown ends to win. Harder levels show more cards and give less time and fewer lives.' },
  ],
}

const pinball = {
  slug: 'pinballdeflector',
  title: 'Pinball Physics',
  board: { kind: 'plain', rows: 3, cols: 3, cells: [blank, cell('⬇'), blank, cell('○'), cell('/'), cell('○'), blank, cell('○'), blank] },
  steps: [
    { say: 'The board shows deflectors for a few seconds: here one slanted wall in the middle. On Easy they stay on the board. From Medium up they show for a few seconds with a countdown and then hide, so remember where each one is and which way it leans.', focus: [4] },
    {
      say: 'The arrow at the top marks where the ball comes in, moving down. A wall leaning like / turns a falling ball to the left, so it leaves at the left side. Tap that exit.',
      apply: { 4: blank },
      tap: { cell: 3, set: { 3: cell('● ✓', 'right'), 4: cell('/') }, ok: 'The deflectors come back and the ball shows its path.' },
      pointer: 'Tap the left exit',
    },
    { say: 'Each deflector turns the ball a quarter turn; a wall leaning like \\ turns it the other way. Harder levels use bigger boards, more deflectors and less time to memorize.' },
  ],
}

const colorMatching = {
  slug: 'colormatching',
  title: 'Color Shape Match',
  board: { kind: 'plain', rows: 1, cols: 3, cells: [cell('🔴 RED'), cell('NO'), cell('YES')] },
  steps: [
    {
      say: 'The card shows a shape and a colour word. Here the circle is red and the word says RED, so the word names the colour of the shape. Tap YES.',
      tap: { cell: 2, set: { 2: cell('YES ✓', 'right') }, ok: 'Right answers score points; faster answers and streaks score more.' },
      pointer: 'Tap YES',
    },
    {
      say: 'Now the square is green but the word says BLUE. The word does not name the colour of the shape, so tap NO.',
      apply: { 0: cell('🟩 BLUE'), 2: cell('YES') },
      tap: { cell: 1, set: { 1: cell('NO ✓', 'right') } },
      pointer: 'Tap NO',
    },
    { say: 'On harder levels the word itself is printed in another ink to trick you: judge only by the shape. A wrong answer costs a life. The arrow keys and the Y and N keys work too.' },
  ],
}

// Pair Match (type colorshapematching, ColorShapeMatchingPuzzle.jsx): flip two cards; the same symbol in the same colour
// stays face up, anything else turns back over. Not the phone's Color Shape Match above (colormatching).
const pairMatch = {
  slug: 'colorshapematching',
  title: 'Pair Match',
  board: { kind: 'plain', rows: 2, cols: 2, cells: [cell('?'), cell('?'), cell('?'), cell('?')] },
  steps: [
    {
      say: 'The cards lie face down. Every card has a twin: the same symbol in the same colour. Turn over the top-left card.',
      tap: { cell: 0, set: { 0: cell('🔴') }, ok: 'It is a red circle.' },
      pointer: 'Tap the top-left card',
    },
    {
      say: 'Now turn over a second card, the bottom-left one.',
      tap: { cell: 2, set: { 2: cell('🟦') }, ok: 'A blue square is not a red circle, so both cards turn back over.' },
      pointer: 'Tap the bottom-left card',
    },
    {
      say: 'Remember where each card was. The red circle is top left: turn it over again.',
      apply: { 0: cell('?'), 2: cell('?') },
      tap: { cell: 0, set: { 0: cell('🔴') } },
      pointer: 'Tap the top-left card',
    },
    {
      say: 'Its twin is under the bottom-right card. Turn it over.',
      tap: { cell: 3, set: { 0: cell('🔴 ✓', 'right'), 3: cell('🔴 ✓', 'right') }, ok: 'A pair stays face up.' },
      pointer: 'Tap the bottom-right card',
    },
    { say: 'Find every pair before the timer runs out. Harder levels have more cards. The theme menu above the board swaps the shapes for animals, food and more.' },
  ],
}

const musicMatch = {
  slug: 'musicidentification',
  title: 'Music Match',
  board: { kind: 'plain', rows: 2, cols: 2, cells: [cell('▶ Song #1'), cell('Yellow - Coldplay'), cell('▶ Song #2'), cell('Hello - Adele')] },
  steps: [
    { say: 'The left column holds song samples, the right column their titles in a different order. Each sample is a 30-second preview.', focus: [0, 2] },
    {
      say: 'Tap the play button on Song #1 to hear it. Tap the sample itself to select it.',
      tap: { cell: 0, set: { 0: cell('■ Song #1', 'right') }, ok: 'The sample is selected. Tap it again to unselect it.' },
      pointer: 'Tap Song #1',
    },
    {
      say: 'It was Hello by Adele. Tap that title, then press Match.',
      tap: { cell: 3, set: { 0: blank, 3: cell('Hello - Adele ✓', 'right') }, ok: 'A right match removes the sample and its title. A wrong one costs points, and you try again.' },
      pointer: 'Tap Hello - Adele',
    },
    { say: 'Match every sample before the countdown ends to win; time left adds points. Previews come from Deezer or Apple Music. A preview that will not play is left out together with its title.' },
  ],
}

export const PHONE_MEMORY_TUTORIALS = {
  memorypreviouspair: memoryPairs, imagevortex: imageVortex,
  symbolswipe: symbolSwipe, pinballdeflector: pinball, colormatching: colorMatching, musicidentification: musicMatch,
  colorshapematching: pairMatch,
}
