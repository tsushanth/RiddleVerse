// Real Word Snake puzzles as the daily endpoint serves them (copied from the production `puzzles` table, read only).
// Paths are written as "row,col" pairs to keep the file short; `mk` expands them to the stored {row, col} shape.
const pts = (s) => s.trim().split(/\s+/).map((p) => { const [row, col] = p.split(',').map(Number); return { row, col } })

function mk(puzzleid, difficulty, rows, words) {
  const grid = rows.map((r) => r.split(''))
  const ws = words.map(([word, clue, path]) => ({ word, clue, path: pts(path), color: '#E74C3C', found: false }))
  for (const w of ws) {
    const spelled = w.path.map((p) => grid[p.row][p.col]).join('')
    if (spelled !== w.word) throw new Error(`fixture ${puzzleid}: ${w.word} path spells ${spelled}`)
  }
  return {
    puzzleId: puzzleid,
    puzzleType: 'wordsnake',
    difficulty,
    question: JSON.stringify({ grid, words: ws, gridSize: grid.length, instruction: `Find ${ws.length} hidden words by tracing snake-like paths` }),
    answer: ws.map((w) => w.word).join(','),
    hint: `Look for: ${ws.map((w) => w.clue).join(', ')}`,
    options: [],
  }
}

export const EASY_REAL = [
  mk('0e96d6af-5207-490a-bc11-ac847a5bcd3c', 'easy',
    ['TRETAT', 'RLWTAR', 'EBCDMA', 'TEVERT', 'NAETNS', 'ELRFEC'], [
      ['REVEAL', 'Make visible', '5,2 4,2 3,2 3,1 4,1 5,1'],
      ['MATTER', 'Have weight', '2,4 1,4 1,3 0,3 0,2 0,1'],
      ['CENTER', 'Center upon', '5,5 5,4 4,4 4,3 3,3 3,4'],
      ['ENTER', 'Come or go into', '5,0 4,0 3,0 2,0 1,0'],
      ['START', 'Beginning of anything', '4,5 3,5 2,5 1,5 0,5'],
    ]),
  mk('9a50314d-d0d0-482d-8b5c-b6c3c575bbe1', 'easy',
    ['USSKLF', 'REAKAT', 'CLARTO', 'OLRAPL', 'GERBOR', 'ULRRET'], [
      ['COLLAR', 'Take into custody', '2,0 3,0 3,1 2,1 2,2 2,3'],
      ['ASSURE', 'Make certain of', '1,2 0,2 0,1 0,0 1,0 1,1'],
      ['PORTER', 'Carry luggage or supplies', '3,4 4,4 4,5 5,5 5,4 5,3'],
      ['BARREL', 'Put in barrels', '4,3 3,3 3,2 4,2 4,1 5,1'],
      ['TOTAL', 'Whole amount', '2,4 2,5 1,5 1,4 0,4'],
    ]),
]

export const MEDIUM_REAL = [
  mk('13faa24b-c726-4be4-945b-c925c449f5c4', 'medium',
    ['JXWESTEL', 'TEERXXVS', 'ORTETRAP', 'TSNNMTVE', 'XTIANSFC', 'GLIROIQI', 'RENTATQA', 'XSUCTSOL'], [
      ['STATIONS', '(Roman Catholic Church) a devotion consisting of fourteen...', '7,5 7,4 6,4 6,5 5,5 5,4 4,4 4,5'],
      ['INTRANET', 'Restricted computer network', '5,2 6,2 6,3 5,3 4,3 3,3 2,3 2,4'],
      ['INTEREST', 'Excite the curiosity of', '4,2 3,2 2,2 1,2 1,3 0,3 0,4 0,5'],
      ['SPECIAL', 'Special offering (usually temporary and at a reduced pric...', '1,7 2,7 3,7 4,7 5,7 6,7 7,7'],
      ['TRAVEL', 'Act of going from one place to another', '3,5 2,5 2,6 1,6 0,6 0,7'],
      ['STORE', 'Keep or lay aside for future use', '3,1 3,0 2,0 2,1 1,1'],
    ]),
]
