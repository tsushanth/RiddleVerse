// How-to-play tutorials for the phone-game ports (format: components/tutorial/README.md). Merged into TUTORIALS by
// tutorialData.js; the slugs are also listed in tutorialMap.js TUTORIAL_SLUGS.

const g = (v) => ({ v, tone: 'typed' })
const slot = () => ({ v: '', tone: 'slot' })
const key = (v) => ({ v, tone: 'key' })

// Sample equation 3 + 4 = 7 with the 4 hidden; pool 2, 4, 5, 6, 9.
export const MC_POOL = ['2', '4', '5', '6', '9']
export const MC_ROW = ['3', '+', '', '=', '7']
const mathcrossword = {
  slug: 'mathcrossword',
  title: 'Math Crossword',
  board: {
    kind: 'plain', rows: 2, cols: 5, extra: 1,
    cells: [...MC_ROW.map((v) => (v ? g(v) : slot())), ...MC_POOL.map(key), { v: 'Check', tone: 'action' }],
  },
  steps: [
    { say: 'Math Crossword is a grid of equations that cross each other, read left to right and top to bottom. Some numbers and operators are missing. Fill every empty cell so that every equation is true. A countdown runs.', focus: [0, 1, 2, 3, 4] },
    { say: 'This equation reads 3 + ? = 7. Tap the empty cell to choose what goes in it.', tap: { cell: 2, set: { 2: { v: '', tone: 'sel' } }, ok: 'The chosen cell is highlighted and the pool below shows the numbers you can use.', pointer: 'Tap the empty cell' } },
    { say: 'The pool holds the missing values plus some that fit nowhere. 3 + 4 = 7, so tap 4.', tap: { cell: 6, set: { 2: { v: '4', tone: 'typed' }, 6: { v: '', tone: 'gap' } }, ok: 'The 4 moves into the cell. Each pool tile can be used once; Clear sends a value back.' } },
    { say: 'Every cell is filled. Check tests every equation.', tap: { cell: 10, set: { 0: { tone: 'ok' }, 1: { tone: 'ok' }, 2: { tone: 'ok' }, 3: { tone: 'ok' }, 4: { tone: 'ok' }, 10: { v: 'Solved!', tone: 'ok' } }, ok: 'All equations are true: the puzzle is solved.' } },
    { say: 'In a real puzzle one cell often belongs to two equations, so it must fit both. When Check finds a wrong equation it outlines its cells in red: change them and check again. Any filling that makes every equation true counts.' },
  ],
}

// Sample word: "cheerful" (positive).
export const CN_WORD = 'cheerful'
const connotationwords = {
  slug: 'connotationwords',
  title: 'Word Connotations',
  board: { kind: 'quiz', rows: 2, cols: 1, timer: '1:00', caption: 'Topic: Emotions', prompt: CN_WORD, cells: [{ v: 'Negative (swipe left)', tone: '' }, { v: 'Positive (swipe right)', tone: '' }] },
  steps: [
    { say: 'Word Connotations shows a topic and one word at a time. Decide whether the word has a negative or a positive feel, and sort it before the countdown ends.', focus: [] },
    { say: '"Cheerful" sounds good, so it is positive. Swipe the word right, or tap Positive.', tap: { cell: 1, set: { 0: { tone: 'dim' }, 1: { tone: 'right' } }, ok: 'Right: the card turns green and the next word comes up.' } },
    { say: 'A wrong choice turns the card red and says which side was right. You can also use the left and right arrow keys. Sort at least three quarters of the words correctly to win the round.' },
  ],
}

// Geography: the continent picker as on the real screen (two rows: North America, Europe, Asia / South America, Africa, Oceania).
export const GEO_CONTINENTS = ['North America', 'Europe', 'Asia', 'South America', 'Africa', 'Oceania']
const continentBoard = (caption, prompt) => ({ kind: 'quiz', rows: 2, cols: 3, timer: '4:00', caption, prompt, cells: GEO_CONTINENTS.map((v) => ({ v, tone: '' })) })
const pickEurope = (ok) => ({
  cell: 1,
  set: Object.fromEntries(GEO_CONTINENTS.map((_, i) => [i, { tone: i === 1 ? 'right' : 'dim' }])),
  ok,
  pointer: 'Tap Europe',
})

const geographycities = {
  slug: 'geographycities',
  title: 'City Geography',
  board: continentBoard('Question 1 of 8', 'Paris'),
  steps: [
    { say: 'City Geography names a city and asks where it is. First choose the continent it is in. A countdown runs for the whole round.', focus: [] },
    { say: 'Paris is in Europe. Tap Europe.', tap: pickEurope('Correct continent: +25 points. The map of Europe opens, divided into a grid of 6 rows and 8 columns.') },
    { say: 'Now tap the grid square that holds the city. The right square scores 50 points, a square next to it 45, two squares away 35, and less the further away you tap. Hint marks two squares beside the right one.' },
    { say: 'A wrong continent scores nothing and the next city comes up. After each city the right square and the city itself are shown. Score at least 60% of the maximum (75 points a city) to win the round.' },
  ],
}

const geographycountries = {
  slug: 'geographycountries',
  title: 'Country Geography',
  board: continentBoard('Question 1 of 8', 'France'),
  steps: [
    { say: 'Country Geography names a country and asks where it is. First choose the continent it is in. A countdown runs for the whole round.', focus: [] },
    { say: 'France is in Europe. Tap Europe.', tap: pickEurope('Correct continent: +25 points. The map of Europe opens, divided into a grid of 6 rows and 8 columns.') },
    { say: 'Now select every grid square the country covers, then press Submit. Tap a square again to take it back, or Clear to start over. Show hints marks the area around the country.' },
    { say: 'Selecting exactly its squares scores 50 points; most of them, or squares right beside them, still score well. Selecting far more squares than the country covers scores little. Score at least 60% of the maximum (75 points a country) to win the round.' },
  ],
}

export const MATHGEO_TUTORIALS = { mathcrossword, connotationwords, geographycities, geographycountries }
