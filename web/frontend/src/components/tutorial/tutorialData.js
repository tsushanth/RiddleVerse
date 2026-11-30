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


// ---- Word Hive: seven letters, centre letter required (cells: 0 1 / 2 3 4 / 5 6, centre is 3) ----
const hv = (v, tone = '') => ({ v, tone })
const hiveBase = [hv('R'), hv('E'), hv('T'), hv('A', 'center'), hv('I'), hv('N'), hv('S')]
const spell = (cells) => cells.map((cell, k) => {
  const last = k === cells.length - 1
  const set = { [cell]: { tone: cell === 3 ? 'selc' : 'sel' } }
  if (last) for (const c of cells) set[c] = { tone: c === 3 ? 'center' : '' } // done: back to normal
  return { cell, set }
})
const wordHive = {
  slug: 'wordhive',
  title: 'Word Hive',
  board: { kind: 'hive', rows: 1, cols: 7, cells: hiveBase },
  steps: [
    { say: 'Word Hive gives you seven letters around a hive. Build as many words as you can from them.', focus: [0, 1, 2, 3, 4, 5, 6] },
    { say: 'Every word must include the centre letter, the gold one, and be at least four letters long.', focus: [3] },
    {
      say: 'Spell RAIN: tap R, A, I, N in that order.',
      taps: { list: spell([0, 3, 4, 5]), word: true, ok: 'RAIN works: four letters, and it uses the centre A.' },
    },
    { say: 'A word without the centre letter does not count. TINS is built from hive letters, but it has no A.', focus: [3] },
    {
      say: 'Now the big one. Spell RETAINS: R, E, T, A, I, N, S.',
      taps: { list: spell([0, 1, 2, 3, 4, 5, 6]), word: true, ok: 'That is a pangram: it uses all seven letters, and earns a bonus.' },
    },
    { say: 'Longer words score more. Look for common endings such as -ING, -ED and -ER to build longer words quickly. Now find your own words.' },
  ],
}

// ---- Linkup: 16 words, four hidden groups of four (cells 0..15 are words, 16 is Submit) ----
const wd = (v) => ({ v, tone: '' })
const LINKUP_WORDS = ['RED', 'CAT', 'SQUARE', 'PEAR', 'BLUE', 'STAR', 'LIME', 'DOG', 'PLUM', 'GREEN', 'FISH', 'CIRCLE', 'HEART', 'PINK', 'BIRD', 'APPLE']
const LINKUP_GROUPS = { g1: [0, 4, 9, 13], g2: [3, 6, 8, 15], g3: [1, 7, 10, 14], g4: [2, 5, 11, 12] }
const pickGroup = (cells, tone) => [
  ...cells.map((cell) => ({ cell, set: { [cell]: { tone: 'sel' } } })),
  { cell: 16, set: Object.fromEntries(cells.map((c) => [c, { tone }])) },
]
const linkup = {
  slug: 'linkup',
  title: 'Linkup',
  board: { kind: 'words', rows: 4, cols: 4, extra: 1, cells: [...LINKUP_WORDS.map(wd), { v: 'Submit', tone: 'action' }] },
  steps: [
    { say: 'Linkup hides four groups of four among 16 words. Each group shares a link, such as a category or a bit of wordplay.' },
    {
      say: 'Start with the group you are surest of. RED, BLUE, GREEN and PINK are all colours: tap them, then press Submit.',
      taps: { list: pickGroup(LINKUP_GROUPS.g1, 'g1'), ok: 'Correct! The group is revealed with its name and a colour for its difficulty.' },
    },
    { say: 'Watch for overlaps. LIME is a colour too, but the colours group already has its four, so LIME belongs somewhere else.', focus: [6] },
    {
      say: 'Fruits: PEAR, LIME, PLUM and APPLE. Tap them, then Submit.',
      taps: { list: pickGroup(LINKUP_GROUPS.g2, 'g2'), ok: 'Correct! Solved groups come out of play and make the rest easier.' },
    },
    { say: 'A wrong set costs one of your four mistakes; on Easy and Medium you are told when you are one word away. Shuffle reorders the words left, and Hint marks a word from the easiest group still hidden.' },
    {
      say: 'Pets: CAT, DOG, FISH and BIRD. Tap them, then Submit.',
      taps: { list: pickGroup(LINKUP_GROUPS.g3, 'g3'), ok: 'Correct! Only four words are left.' },
    },
    {
      say: 'The last four words can only be one group: shapes. Find all four groups before you run out of mistakes and you win.',
      apply: Object.fromEntries(LINKUP_GROUPS.g4.map((c) => [c, { tone: 'g4' }])),
    },
  ],
}

// ---- Trail: 3x3 sample, dots 1-2-3, one wall; the line covers every square ----
// Path (square numbers, row by row): 0,1,2 then 5,4 then 3,6,7,8. It never uses the wall between squares 1 and 4.
const tv = (v) => ({ v: v || '', tone: '' })
const TRAIL_PATH = [0, 1, 2, 5, 4, 3, 6, 7, 8]
const walk = (cells, prev) => cells.map((cell, k) => {
  const before = k === 0 ? prev : cells[k - 1]
  const set = { [cell]: { tone: 'head' } }
  if (before !== undefined) set[before] = { tone: 'path' }
  return { cell, set }
})
const trail = {
  slug: 'trail',
  title: 'Trail',
  board: {
    kind: 'trail', rows: 3, cols: 3,
    cells: [tv('1'), tv(), tv(), tv(), tv('2'), tv(), tv(), tv(), tv('3')],
    walls: [[1, 4]],
  },
  steps: [
    { say: 'Trail is a path-drawing puzzle. Draw one continuous line that starts at dot 1, passes the numbered dots in order and covers every square exactly once.', focus: [0, 4, 8] },
    { say: 'The thick bar between two squares is a wall. The line can never cross a wall.', focus: [1, 4] },
    {
      say: 'Start on dot 1, then extend the line one square at a time: tap the square next to the end of the line.',
      taps: { list: walk([0, 1, 2]), ok: 'Prefer to drag? Drag from the end of the line instead of tapping.' },
    },
    {
      say: 'Keep going: down, then left onto dot 2. The line has to reach the dots in order.',
      taps: { list: walk([5, 4], 2) },
    },
    {
      say: 'Cover the rest: left, down, then right along the bottom to dot 3.',
      taps: { list: walk([3, 6, 7, 8], 4), ok: 'Every square is covered and the dots were reached in order: solved.' },
    },
    { say: 'Stuck? Hint marks the next squares of the solution. Corners and squares beside walls have only one or two ways through, so start your reasoning there. Undo, or drag back along the line, to fix a mistake.' },
  ],
}

export const TUTORIALS = { lightflip: lightFlip, cagemath: cageMath, signgrid: signGrid, wordhive: wordHive, linkup, trail }

export { LINKUP_GROUPS, TRAIL_PATH }

export function getTutorial(slug) {
  return TUTORIALS[String(slug || '').toLowerCase()] || null
}
