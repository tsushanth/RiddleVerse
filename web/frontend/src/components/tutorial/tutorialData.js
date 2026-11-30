// Scripted sample boards for the guided tutorials. See tutorialLogic.js for the format.
const on = { tone: 'on' }
const off = { tone: 'off' }
const given = (v) => ({ v, tone: 'given' })
const fill = (v) => ({ v, tone: 'new' })
const blank = (cage, label) => ({ v: '', tone: '', cage, ...(label ? { label } : {}) })

// ---- Light Flip: 3x3, two taps solve it ----
const lightFlip = {
  slug: 'lightflip',
  title: 'Light Flip',
  board: {
    kind: 'lights', rows: 3, cols: 3,
    //          0   1    2    3   4    5   6    7   8
    cells: [on, on, off, on, off, on, off, on, on].map((c) => ({ ...c })),
  },
  steps: [
    { say: 'Light Flip is a lights-out puzzle. The yellow lights are on. Your goal is to turn every light off.', focus: [0, 1, 3, 5, 7, 8] },
    {
      say: 'Tapping a light flips it and the lights directly above, below, left and right of it. Try the top-left corner.',
      tap: { cell: 0, set: { 0: off, 1: off, 3: off }, ok: 'The corner flipped itself and the two lights next to it. Diagonals never flip.' },
    },
    {
      say: 'Three lights are still on. The bottom-right corner touches two of them. Tap it.',
      tap: { cell: 8, set: { 8: off, 7: off, 5: off }, ok: 'Every light is off after just two taps.' },
    },
    { say: 'That is the whole game: choose taps so every light ends off. Fewer taps score higher, tapping a cell twice cancels out, and Hint shows a good next tap. Now try a real puzzle.' },
  ],
}

// ---- Cage Math: 3x3 sample (real boards are 4x4 and up) ----
// Solution:  1 2 3 / 2 3 1 / 3 1 2.  Cages: 3+ {0,1}, 3 {2}, 1- {3,4}, 2x {5,8}, 3 {6}, 1 {7}
const cageMath = {
  slug: 'cagemath',
  title: 'Cage Math',
  board: {
    kind: 'cages', rows: 3, cols: 3,
    cells: [
      blank('A', '3+'), blank('A'), blank('B', '3'),
      blank('C', '1−'), blank('C'), blank('D', '2×'),
      blank('E', '3'), blank('F', '1'), blank('D'),
    ],
  },
  steps: [
    { say: 'Cage Math mixes a number puzzle with arithmetic. Fill the grid with 1, 2 and 3 so no digit repeats in any row or column. (Real boards are 4×4 and bigger.)' },
    { say: 'The thick outlines are cages. The small label in a cage corner is its target: a number and a sign (+, −, × or ÷).', focus: [0, 3, 5] },
    {
      say: 'A cage with only a number is a single cell, so that number goes straight in. Tap the top-right cell.',
      tap: { cell: 2, set: { 2: fill('3') }, ok: 'Single-cell cages are free digits. Look for them first.' },
    },
    {
      say: 'Two more single cages: the bottom-left says 3 and the bottom-middle says 1. Tap the bottom-left cell and both fill in.',
      tap: { cell: 6, set: { 6: fill('3'), 7: fill('1') } },
    },
    {
      say: 'Now the no-repeat rule. The middle row needs a 3, but the left and right columns already have one, so the centre cell must be 3. Tap it.',
      tap: { cell: 4, set: { 4: fill('3') }, ok: 'No digit repeats in a row or column, so a missing digit can be forced.' },
    },
    {
      say: 'The cage labelled 1− covers the left and centre cells of the middle row. Its digits must differ by 1. The centre is 3, so the left cell is 2. Tap it.',
      tap: { cell: 3, set: { 3: fill('2') } },
    },
    {
      say: 'The top-left cage 3+ needs digits that add up to 3, which can only be 1 and 2. The left column already has a 2, so top-left is 1 and top-middle is 2. Tap top-left.',
      tap: { cell: 0, set: { 0: fill('1'), 1: fill('2') } },
    },
    {
      say: 'Last cage: 2× on the right, in the middle and bottom rows. Digits that multiply to 2 are 1 and 2. The middle row already has 2 and 3, so middle-right is 1 and bottom-right is 2. Tap it.',
      tap: { cell: 5, set: { 5: fill('1'), 8: fill('2') } },
    },
    { say: 'Solved! Every row and column holds 1, 2 and 3 and every cage hits its target. On bigger boards use the same method: start with single cells and with cages that allow very few digit combinations.' },
  ],
}

// ---- Sign Grid: 3x3 sample ----
// Solution: 1 2 3 / 3 1 2 / 2 3 1.  Signs point (narrow end) at the smaller neighbour.
const signGrid = {
  slug: 'signgrid',
  title: 'Sign Grid',
  board: {
    kind: 'signs', rows: 3, cols: 3,
    cells: [blank(), blank(), blank(), blank(), given('1'), blank(), blank(), blank(), blank()].map((c, i) => (i === 4 ? c : { v: '', tone: '' })),
    // between horizontal neighbours: '<' left is smaller, '>' right is smaller
    signsH: [['<', '<'], ['>', '<'], ['<', '>']],
    // between vertical neighbours: '∧' top is smaller, '∨' bottom is smaller
    signsV: [['∧', '∨', '∨'], ['∨', '∧', '∨']],
  },
  steps: [
    { say: 'Sign Grid is a number puzzle with inequality signs. Fill the grid with 1, 2 and 3 so no digit repeats in any row or column. The narrow end of every sign points at the smaller of its two neighbours.' },
    { say: 'Start with what you know. The centre cell is already 1, the smallest digit, so every cell next to it has to be bigger.', focus: [4] },
    {
      say: 'Now the top-right cell. The signs say it is bigger than the cell to its left and bigger than the cell below it. In a 1-2-3 grid a cell that beats both neighbours must be 3. Tap it.',
      tap: { cell: 2, set: { 2: fill('3') }, ok: 'Look for cells that are smaller or bigger than all their neighbours first.' },
    },
    {
      say: 'Down the right column the signs say 3 is bigger than the next cell, which is bigger than the one below. That chain is 3, 2, 1. Tap the middle-right cell.',
      tap: { cell: 5, set: { 5: fill('2'), 8: fill('1') } },
    },
    {
      say: 'The middle row now has 1 and 2, so its left cell must be 3, and the sign beside it agrees: 3 is bigger than 1. Tap it.',
      tap: { cell: 3, set: { 3: fill('3') } },
    },
    {
      say: 'Top row: it already has a 3, so the other two cells are 1 and 2. The sign under the top-middle cell says it is bigger than the 1 below, so top-middle is 2 and top-left is 1. Tap top-left.',
      tap: { cell: 0, set: { 0: fill('1'), 1: fill('2') } },
    },
    {
      say: 'Bottom row: the left column already has 1 and 3, so bottom-left is 2, and the last cell is 3. Tap bottom-left.',
      tap: { cell: 6, set: { 6: fill('2'), 7: fill('3') } },
    },
    { say: 'Solved! Every sign is true and no digit repeats. On a real board, combine the signs with the no-repeat rule to narrow down each cell.' },
  ],
}

export const TUTORIALS = { lightflip: lightFlip, cagemath: cageMath, signgrid: signGrid }

export function getTutorial(slug) {
  return TUTORIALS[String(slug || '').toLowerCase()] || null
}
