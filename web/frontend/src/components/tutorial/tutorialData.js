import { PHONE_MEMORY_TUTORIALS } from './phoneMemoryTutorials.js'
import { COLOR_NAMES, COLOR_SYMBOLS } from '../puzzles/word/lib/codeCrackerLogic.js'
import { PRACTICE, init as ccInit, reduce as ccReduce } from './crackerModel.js'
import { contextSwitch } from './contextTutorial.js'
import { PRACTICE_PUZZLE, init as luInit, reduce as luReduce } from './linkupModel.js'
import { MATHGEO_TUTORIALS } from '../puzzles/mathgeo/tutorials.js' // phone ports (mathgeo)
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
    { say: 'Light Flip is a lights-out puzzle. The lights that are on show a filled dot (\u25CF, yellow); the ones that are off show an empty ring (\u25CB). Your goal is to turn every light off.', focus: [0, 1, 3, 5, 7, 8] },
    {
      say: 'Tapping a light flips it and the lights directly above, below, left and right of it. Try the top-left corner light.',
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
    { say: 'Every word must include the centre letter (the one in the middle of the hive, drawn in gold) and be at least four letters long.', focus: [3] },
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

// ---- Linkup: a guided practice game (see guidedLogic.js), drawn with the game's own tiles, banners and buttons ----
// Four groups of four; every press is the game's real rule (linkupModel.js). One lit control per step: Next, a tile, or Submit.
const LU_GROUPS = PRACTICE_PUZZLE.groups
const luPresses = (g) => [...LU_GROUPS[g].words.map((w) => ({ id: `tile:${w}`, label: `Tap the ${w} tile` })), { id: 'submit', label: 'Now press Submit' }]
const linkup = {
  slug: 'linkup',
  title: 'Linkup',
  guided: true,
  stage: 'linkup',
  model: { init: luInit, reduce: luReduce },
  steps: [
    {
      say: 'Goal: find the four hidden groups of four tiles. The tiles in a group share a link, for example "all are colours". Pick four tiles, then press Submit. You can make 4 mistakes: the dots after "Mistakes left" show how many you have.',
      look: ['tiles', 'mistakes'],
    },
    {
      say: 'RED, BLUE, GREEN and PINK are all colours, so they are one group. Select those four tiles one at a time. Submit stays off until four tiles are selected.',
      do: luPresses(0),
      ok: 'Found it: Colours. A solved group moves to the top with its name and its difficulty (\u25CF Easy).',
    },
    {
      say: 'Watch for overlaps. LIME is a colour too, but the colours group already has its four, so LIME must belong somewhere else. A wrong set costs one of your 4 mistakes; on Easy and Medium the game tells you when you are one tile away.',
      look: ['tile:LIME', 'mistakes'],
    },
    {
      say: 'PEAR, LIME, PLUM and APPLE are all fruit. Select them, then Submit.',
      do: luPresses(1),
      ok: 'Found it: Fruit. Solved groups leave the board, so there are fewer tiles to choose from.',
    },
    {
      say: 'Eight tiles are left. CAT, DOG, FISH and BIRD are all pets. Select them, then Submit.',
      do: luPresses(2),
      ok: 'Found it: Pets. Only four tiles are left.',
    },
    {
      say: 'The last four tiles, SQUARE, STAR, CIRCLE and HEART, can only be one group: shapes. Find all four groups before you run out of mistakes and you win. If you get stuck: Shuffle reorders the tiles, Clear unselects them, and Hint marks one tile of the easiest group still hidden (a few per puzzle). Press Play now to start.',
      look: ['tiles', 'mistakes', 'tools'],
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


// ---- Flow Puzzle: 3x3, two colours; the solution fills every square ----
// A (red) links 0 and 4 by 0-1-2-5-4; B (blue) links 3 and 8 by 3-6-7-8.
const fd = (v, tone) => ({ v, tone })
const flowPuzzle = {
  slug: 'flowpuzzle',
  title: 'Flow Puzzle',
  board: {
    kind: 'flow', rows: 3, cols: 3,
    cells: [fd('A', 'c0'), fd('', ''), fd('', ''), fd('B', 'c1'), fd('A', 'c0'), fd('', ''), fd('', ''), fd('', ''), fd('B', 'c1')],
  },
  steps: [
    { say: 'Flow Puzzle has pairs of coloured dots. Link each pair with a line of its own colour. Lines cannot cross, and cannot pass through another colour\u2019s dot.', focus: [0, 4, 3, 8] },
    {
      say: 'Drag from a dot, or tap the dot and then tap one square at a time next to the end of the line. Draw the red line from dot A in the top-left corner: right along the top row, then down; the line reaches the other A dot in the centre.',
      taps: { list: [{ cell: 1, set: { 1: fd('', 'c0') } }, { cell: 2, set: { 2: fd('', 'c0') } }, { cell: 5, set: { 5: fd('', 'c0') } }], ok: 'The red A line is linked: going around the long way leaves the bottom row free for the blue B line.' },
    },
    {
      say: 'Now the blue line from dot B on the left: go down, then right along the bottom row to the other B dot.',
      taps: { list: [{ cell: 6, set: { 6: fd('', 'c1') } }, { cell: 7, set: { 7: fd('', 'c1') } }], ok: 'Every pair of dots is linked and every square is filled: solved.' },
    },
    { say: 'Every board has a solution that fills every square, so edges and corners are good places to start. Link all colours before the timer runs out; finishing faster scores more. Clear all starts over, and Give up shows a solution.' },
  ],
}

// ---- Sudoku: 4x4 with 2x2 boxes (cage id = box). Unique solution, every step is a single candidate ----
// Solution: 1 2 3 4 / 3 4 1 2 / 2 1 4 3 / 4 3 2 1
const box = (i) => ['A', 'A', 'B', 'B', 'A', 'A', 'B', 'B', 'C', 'C', 'D', 'D', 'C', 'C', 'D', 'D'][i]
const sd = (i, v) => (v ? { v: String(v), tone: 'given', cage: box(i) } : { v: '', tone: '', cage: box(i) })
const SUDOKU_GIVENS = { 0: 1, 3: 4, 5: 4, 8: 2, 11: 3, 14: 2 }
const sudoku = {
  slug: 'sudoku',
  title: 'Sudoku',
  board: { kind: 'cages', rows: 4, cols: 4, cells: Array.from({ length: 16 }, (_, i) => sd(i, SUDOKU_GIVENS[i])) },
  steps: [
    { say: 'Fill the grid with 1 to 4 so every row, every column and every 2×2 box holds each digit exactly once. (Full puzzles are 9×9; the idea is the same.)' },
    { say: 'The boxes are the four 2\u00d72 blocks with thick outlines. Start where the rules leave only one choice for a cell.', focus: [0, 3, 5, 8, 11, 14] },
    {
      say: 'The top row has 1 and 4, so it needs 2 and 3. The third column already holds a 2 at the bottom, so this cell cannot be 2: it must be 3. Tap it.',
      tap: { cell: 2, set: { 2: fill('3'), 1: fill('2') }, ok: 'Which leaves 2 for the other empty cell in the row.' },
    },
    {
      say: 'Left column: it has a 1 at the top and a 2 lower down, and the second row already has a 4. Only 3 fits the empty cell in the second row. Tap it.',
      tap: { cell: 4, set: { 4: fill('3') } },
    },
    {
      say: 'The second row now has 3 and 4, so its two empty cells are 1 and 2. The third column already has a 3 and a 2, so the cell under the top box is 1 and the last one is 2. Tap the 1.',
      tap: { cell: 6, set: { 6: fill('1'), 7: fill('2') } },
    },
    {
      say: 'Third row: it has 2 and 3 and needs 1 and 4. The second column already has a 4, so the cell there is 1. Tap it.',
      tap: { cell: 9, set: { 9: fill('1') } },
    },
    {
      say: 'The last empty cell in the third row can only be 4. Tap it.',
      tap: { cell: 10, set: { 10: fill('4') } },
    },
    {
      say: 'Bottom row: the first column has 1, 3 and 2, so its bottom cell is 4; then the rest fall into place. Tap it.',
      tap: { cell: 12, set: { 12: fill('4'), 13: fill('3'), 15: fill('1') }, ok: 'Every row, column and box holds 1 to 4 once.' },
    },
    { say: 'Solved! Every puzzle has exactly one solution, so you can always reason your way to it. Scan for a row, column or box that is missing only one or two digits and start there.' },
  ],
}

// ---- Binary Grid: 4x4, solved with the pair, gap and balance rules ----
// Solution: 0011 / 0101 / 1010 / 1100
const bit = (v) => (v === undefined ? { v: '', tone: '' } : { v: String(v), tone: 'given' })
const BIN_GIVENS = { 2: 1, 8: 1, 10: 1, 15: 0 }
const binaryGrid = {
  slug: 'binarygrid',
  title: 'Binary Grid',
  board: { kind: 'plain', rows: 4, cols: 4, cells: Array.from({ length: 16 }, (_, i) => bit(BIN_GIVENS[i])) },
  steps: [
    { say: 'Fill every cell with a 0 or a 1. No more than two equal digits may touch in a row or column, every row and column needs as many 0s as 1s, and no two rows (or columns) may be identical.' },
    {
      say: 'Third row: 1 _ 1. A 0 must go in the middle, because three 1s in a row are not allowed. The row then holds two 1s, so its last cell is 0. Tap the middle cell.',
      tap: { cell: 9, set: { 9: fill('0'), 11: fill('0') }, ok: 'The same trick works in columns.' },
    },
    {
      say: 'Third column: a 1 above and a 1 below the gap, so the gap is 0, and then the column has two 1s, so its last cell is 0. Tap the gap.',
      tap: { cell: 6, set: { 6: fill('0'), 14: fill('0') } },
    },
    {
      say: 'Bottom row ends with 0 0. Two equal digits side by side force the cell next to them to be the opposite digit: 1. The row then needs a second 1 at the start. Tap the cell next to the pair.',
      tap: { cell: 13, set: { 13: fill('1'), 12: fill('1') } },
    },
    {
      say: 'First column: two 1s together at the bottom, so the cell above them is 0. Tap it.',
      tap: { cell: 4, set: { 4: fill('0') } },
    },
    {
      say: 'Second row: 0 _ 0 means the gap is 1, and then the row holds two 0s, so its last cell is 1. Tap the gap.',
      tap: { cell: 5, set: { 5: fill('1'), 7: fill('1') } },
    },
    {
      say: 'The top row and top two columns each still need an equal count of 0s and 1s: fill what is left. Tap the top-left cell.',
      tap: { cell: 0, set: { 0: fill('0'), 1: fill('0'), 3: fill('1') }, ok: 'No two rows match and no two columns match.' },
    },
    { say: 'Solved! Two equal digits side by side force both ends, a gap between equal digits is the opposite digit, and a line that already has its fill of one digit gets the other.' },
  ],
}

// ---- Crowns: 4x4, regions A top-left block, B large right region, C single square, D bottom strip; one crown per row, column and region, none touching ----
// Regions: A A B B / A A B B / C B B B / D D D D.  Solution cells: 1, 7, 8, 14
const REGIONS = ['A', 'A', 'B', 'B', 'A', 'A', 'B', 'B', 'C', 'B', 'B', 'B', 'D', 'D', 'D', 'D']
const crown = { v: '♛', tone: 'crown' }
const cross = { v: '×', tone: 'x' }
const xs = (list) => Object.fromEntries(list.map((i) => [i, cross]))
const twoTaps = (cell, rest, ok) => ({
  taps: { list: [{ cell, set: { [cell]: cross } }, { cell, set: { [cell]: crown, ...rest } }], ok },
})
const crowns = {
  slug: 'crowns',
  title: 'Crowns',
  board: { kind: 'cages', rows: 4, cols: 4, cells: REGIONS.map((cage) => ({ v: '', tone: '', cage })) },
  steps: [
    { say: 'Place exactly one crown in each row, each column and each region (the four areas with thick outlines, each with its own tint). No two crowns may touch, even diagonally.' },
    { say: 'The grid has four regions: the 2\u00d72 block at the top left, a large region on the right and middle, a single square in row 3, column 1, and the strip along the bottom row. Look for a region where a crown can only go in one place.', focus: [8] },
    {
      say: 'The single-square region (row 3, column 1) has only one place for its crown. Tap it once for an X, then tap it again for a crown.',
      ...twoTaps(8, xs([0, 4, 5, 9, 10, 11, 12, 13]), 'A crown rules out its row, its column, its neighbours and the rest of its region. An X means a crown cannot go there.'),
    },
    {
      say: 'In the 2\u00d72 block at the top left only one square is left without an X. Tap it twice.',
      ...twoTaps(1, xs([2, 3, 6])),
    },
    {
      say: 'The large region on the right has one square left as well. Tap it twice.',
      ...twoTaps(7, xs([15])),
    },
    {
      say: 'Only one square is free in the bottom-row strip: the last crown. Tap it twice.',
      ...twoTaps(14, {}, 'One crown in every row, column and region, and none touch.'),
    },
    { say: 'Solved! Look for a region that fits in only one row or column: its crown is there, which rules out the rest of that line. A third tap clears a square.' },
  ],
}

// ---- Slide Tiles: 3x3, three slides ----
const tile = (v, i) => ({ v: String(v), tone: v === i + 1 ? 'home' : 'tile' })
const gap = { v: '', tone: 'gap' }
const slideTiles = {
  slug: 'slidetiles',
  title: 'Slide Tiles',
  board: { kind: 'plain', rows: 3, cols: 3, cells: [tile(1, 0), tile(2, 1), tile(3, 2), tile(4, 3), tile(8, 4), tile(5, 5), tile(7, 6), gap, tile(6, 8)] },
  steps: [
    { say: 'Slide the numbered tiles into order, 1 to 8, with the empty space in the bottom right corner.', focus: [7] },
    {
      say: 'Tap a tile in the same row or column as the empty space to slide it in. The 8 is right above the gap: tap it.',
      tap: { cell: 4, set: { 7: tile(8, 7), 4: gap } },
    },
    {
      say: 'The gap is in the middle now. The 5 sits to its right: tap it to slide it left.',
      tap: { cell: 5, set: { 4: tile(5, 4), 5: gap } },
    },
    {
      say: 'One more: the 6 is below the gap. Tap it.',
      tap: { cell: 8, set: { 5: tile(6, 5), 8: gap }, ok: 'The numbers are in order and the gap is in the corner.' },
    },
    { say: 'Solved! On a bigger board, solve the top row first, then the next one, and leave the last two rows for the end.' },
  ],
}

// ---- Word Guess: guess CRANE in three tries (rows of five letters, cell 15 is Enter) ----
const WG_ANSWER = 'CRANE'
const WG_GUESSES = ['STORE', 'BRAKE', 'CRANE']
const wgFeedback = (guess, answer) => {
  const res = Array(5).fill('miss')
  const left = {}
  for (let i = 0; i < 5; i++) { if (guess[i] === answer[i]) res[i] = 'right'; else left[answer[i]] = (left[answer[i]] || 0) + 1 }
  for (let i = 0; i < 5; i++) if (res[i] === 'miss' && left[guess[i]] > 0) { res[i] = 'near'; left[guess[i]]-- }
  return res
}
const typed = (row, word) => Object.fromEntries([...word].map((ch, k) => [row * 5 + k, { v: ch, tone: 'typed' }]))
const scored = (row, word) => Object.fromEntries(wgFeedback(word, WG_ANSWER).map((t, k) => [row * 5 + k, { v: word[k], tone: t }]))
const wordGuess = {
  slug: 'wordguess',
  title: 'Word Guess',
  answer: WG_ANSWER,
  board: { kind: 'plain', rows: 3, cols: 5, extra: 1, marks: true, cells: [...Array.from({ length: 15 }, () => ({ v: '', tone: '' })), { v: 'Enter', tone: 'action' }] },
  steps: [
    { say: 'Find the hidden five-letter word in six tries. Type a word and press Enter, and the tiles tell you how close you were.' },
    {
      say: 'We typed STORE. Press Enter to submit it.',
      apply: typed(0, 'STORE'),
      tap: { cell: 15, set: scored(0, 'STORE'), ok: 'Each tile has a mark as well as a colour. \u2713 (green): right letter, right place. ~ (yellow): in the word, wrong place. \u00d7 (grey): not in the word.' },
    },
    { say: 'Read the clues: E is \u2713 green (it is the last letter), R is ~ yellow (it is in the word, but not fourth), and S, T and O are \u00d7 grey, so they are not in the word at all.', focus: [3, 4] },
    {
      say: 'Next guess: keep the E that was \u2713 green (last letter), move the R to second place, and try letters we have not used. We typed BRAKE. Press Enter.',
      apply: typed(1, 'BRAKE'),
      tap: { cell: 15, set: scored(1, 'BRAKE'), ok: 'R, A and E are \u2713 green. B and K are \u00d7 grey, so they are not in the word either.' },
    },
    {
      say: 'R, A and E are in place. Fill the gaps with letters we have not ruled out: CRANE. Press Enter.',
      apply: typed(2, 'CRANE'),
      tap: { cell: 15, set: scored(2, 'CRANE'), ok: 'Solved in three tries.' },
    },
    { say: 'Open with a word that uses common letters, and use every clue from the previous guess. You have six tries.' },
  ],
}

// ---- Word Ladder: COLD to WARM in four steps (rows of four letters; row 4 shows the target faintly) ----
const LADDER = ['COLD', 'CORD', 'WORD', 'WARD', 'WARM']
const ladderRow = (r, tones) => Object.fromEntries([...LADDER[r]].map((ch, k) => [r * 4 + k, { v: ch, tone: tones[k] || 'miss' }]))
const ladderCells = Array.from({ length: 20 }, (_, i) => {
  const r = Math.floor(i / 4), k = i % 4
  if (r === 0) return { v: LADDER[0][k], tone: 'given' }
  if (r === 4) return { v: LADDER[4][k], tone: 'clue' }
  return { v: '', tone: '' }
})
const ladderStep = (r, changeAt, say, ok) => ({
  say,
  tap: {
    cell: r * 4 + changeAt,
    set: Object.fromEntries([...LADDER[r]].map((ch, k) => [r * 4 + k, { v: ch, tone: k === changeAt ? 'right' : 'tile' }])),
    ok,
  },
})
const wordLadder = {
  slug: 'wordladder',
  title: 'Word Ladder',
  ladder: LADDER,
  board: { kind: 'plain', rows: 5, cols: 4, cells: ladderCells },
  steps: [
    { say: 'Turn COLD into WARM by changing exactly one letter at a time. Every step must be a real word, and you cannot reuse a word. The faint word at the bottom is the target.', focus: [16, 17, 18, 19] },
    ladderStep(1, 2, 'Change one letter of COLD: L to R makes CORD. The third letter is the one that changes, so the lit square is where it goes.', 'CORD is a word, one letter away from COLD.'),
    ladderStep(2, 0, 'Now C to W: WORD. The first letter changes, so the lit square is where it goes.', 'Each step changes exactly one letter.'),
    ladderStep(3, 1, 'O to A makes WARD, which is one step from the target. The second letter changes.'),
    {
      say: 'Last step: D to M makes WARM. The last letter changes.',
      tap: { cell: 19, set: Object.fromEntries([16, 17, 18, 19].map((i) => [i, { tone: 'right' }])), ok: 'Four steps, which matches the par number: the best possible score.' },
    },
    { say: 'Finishing at or close to the par number of steps scores best. Work from both ends: think about which words are one letter away from the target.' },
  ],
}

// ---- Tile Merge: 4x4, two swipes. Cell 16 is the swipe button. New tiles are scripted (the real game picks them at random) ----
const nt = (v) => ({ v: String(v), tone: `n${v}` })
const E0 = { v: '', tone: '' }
const swipeBtn = (label) => ({ v: label, tone: 'action' })
const tileMerge = {
  slug: 'tilemerge',
  title: 'Tile Merge',
  board: {
    kind: 'plain', rows: 4, cols: 4, extra: 1,
    cells: [nt(2), nt(2), E0, E0, E0, E0, nt(4), E0, E0, E0, nt(4), E0, E0, E0, E0, E0, swipeBtn('Swipe left ←')],
  },
  steps: [
    { say: 'Slide every tile in one direction with a swipe, the arrow keys or the arrow buttons. When two tiles with the same number touch, they merge into one with double the value. Reach the goal tile before you run out of moves.' },
    {
      say: 'Two 2s are side by side. Swipe left: every tile slides to the left edge and the 2s merge into a 4. (Here a button stands in for the swipe.)',
      taps: {
        list: [{ cell: 16, set: { 0: nt(4), 1: E0, 6: E0, 4: nt(4), 10: E0, 8: nt(4), 15: nt(2) } }],
        ok: '2 + 2 = 4. After each move a new tile (a 2, sometimes a 4) appears in an empty square.',
      },
    },
    { say: 'Now there are three 4s stacked in the left column. What happens if we swipe up?', apply: { 16: swipeBtn('Swipe up ↑') }, focus: [0, 4, 8] },
    {
      say: 'Swipe up. The three 4s are stacked in one column, so tiles that touch with the same number will merge.',
      taps: {
        list: [{ cell: 16, set: { 0: nt(8), 4: nt(4), 8: E0, 3: nt(2), 15: E0, 10: nt(2) } }],
        ok: 'Only the first pair merged: a tile merges once per swipe, so the third 4 slid up and waits for a partner.',
      },
    },
    { say: 'Nice! Keep merging: 8, 16, 32 and on to the goal tile. Keep your biggest tile in a corner, and use Undo if a move goes wrong.' },
  ],
}

// ---- Safe Sweep: 4x4 with two mines, flag mode toggled by cell 16 ----
const hid = { v: '', tone: 'hid' }
const op = (n) => ({ v: n ? String(n) : '', tone: 'open' })
const flag = { v: '⚑', tone: 'flag' }
const flagBtn = (on) => ({ v: `⚑ Flag mode: ${on ? 'ON' : 'OFF'}`, tone: 'action' })
const safeSweep = {
  slug: 'safesweep',
  title: 'Safe Sweep',
  board: { kind: 'plain', rows: 4, cols: 4, extra: 1, cells: [...Array.from({ length: 16 }, () => hid), flagBtn(false)] },
  steps: [
    { say: 'Open every square that does not hide a mine. A number tells you how many of the eight squares around it are mines. Your first tap is always safe.' },
    {
      say: 'Tap any square to start. We will open the one in the bottom right corner.',
      tap: {
        cell: 15,
        set: { 2: op(1), 3: op(0), 6: op(1), 7: op(0), 8: op(1), 9: op(1), 10: op(1), 11: op(0), 12: op(0), 13: op(0), 14: op(0), 15: op(0) },
        ok: 'A square with no mines around it opens its neighbours for you, so a whole area appeared.',
      },
    },
    { say: 'Look at the 1 in row 3, column 3 (kept bright). Of the squares around it, only one is still hidden (row 2, column 2), so that square has to be the mine.', focus: [10, 5] },
    {
      say: 'Mark it with a flag. First turn on flag mode with the Flag mode button.',
      taps: {
        list: [{ cell: 16, set: { 16: flagBtn(true) } }, { cell: 5, set: { 5: flag } }],
        ok: 'In flag mode a tap places a flag instead of opening a square. On a phone you can also long-press.',
      },
    },
    {
      say: 'The 1 at the top has one mine next to it, and the flag already accounts for it. So the other hidden square beside it is safe. Turn flag mode off and open it, then the safe square on the left.',
      taps: {
        list: [{ cell: 16, set: { 16: flagBtn(false) } }, { cell: 1, set: { 1: op(2) } }, { cell: 4, set: { 4: op(2), 0: flag } }],
        ok: 'Every safe square is open, so the board is cleared.',
      },
    },
    { say: 'Cleared! When a number already has all its flags, tap it to open the rest of its neighbours at once. Flag a square only when you are sure.' },
  ],
}

// ---- Pixel Logic: 4x4 picture, clues in the first row and column of a 5x5 grid ----
const PX_SOL = [0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0]
const cl = (n) => ({ v: String(n), tone: 'nclue' })
const px = (r, c) => (r + 1) * 5 + (c + 1)
const pf = { v: '', tone: 'fill' }
const pixelLogic = {
  slug: 'pixellogic',
  title: 'Pixel Logic',
  board: {
    kind: 'plain', rows: 5, cols: 5,
    cells: Array.from({ length: 25 }, (_, i) => {
      const r = Math.floor(i / 5), c = i % 5
      if (r === 0 && c > 0) return cl([2, 4, 4, 2][c - 1])
      if (c === 0 && r > 0) return cl([2, 4, 4, 2][r - 1])
      return { v: '', tone: '' }
    }),
  },
  steps: [
    { say: 'Fill in squares to reveal a hidden picture. The number beside each row and above each column says how many squares in a row are filled in that line.', focus: [10, 2] },
    {
      say: 'The second row says 4 and the row has only 4 squares, so all of them are filled. Tap each square.',
      taps: { list: [px(1, 0), px(1, 1), px(1, 2), px(1, 3)].map((cell) => ({ cell, set: { [cell]: pf } })), ok: 'A clue as long as its line fills the whole line.' },
    },
    {
      say: 'The second column also says 4, so fill the rest of it.',
      taps: { list: [px(0, 1), px(2, 1), px(3, 1)].map((cell) => ({ cell, set: { [cell]: pf } })) },
    },
    {
      say: 'The third column says 4 too. Fill the rest of it.',
      taps: { list: [px(0, 2), px(2, 2), px(3, 2)].map((cell) => ({ cell, set: { [cell]: pf } })) },
    },
    {
      say: 'The third row says 4. Two of its squares are done; fill the two at the ends.',
      taps: { list: [px(2, 0), px(2, 3)].map((cell) => ({ cell, set: { [cell]: pf } })), ok: 'Every clue is satisfied: the picture is complete.' },
    },
    { say: 'Solved! The first row says 2 and already has its 2 filled squares, so the corners stay empty. Mark squares you know are empty with the X tool.' },
  ],
}

// ---- Piece Pack: 8x8 board; tap the piece, then the gap (the game drags it). Cell 64 is the piece in hand ----
const bk = { v: '', tone: 'blk' }
const ppBoard = Array.from({ length: 64 }, (_, i) => {
  const r = Math.floor(i / 8), c = i % 8
  const filledRow7 = r === 7 && (c < 3 || c > 5)
  const scattered = [[5, 1], [5, 2], [6, 6], [6, 7], [4, 4]].some(([rr, cc]) => rr === r && cc === c)
  return filledRow7 || scattered ? bk : { v: '', tone: '' }
})
const ppClear = Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((c) => [56 + c, { v: '', tone: '' }]))
const piecePack = {
  slug: 'piecepack',
  title: 'Piece Pack',
  board: { kind: 'plain', rows: 8, cols: 8, extra: 1, cells: [...ppBoard, { v: '▬▬▬  3-bar', tone: 'action' }] },
  steps: [
    { say: 'Place the pieces from your hand onto the board. Every full row or column clears. Clear enough lines before you run out of pieces or space.' },
    { say: 'The bottom row has a gap exactly three squares wide, and the piece in your hand is a bar of three.', focus: [59, 60, 61, 64] },
    {
      say: 'In the game you drag the piece onto the board. Here, tap the piece, then tap the gap.',
      taps: {
        list: [{ cell: 64, set: { 64: { v: '▬▬▬  3-bar', tone: 'sel' } } }, { cell: 60, set: { ...ppClear, 64: { v: '(next piece)', tone: 'gap' } } }],
        ok: 'The bottom row was full, so it cleared and the space is free again.',
      },
    },
    { say: 'Cleared! Before you place a piece, look for rows and columns that are almost full, and keep room so the next pieces still fit.' },
  ],
}

// ---- Crate Shift: 5x3, push both crates onto the rings. Tap the square the player walks into (the game uses arrows or swipes) ----
const csPlayer = { v: '☺', tone: 'player' }
const csCrate = { v: '▣', tone: 'crate' }
const csDone = { v: '\u2713', tone: 'done' }
const csGoal = { v: '◎', tone: 'goal' }
const csWall = { v: '', tone: 'wall' }
const csEmpty = { v: '', tone: '' }
const crateShift = {
  slug: 'crateshift',
  title: 'Crate Shift',
  board: {
    kind: 'plain', rows: 3, cols: 5,
    cells: [csEmpty, csEmpty, csEmpty, csEmpty, csEmpty, csPlayer, csCrate, csEmpty, csGoal, csEmpty, csWall, csEmpty, csEmpty, csCrate, csGoal],
  },
  steps: [
    { say: 'Push every crate onto a ring. You can only push, never pull, and only one crate at a time. In the game you use the arrow buttons, swipes or arrow keys; here, tap the lit square the player walks into.', focus: [5, 6, 8] },
    { say: 'Walking into a crate pushes it one square. Tap the square where the crate is.', tap: { cell: 6, set: { 5: csEmpty, 6: csPlayer, 7: csCrate } } },
    { say: 'Once more: the crate goes onto the ring.', tap: { cell: 7, set: { 6: csEmpty, 7: csPlayer, 8: csDone }, ok: 'A crate on a ring turns green and shows a tick.' } },
    { say: 'The second crate needs a push to the right, so get to its left side first. Step down.', tap: { cell: 12, set: { 7: csEmpty, 12: csPlayer } } },
    { say: 'Now push it onto the last ring.', tap: { cell: 13, set: { 12: csEmpty, 13: csPlayer, 14: csDone }, ok: 'Both crates are home in four moves.' } },
    { say: 'Solved! Think before you push: a crate pushed into a corner can never be moved again. Undo is there for mistakes.' },
  ],
}

// ---- Conduit: 3x3, every square is a pipe; rotate tiles a quarter turn clockwise per tap ----
const PIPE = { 1: '╹', 2: '╺', 4: '╻', 8: '╸', 3: '┗', 6: '┏', 12: '┓', 9: '┛', 5: '┃', 10: '━', 7: '┣', 14: '┳', 13: '┫', 11: '┻', 15: '╋' }
const pipe = (mask, tone) => ({ v: PIPE[mask], tone })
const CONDUIT_START = [6, 14, 3, 5, 10, 5, 1, 1, 8]
const conduit = {
  slug: 'conduit',
  title: 'Conduit',
  board: {
    kind: 'plain', rows: 3, cols: 3,
    cells: [pipe(6, 'src'), pipe(14, 'pwr'), pipe(3, 'pipe'), pipe(5, 'pwr'), pipe(10, 'pipe'), pipe(5, 'pipe'), pipe(1, 'lampon'), pipe(1, 'lamp'), pipe(8, 'lamp')],
  },
  steps: [
    { say: 'Rotate the pipe tiles so power flows from the source (the pipe with the large round end, top left) to every lamp (the tiles with a ring in the middle), with no open pipe ends left over. Tapping a tile turns it a quarter turn clockwise.', focus: [0] },
    { say: 'Power spreads along connected pipes: powered pipes are drawn in yellow, and a lit lamp is filled in. Power already reaches part of the board, but it stops at the top right corner, which points the wrong way.', focus: [1, 2] },
    {
      say: 'Tap the top right corner. It needs two taps to point down and left.',
      taps: { list: [{ cell: 2, set: { 2: pipe(6, 'pipe') } }, { cell: 2, set: { 2: pipe(12, 'pwr'), 5: pipe(5, 'pwr') } }], ok: 'Connected: power flows down the right side.' },
    },
    { say: 'The middle tile lies sideways, so it does not join the pipe above it. Tap it once.', tap: { cell: 4, set: { 4: pipe(5, 'pwr'), 7: pipe(1, 'lampon') }, ok: 'The lamp below it is lit.' } },
    { say: 'One lamp is still dark (its ring is empty): it faces the wrong way. Tap it once.', tap: { cell: 8, set: { 8: pipe(1, 'lampon') }, ok: 'Every lamp is lit and no pipe has an open end.' } },
    { say: 'Solved! A pipe end may never point off the edge of the board, so start with the tiles along the edges and work inwards.' },
  ],
}

// ---- Letter Balloons: guess ZEBRA (Animals) with 8 balloons; keyboard A-Z in rows of eight ----
const LB_WORD = 'ZEBRA'
const kb = (ch) => 16 + ch.charCodeAt(0) - 65
const lbHit = (ch) => ({ [kb(ch)]: { v: ch, tone: 'hit' }, ...Object.fromEntries([...LB_WORD].map((c, k) => (c === ch ? [8 + k, { v: ch, tone: 'typed' }] : null)).filter(Boolean)) })
const lbMiss = (ch, popped) => ({ [kb(ch)]: { v: ch, tone: 'miss' }, [8 - popped]: { v: '', tone: 'gap' } })
const lbCells = Array.from({ length: 48 }, (_, i) => {
  if (i < 8) return { v: '●', tone: 'bal' }
  if (i < 13) return { v: '', tone: 'slot' }
  if (i < 16) return { v: '', tone: 'void' }
  if (i < 42) return { v: String.fromCharCode(65 + i - 16), tone: 'key' }
  return { v: '', tone: 'void' }
})
const letterBalloons = {
  slug: 'letterballoons',
  title: 'Letter Balloons',
  board: { kind: 'plain', rows: 6, cols: 8, cells: lbCells },
  steps: [
    { say: 'Guess the hidden word one letter at a time. The category is Animals and the word has five letters. Every wrong letter pops a balloon, and when they are all gone you lose.', focus: [8, 9, 10, 11, 12] },
    { say: 'Start with a common letter: E.', tap: { cell: kb('E'), set: lbHit('E'), ok: 'E is in the word, so it appears in its place.' } },
    { say: 'Now a letter that is not in the word: Q.', tap: { cell: kb('Q'), set: lbMiss('Q', 1), ok: 'Not in the word: one balloon pops. A wrong letter costs a balloon, a right one is free.' } },
    {
      say: 'The pattern is _ E _ _ _ and the category is Animals: it looks like ZEBRA. Tap A, R, B and Z.',
      taps: { list: ['A', 'R', 'B', 'Z'].map((ch) => ({ cell: kb(ch), set: lbHit(ch) })), ok: 'Solved with seven balloons left: the more balloons you keep, the higher the score.' },
    },
    { say: 'Stuck? Hint reveals one letter. It costs some score, but not a balloon.' },
  ],
}

// ---- Code Cracker: a guided practice game (see guidedLogic.js). Secret: Blue, Red, Yellow, Purple; cracked in three tries ----
// Every action names the control it uses by colour AND shape, and the highlight, the label and the text all name the same one.
const CC_SECRET = PRACTICE.secret
const CC_GUESSES = [[0, 1, 2, 3], [1, 0, 4, 3], [1, 0, 3, 4]]
const CC_SYMBOLS = COLOR_SYMBOLS
const ccName = (c) => `${COLOR_NAMES[c]} ${COLOR_SYMBOLS[c]}`
const ccDo = (r) => [...CC_GUESSES[r].map((c) => ({ id: `pick:${c}`, label: `Tap this ${ccName(c)} peg` })), { id: 'check', label: 'Now press Check' }]
const ccList = (r) => CC_GUESSES[r].map(ccName).join(', ')
const codeCracker = {
  slug: 'codecracker',
  title: 'Code Cracker',
  guided: true,
  stage: 'codecracker',
  model: { init: ccInit, reduce: ccReduce },
  steps: [
    {
      say: `Goal: find the secret code of 4 pegs in 10 tries or fewer. Every colour has its own shape inside it, so colour is never the only clue: ${COLOR_NAMES.map((n, c) => ccName(c)).join(', ')}. These are the six pegs you build a guess from.`,
      look: ['palette'],
    },
    {
      say: `Make guess 1. Tap the pegs in this order: ${ccList(0)}. Then press Check.`,
      do: ccDo(0),
      ok: 'Guess 1 is checked. Look at the dots at the end of row 1.',
    },
    {
      say: 'Read the clue at the end of row 1. A black dot = right peg, right place. A white dot = right peg, wrong place. An empty ring = peg not in the code. Row 1 shows 3 white dots and 1 empty ring: three of your pegs are in the code, none in the right place. The dots never say which peg.',
      look: ['row:0'],
    },
    {
      say: `Guess 2: swap Green \u25A0 for Purple \u25C6 and mix the order. Tap ${ccList(1)}. Then press Check.`,
      do: ccDo(1),
      ok: 'Guess 2 is checked.',
    },
    {
      say: `Guess 2 shows 2 black dots and 2 white dots: all four pegs are in the code, two in the right place. Guess 3: keep Blue \u25B2 and Red \u25CF where they are and swap the last two. Tap ${ccList(2)}. Then press Check.`,
      do: ccDo(2),
      ok: 'Guess 3 is checked.',
    },
    {
      say: 'Code cracked in 3 tries: 4 black dots means every peg is right and in the right place. In your own game, tap a peg to fill the next empty slot, press Check to score the row, and use Clear to empty it. The line above your board says how many pegs it has and whether a colour can repeat. Press Play now to start.',
      look: ['board'],
    },
  ],
}

// ---- Riddles: type the answer, up to three free hints (each costs a star), streak counts answers in a row ----
const rdLabel = (v) => ({ v, tone: 'lbl' })
const rdStar = { v: '★', tone: 'star' }
const rdSlot = (ch) => ({ v: ch, tone: 'typed' })
const RD_ANSWER = 'CLOCK'
const riddles = {
  slug: 'riddles',
  title: 'Riddles',
  board: {
    kind: 'plain', rows: 2, cols: 5, extra: 1,
    cells: [rdStar, rdStar, rdStar, rdLabel('Streak'), rdLabel('0'), ...Array.from({ length: 5 }, () => ({ v: '', tone: 'slot' })), { v: 'Hint', tone: 'action' }],
  },
  steps: [
    { say: 'Each card shows a riddle. Type your answer and press Check. Sample riddle: "What has hands but cannot clap?" The stars show how well you did: you start with three.', focus: [0, 1, 2] },
    {
      say: 'Stuck? Tap Hint. You get up to three free hints, but each one takes a star off your score.',
      tap: { cell: 10, set: { 2: { v: '☆', tone: 'star' } }, ok: 'Hint 1: You can find one on a wall. One star is gone: you always keep at least one.' },
    },
    {
      say: 'Now type the answer: CLOCK. Tap each letter slot.',
      taps: { list: [...RD_ANSWER].map((ch, k) => ({ cell: 5 + k, set: { [5 + k]: rdSlot(ch) } })) },
      apply: { 10: { v: 'Check', tone: 'action' } },
    },
    {
      say: 'The answer CLOCK is typed in. Check compares it with the real answer.',
      tap: { cell: 10, set: { 4: rdLabel('1'), 5: { v: 'C', tone: 'right' }, 6: { v: 'L', tone: 'right' }, 7: { v: 'O', tone: 'right' }, 8: { v: 'C', tone: 'right' }, 9: { v: 'K', tone: 'right' } }, ok: 'Correct! Your streak counts answers in a row: skipping or revealing a riddle resets it.' },
    },
    { say: 'Solved with two stars. A wrong answer just says "Not quite", so try again or take a hint. Using fewer hints means more stars.' },
  ],
}

// ---- Disc Tower: two discs (the game starts with three or more); tap the peg to lift from, then the peg to drop on ----
const dpeg = { v: '│', tone: 'peg' }
const d1 = { v: '▬', tone: 'd1' }
const d2 = { v: '▬▬▬', tone: 'd2' }
const dtStatus = (v) => ({ v, tone: 'status' })
const discTower = {
  slug: 'disctower',
  title: 'Disc Tower',
  board: { kind: 'plain', rows: 3, cols: 3, extra: 1, cells: [dpeg, dpeg, dpeg, d1, dpeg, dpeg, d2, dpeg, dpeg, dtStatus('Tap a peg to pick up its top disc')] },
  steps: [
    { say: 'Move the whole tower of discs to the right-hand peg. Move one disc at a time, and never put a bigger disc on a smaller one. We use two discs here; the game starts with three.', focus: [6, 7, 8] },
    {
      say: 'The small disc must go first, because only the top disc can move. Tap the left peg, then the middle peg.',
      taps: { list: [{ cell: 6, set: { 9: dtStatus('Picked up from peg 1') } }, { cell: 7, set: { 3: dpeg, 7: d1, 9: dtStatus('Moved to peg 2') } }] },
    },
    {
      say: 'Now the big disc is free. Tap the left peg, then the right peg.',
      taps: { list: [{ cell: 6, set: { 9: dtStatus('Picked up from peg 1') } }, { cell: 8, set: { 6: dpeg, 8: d2, 9: dtStatus('Moved to peg 3') } }] },
    },
    {
      say: 'Last, put the small disc back on top of the big one. Tap the middle peg, then the right peg.',
      taps: { list: [{ cell: 7, set: { 9: dtStatus('Picked up from peg 2') } }, { cell: 8, set: { 7: dpeg, 5: d1, 9: dtStatus('Solved in 3 moves') } }], ok: 'Three moves is the best possible for two discs.' },
    },
    { say: 'Solved! Each extra disc doubles the work: three discs take at least 7 moves, four take 15. Park the small discs on the spare peg to free the big one.' },
  ],
}

// ---- Tube Tint: pour one tube into another; the top colour moves together; tubes hold four ----
const tcell = (c) => (c === null ? { v: '', tone: '' } : { v: c === 0 ? '●' : '▲', tone: `t${c}` })
const tubeCells = (tubes) => {
  const cells = Array.from({ length: 12 }, () => tcell(null))
  tubes.forEach((tube, col) => tube.forEach((c, lvl) => { cells[(3 - lvl) * 3 + col] = tcell(c) }))
  return cells
}
const tubeSet = (before, after) => {
  const a = tubeCells(before), b = tubeCells(after), out = {}
  a.forEach((c, i) => { if (c.v !== b[i].v || c.tone !== b[i].tone) out[i] = b[i] })
  return out
}
const TT_STEPS = [
  { from: 0, to: 2, tubes: [[0, 0, 1, 1], [1, 1, 0, 0], []], after: [[0, 0], [1, 1, 0, 0], [1, 1]] },
  { from: 1, to: 0, tubes: [[0, 0], [1, 1, 0, 0], [1, 1]], after: [[0, 0, 0, 0], [1, 1], [1, 1]] },
  { from: 1, to: 2, tubes: [[0, 0, 0, 0], [1, 1], [1, 1]], after: [[0, 0, 0, 0], [], [1, 1, 1, 1]] },
]
const ttStatus = (v) => ({ v, tone: 'status' })
const tubeTint = {
  slug: 'tubetint',
  title: 'Tube Tint',
  board: { kind: 'plain', rows: 4, cols: 3, extra: 1, cells: [...tubeCells(TT_STEPS[0].tubes), ttStatus('Tap a tube to pour from it')] },
  steps: [
    { say: 'Pour the liquid between tubes until every tube holds only one kind. Red layers show a circle \u25CF and blue layers a triangle \u25B2, so you can tell them apart without colour. Each tube holds four layers.', focus: [9, 10, 11] },
    {
      say: 'Pour the left tube into the empty one. Tap the left tube, then the empty tube on the right. The whole top colour moves together.',
      taps: { list: [{ cell: 9, set: { 12: ttStatus('Pour from tube 1 into...') } }, { cell: 11, set: { ...tubeSet(TT_STEPS[0].tubes, TT_STEPS[0].after), 12: ttStatus('Poured two blue layers') } }] },
    },
    {
      say: 'You can pour onto the same colour, or into an empty tube. The middle tube has red \u25CF on top, and the left tube now shows red \u25CF too: pour it there.',
      taps: { list: [{ cell: 10, set: { 12: ttStatus('Pour from tube 2 into...') } }, { cell: 9, set: { ...tubeSet(TT_STEPS[1].tubes, TT_STEPS[1].after), 12: ttStatus('Poured two red layers') } }] },
    },
    {
      say: 'Finish with the blue \u25B2 layers in the middle tube: pour them onto the right tube, which holds blue \u25B2.',
      taps: { list: [{ cell: 10, set: { 12: ttStatus('Pour from tube 2 into...') } }, { cell: 11, set: { ...tubeSet(TT_STEPS[2].tubes, TT_STEPS[2].after), 12: ttStatus('Every tube is one colour') } }], ok: 'Each tube holds a single colour: solved in three pours.' },
    },
    { say: 'Solved! You cannot pour onto a different colour or into a full tube. Keep one tube empty as long as you can, and undo any pour that boxes you in.' },
  ],
}

// ---- Quiz-style games (board kind 'quiz': a question and answers to tap, or a box to type in) ----
// The prompt and caption can change per step (`prompt`, `caption` on a step). Right = green with a tick, wrong = red with a cross.
const opt = (v, tone = '') => ({ v, tone })
const quizRight = (right, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, i === right ? { tone: 'right' } : { tone: 'dim' }]))

// Trivia (also Multiple Choice, Math, Odd One Out and the geography questions, which share its screen).
// Fact: Mars is "frequently called the Red Planet" (NASA Science, https://science.nasa.gov/mars/facts/).
const trivia = {
  slug: 'trivia',
  title: 'Trivia',
  board: { kind: 'quiz', rows: 4, cols: 1, letters: true, timer: '0:30', caption: 'Question', prompt: 'Which planet is known as the Red Planet?', cells: [opt('Venus'), opt('Mars'), opt('Jupiter'), opt('Saturn')] },
  steps: [
    { say: 'Trivia asks one question with several answers. Read it, then tap the answer you think is right. The bar at the top is a countdown.', focus: [] },
    { say: 'Which planet is known as the Red Planet? Tap Mars.', tap: { cell: 1, set: quizRight(1, 4), ok: 'A right answer turns green with a tick, so it is never colour alone.' } },
    { say: 'You get one tap per question. A wrong tap turns red with a cross and the right answer shows in green, so you always see it. If the countdown ends first, the question counts as wrong. When a question has a hint, it appears under the question. Maths, multiple choice and geography questions use this same screen.' },
  ],
}

// Math Expression and Number Sequence: type the answer, then Submit.
const mathExpression = {
  slug: 'mathexpression',
  title: 'Math',
  board: { kind: 'quiz', rows: 2, cols: 1, timer: '1:00', caption: 'Solve it', mono: true, prompt: '(3 + 4) × 6', cells: [opt('', 'field'), opt('Submit', 'action')].map((c, i) => (i === 0 ? { ...c, hint: 'Your answer...' } : c)) },
  steps: [
    { say: 'Math shows an expression to work out in your head. Type the answer in the box and press Submit. The bar at the top is a countdown.', focus: [0] },
    { say: 'Brackets first: 3 + 4 is 7, and 7 × 6 is 42. Tap the box and type 42.', tap: { cell: 0, set: { 0: { v: '42', tone: 'typed' } }, ok: 'On a phone this opens the number keyboard.', pointer: 'Tap the answer box to type 42' } },
    { say: 'The answer is typed in. Submit sends it in to be checked.', tap: { cell: 1, set: { 0: { tone: 'right' }, 1: { v: 'Correct!', tone: 'right' } }, ok: 'The answer turns green and gets a tick.' } },
    { say: 'If you are wrong, or the countdown ends first, the screen shows "Answer:" and the right number. A lightbulb button appears when the puzzle has a hint. Spaces and punctuation in your answer are ignored.' },
  ],
}

const numberSequence = {
  slug: 'numbersequence',
  title: 'Sequences',
  board: { kind: 'quiz', rows: 2, cols: 1, timer: '1:00', caption: 'What comes next?', mono: true, prompt: '3   6   9   12   ?', cells: [{ v: '', tone: 'field', hint: 'Enter the next number...' }, opt('Submit', 'action')] },
  steps: [
    { say: 'Sequences shows a row of numbers that follow a pattern. Work out the pattern and type the number that comes next in the empty slot.', focus: [0] },
    { say: 'Each number is 3 more than the one before: 3, 6, 9, 12, so next is 15. Tap the box and type 15.', tap: { cell: 0, set: { 0: { v: '15', tone: 'typed' } }, pointer: 'Tap the answer box to type 15' } },
    { say: 'The number is typed in. Submit sends it in to be checked.', tap: { cell: 1, set: { 0: { tone: 'right' }, 1: { v: 'Correct!', tone: 'right' } }, ok: 'Correct: the slot turns green, gets a tick and the button says Correct!' } },
    { say: 'Patterns can add, multiply, or switch between two rules. Look at the gaps between neighbours first. A wrong answer or the countdown ending shows the right number.' },
  ],
}

// ---- Anagram: tap scrambled letters in order, then Check ----
const agTile = (v) => ({ v, tone: 'key' })
const agPlace = (slot, tile, ch) => ({ [slot]: { v: ch, tone: 'typed' }, [tile]: { v: '', tone: 'gap' } })
const AG_TAPS = [[7, 'C'], [5, 'L'], [6, 'O'], [9, 'C'], [8, 'K']]
const AG_SOLVED = Object.fromEntries(AG_TAPS.map(([, ch], k) => [k, { v: ch, tone: 'ok' }]))
const anagram = {
  slug: 'anagram',
  title: 'Anagram',
  board: {
    kind: 'plain', rows: 2, cols: 5, extra: 1,
    cells: [...Array.from({ length: 5 }, () => ({ v: '', tone: 'slot' })), ...['L', 'O', 'C', 'K', 'C'].map(agTile), { v: 'Check', tone: 'action' }],
  },
  steps: [
    { say: 'Anagram gives you scrambled letters. Spell the word they make. A countdown runs while you play, and a clue can show above the letters. Here the clue is: it tells the time.', focus: [5, 6, 7, 8, 9] },
    {
      say: 'The word is CLOCK. Tap the letters in order: C, L, O, C, K.',
      taps: { list: AG_TAPS.map(([tile, ch], k) => ({ cell: tile, set: agPlace(k, tile, ch) })), word: true, ok: 'Each tapped letter moves up into the answer row.' },
    },
    { say: 'The word is spelled out. Check tests whether it is the right word.', tap: { cell: 10, set: { ...AG_SOLVED, 10: { v: 'Solved!', tone: 'ok' } }, ok: 'The word turns green and the button says Solved!' } },
    { say: 'Made a mistake? Tap a letter in the answer row to send it back. A wrong Check returns all the letters. Shuffle mixes the letters left, Clear returns them all, and the lightbulb shows the hint when the puzzle has one.' },
  ],
}

// ---- Synonyms (Synonym Grouping): pick the words that mean the same, submit the group ----
const sw = (v) => ({ v, tone: '' })
const synonyms = {
  slug: 'synonymgrouping',
  title: 'Synonyms',
  board: { kind: 'words', rows: 2, cols: 3, extra: 1, cells: [...['SAD', 'GLAD', 'GLOOMY', 'HAPPY', 'UNHAPPY', 'CHEERFUL'].map(sw), { v: 'Submit Group (3/3)', tone: 'action' }] },
  steps: [
    { say: 'Synonyms are words with the same meaning. Sort the words into groups of synonyms. The screen says how many words to pick: here "Select 3 words that belong together". A countdown runs while you play.', focus: [] },
    {
      say: 'HAPPY, GLAD and CHEERFUL mean the same. Tap those three.',
      taps: { list: [3, 1, 5].map((c) => ({ cell: c, set: { [c]: { tone: 'sel' } } })), ok: 'Selected words are lighter. Tap one again to deselect it. The Submit button appears once you have picked the right number.' },
    },
    { say: 'The three words are chosen. Submit Group locks them in as one group.', tap: { cell: 6, set: { 1: { tone: 'g1' }, 3: { tone: 'g1' }, 5: { tone: 'g1' } }, ok: 'A correct group is locked in and moves to the top. The counter shows how many groups are found.' } },
    {
      say: 'The rest are the other group: SAD, UNHAPPY and GLOOMY.',
      taps: { list: [0, 4, 2].map((c) => ({ cell: c, set: { [c]: { tone: 'sel' } } })) },
    },
    { say: 'Those three are chosen as well. Submit this group too.', tap: { cell: 6, set: { 0: { tone: 'g2' }, 4: { tone: 'g2' }, 2: { tone: 'g2' } }, ok: 'All groups found: the puzzle is solved.' } },
    { say: 'A wrong group shakes and nothing is lost: change your picks and submit again. Start with the pair of words you are most sure about.' },
  ],
}

// ---- Real or AI?: tap the real picture ----
const realOrAi = {
  slug: 'realorai',
  title: 'Real or AI?',
  board: { kind: 'quiz', rows: 2, cols: 1, timer: '0:30', caption: 'Real or AI?', prompt: 'Two pictures of the same subject. One is a real photo, one is made by AI. Tap the real one.', cells: [opt('Picture A'), opt('Picture B')] },
  steps: [
    { say: 'Real or AI? shows two pictures side by side. One is a real photo and the other was made by AI. Tap the one you think is real. A countdown runs. (The sample uses labels where the game shows pictures.)', focus: [] },
    { say: 'Look at details like hands, text and textures. Tap Picture A.', tap: { cell: 0, set: { 0: { v: 'Picture A: REAL', tone: 'right' }, 1: { v: 'Picture B: AI', tone: 'dim' } }, ok: 'After your tap the game labels the pictures REAL and AI. A right answer is outlined in green.' } },
    { say: 'You get one tap. A wrong tap is outlined in red and the real picture is outlined in green; each picture also carries a label, REAL or AI. Some puzzles show a single picture instead, with Real and AI buttons: judge it the same way. Tips from the puzzle may appear under the pictures.' },
  ],
}

// ---- Memory Squares: memorise highlighted squares for about four seconds, then tap them from memory ----
const mq = (tone) => ({ v: '', tone })
const memorySquares = {
  slug: 'memorysquares',
  title: 'Grid Memory',
  board: { kind: 'plain', rows: 3, cols: 3, extra: 1, cells: [...Array.from({ length: 9 }, (_, i) => mq([1, 4, 8].includes(i) ? 'lit' : '')), { v: 'Check (0/3)', tone: 'action' }] },
  steps: [
    { say: 'Grid Memory lights up a pattern of squares (yellow in the game) for about four seconds, then hides it. The screen says how many to remember. Here: remember the 3 lit squares (top middle, centre and bottom right).', focus: [1, 4, 8] },
    {
      say: 'Now the pattern is hidden. Tap the three squares that were lit: top middle, centre and bottom right.',
      apply: { 1: mq(''), 4: mq(''), 8: mq('') },
      taps: { list: [1, 4, 8].map((c, k) => ({ cell: c, set: { [c]: mq('pick'), 9: { v: `Check (${k + 1}/3)`, tone: 'action' } } })), ok: 'Chosen squares are marked (blue) and the Check counter goes up. Tap one again to remove it, or press Clear to start over.' },
    },
    { say: 'All three squares are chosen. Check compares them with the pattern.', tap: { cell: 9, set: { 1: mq('ok'), 4: mq('ok'), 8: mq('ok'), 9: { v: 'Perfect match!', tone: 'ok' } }, ok: 'Right squares turn green and the button says Perfect match!' } },
    { say: 'You must match the pattern exactly: every square, and no extra ones. When you check, any square you chose by mistake turns red and the ones you missed show in green. The countdown covers the recall.' },
  ],
}

// ---- N-Back single (Memory Match): is this symbol the same as the one before? ----
const nback = {
  slug: 'memoryprevioussingle',
  title: 'N-Back',
  board: { kind: 'quiz', rows: 2, cols: 1, timer: '0:20', caption: 'Remember this one', mono: true, prompt: '●', cells: [opt('SAME'), opt('DIFFERENT')] },
  steps: [
    { say: 'Symbols appear one at a time. The first one is only to remember, for about two seconds. After that, for each new symbol say whether it is the SAME as the one just before it, or DIFFERENT. A countdown runs.', focus: [] },
    { prompt: '▲', caption: 'Same as the one before?', say: 'A triangle after a circle: different. Tap DIFFERENT.', tap: { cell: 1, set: { 0: { tone: 'dim' }, 1: { tone: 'right' } }, ok: 'You get a tick or a cross after every answer, then the next symbol appears.' } },
    { prompt: '▲', apply: { 0: { tone: '' }, 1: { tone: '' } }, say: 'Another triangle: the same as the one before. Tap SAME.', tap: { cell: 0, set: { 0: { tone: 'right' }, 1: { tone: 'dim' } } } },
    { say: 'Always compare with the symbol just before, not with the first one. The sequence never changes. A symbol you do not answer counts as wrong, and you pass with at least 60 percent right.' },
  ],
}

// ---- Percentage, Division, Subtraction: one question, type the number, Submit (no hint button on these screens) ----
const typedSum = (slug, title, caption, prompt, mono, typed, working, extra) => ({
  slug,
  title,
  board: { kind: 'quiz', rows: 2, cols: 1, timer: '0:25', caption, mono, prompt, cells: [{ v: '', tone: 'field', hint: 'Your answer...' }, opt('Submit', 'action')] },
  steps: [
    { say: `${title} shows one question. Work it out in your head, type the answer and press Submit. The bar at the top is a countdown.`, focus: [0] },
    { say: `${working} Tap the box and type ${typed}.`, tap: { cell: 0, set: { 0: { v: typed, tone: 'typed' } }, ok: 'On a phone this opens the number keyboard.', pointer: `Tap the answer box to type ${typed}` } },
    { say: 'The answer is typed in. Submit sends it in to be checked.', tap: { cell: 1, set: { 0: { tone: 'right' }, 1: { v: 'Correct!', tone: 'right' } }, ok: 'The answer turns green and gets a tick.' } },
    { say: `If you are wrong, or the countdown ends first, the screen shows "Answer:" and the right number. ${extra}` },
  ],
})
const percentage = typedSum('percentage', 'Percentage', 'Percentage', 'What is 25% of 80?', false, '20', '25% is a quarter, and a quarter of 80 is 20.', 'Some answers have a decimal point, such as 7.5: type it with the point.')
const division = typedSum('division', 'Division', 'Division', '56 \u00f7 7 = ?', true, '8', 'Ask what times 7 makes 56: 7 \u00d7 8 = 56.', 'Division puzzles come out even, so the answer is a whole number.')
const subtraction = typedSum('subtraction', 'Subtraction', 'Subtraction', '90 - 35 = ?', true, '55', 'Take 35 away from 90: 90 - 30 = 60, then 60 - 5 = 55.', 'Take the numbers away from the first one, left to right.')

export const TUTORIALS = { percentage, division, subtraction, trivia, mathexpression: mathExpression, numbersequence: numberSequence, anagram, synonymgrouping: synonyms, realorai: realOrAi, memorysquares: memorySquares, memoryprevioussingle: nback, conduit, letterballoons: letterBalloons, codecracker: codeCracker, contextswitch: contextSwitch, riddles, disctower: discTower, tubetint: tubeTint, tilemerge: tileMerge, safesweep: safeSweep, pixellogic: pixelLogic, piecepack: piecePack, crateshift: crateShift, lightflip: lightFlip, cagemath: cageMath, signgrid: signGrid, wordhive: wordHive, linkup, trail, sudoku, binarygrid: binaryGrid, crowns, slidetiles: slideTiles, wordguess: wordGuess, wordladder: wordLadder, flowpuzzle: flowPuzzle }
Object.assign(TUTORIALS, MATHGEO_TUTORIALS) // phone ports (mathgeo)

// Phone memory games (Memory Pairs, Image Vortex): phoneMemoryTutorials.js
Object.assign(TUTORIALS, PHONE_MEMORY_TUTORIALS)

// ---- Pointer labels: the name of the one lit control, for tap steps where the label made from the board ("Tap RED", "Press Enter",
// "Tap row 2, column 3") would not say what to press. { slug: { stepIndex: 'label for every tap' | ['label for tap 1', 'label for tap 2', ...] } }.
// Written to read the same as the step text. See tutorialLogic.js (pointerLabel).
const POINTERS = {
  lightflip: { 1: 'Tap the top-left light', 2: 'Tap the bottom-right light' },
  cagemath: { 2: 'Tap the top-right cell', 3: 'Tap the bottom-left cell', 4: 'Tap the centre cell', 5: 'Tap the left cell of the middle row', 6: 'Tap the top-left cell', 7: 'Tap the middle-right cell' },
  signgrid: { 2: 'Tap the top-right cell', 3: 'Tap the middle-right cell', 4: 'Tap the middle-left cell', 5: 'Tap the top-left cell', 6: 'Tap the bottom-left cell' },
  trail: {
    2: ['Tap dot 1', 'Tap the square to its right', 'Tap the square to its right'],
    3: ['Tap the square below', 'Tap dot 2, to the left'],
    4: ['Tap the square to the left', 'Tap the square below', 'Tap the square to the right', 'Tap dot 3, to the right'],
  },
  crowns: Object.fromEntries([2, 3, 4, 5].map((i) => [i, ['Tap once for an X', 'Tap again for a crown']])),
  wordladder: { 1: 'Tap the lit square: L becomes R', 2: 'Tap the lit square: C becomes W', 3: 'Tap the lit square: O becomes A', 4: 'Tap the lit square: D becomes M' },
  safesweep: { 3: ['Press Flag mode', 'Tap row 2, column 2'], 4: ['Press Flag mode to turn it off', 'Tap row 1, column 2', 'Tap row 2, column 1'] },
  pixellogic: { 1: 'Tap this square', 2: 'Tap this square', 3: 'Tap this square', 4: 'Tap this square' },
  piecepack: { 2: ['Tap the 3-bar piece', 'Tap the gap in the bottom row'] },
  crateshift: { 1: 'Tap the crate to push it right', 2: 'Tap the crate to push it onto the ring', 3: 'Tap the square below the player', 4: 'Tap the crate to push it onto the ring' },
  conduit: { 2: ['Tap the top-right corner', 'Tap it again'], 3: 'Tap the middle tile', 4: 'Tap the dark lamp, bottom right' },
  riddles: { 2: 'Tap this letter slot' },
  disctower: { 1: ['Tap the left peg', 'Tap the middle peg'], 2: ['Tap the left peg', 'Tap the right peg'], 3: ['Tap the middle peg', 'Tap the right peg'] },
  tubetint: { 1: ['Tap the left tube', 'Tap the empty tube on the right'], 2: ['Tap the middle tube', 'Tap the left tube'], 3: ['Tap the middle tube', 'Tap the right tube'] },
  memorysquares: { 1: ['Tap the top middle square', 'Tap the centre square', 'Tap the bottom right square'] },
  flowpuzzle: {
    1: ['Tap the square right of dot A', 'Tap the top-right square', 'Tap the square below it'],
    2: ['Tap the square below dot B', 'Tap the bottom-middle square'],
  },
}
for (const [slug, steps] of Object.entries(POINTERS)) {
  for (const [i, label] of Object.entries(steps)) TUTORIALS[slug].steps[Number(i)].pointer = label
}

export { CONDUIT_START, PIPE, LB_WORD, CC_SECRET, CC_GUESSES, CC_SYMBOLS, TT_STEPS, RD_ANSWER, PX_SOL, TRAIL_PATH, SUDOKU_GIVENS, BIN_GIVENS, REGIONS, WG_GUESSES, WG_ANSWER, LADDER, wgFeedback }

export function getTutorial(slug) {
  return TUTORIALS[String(slug || '').toLowerCase()] || null
}
