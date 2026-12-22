// City Geography and Country Geography (phone ports, mathgeo): data, maps, grid cells from real coordinates, scoring.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { seeded } from '../../src/components/puzzles/mathgeo/rng.js'
import { CITIES, COUNTRIES, CONTINENTS, BOUNDS, GRID_ROWS, GRID_COLS, cellOf, mapLon } from '../../src/components/puzzles/mathgeo/geographyData.js'
import * as G from '../../src/components/puzzles/mathgeo/geographyLogic.js'
import { MATHGEO_TUTORIALS, GEO_CONTINENTS } from '../../src/components/puzzles/mathgeo/tutorials.js'
import { validateTutorial } from '../../src/components/tutorial/tutorialLogic.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const MAPS = JSON.parse(fs.readFileSync(path.resolve(here, '../../src/components/puzzles/mathgeo/geographyMaps.json'), 'utf8'))
const inGrid = ([r, c]) => Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < GRID_ROWS && c >= 0 && c < GRID_COLS
const city = (id) => CITIES.find((c) => c.id === id)
const cell = (id) => G.cityCell(city(id))

test('the phone data: 50 cities and 105 countries, every one on a known continent and inside its box', () => {
  assert.equal(CITIES.length, 50)
  assert.equal(COUNTRIES.length, 105)
  const ids = new Set(CONTINENTS.map((c) => c.id))
  for (const c of CITIES) {
    assert.ok(ids.has(c.continent), c.id)
    const b = BOUNDS[c.continent]
    const lon = mapLon(c.continent, c.lon)
    assert.ok(c.lat <= b.north && c.lat >= b.south && lon >= b.west && lon <= b.east, `${c.id} inside the ${c.continent} box`)
  }
  assert.equal(new Set(COUNTRIES.map((c) => c.a3)).size, 105, 'one map feature per country')
  assert.equal(new Set(CITIES.map((c) => c.id)).size, 50)
  assert.equal(new Set(COUNTRIES.map((c) => c.id)).size, 105)
})

test('maps: every continent has its land drawn, and every quiz country is drawn on its own continent', () => {
  for (const { id } of CONTINENTS) {
    const m = MAPS.continents[id]
    assert.ok(m && m.width === 800 && m.height > 300, id)
    assert.ok(m.features.length >= 10, `${id}: ${m.features.length} countries drawn`)
    for (const f of m.features) assert.match(f.d, /^M[\d.,LMZ-]+$/, `${id} ${f.a3}: plain path data`)
  }
  for (const c of COUNTRIES) assert.ok(MAPS.continents[c.continent].features.some((f) => f.a3 === c.a3), `${c.id} drawn on ${c.continent}`)
  assert.match(MAPS.source, /Natural Earth/)
})

test('city cells come from the coordinates: the phone grid errors are gone', () => {
  for (const c of CITIES) assert.ok(inGrid(cell(c.id)), c.id)
  // Phone grid had Amsterdam south of Paris, Stockholm south of Berlin, Prague south of Vienna.
  assert.ok(cell('amsterdam')[0] <= cell('paris')[0], 'Amsterdam is not south of Paris')
  assert.ok(cell('stockholm')[0] < cell('berlin')[0], 'Stockholm is north of Berlin')
  assert.ok(cell('prague')[0] <= cell('vienna')[0], 'Prague is not south of Vienna')
  assert.ok(cell('madrid')[1] < cell('rome')[1] && cell('rome')[1] < cell('athens')[1], 'Madrid, Rome, Athens run west to east')
  assert.ok(cell('cape_town')[0] > cell('nairobi')[0] && cell('nairobi')[0] > cell('cairo')[0], 'Cairo, Nairobi, Cape Town run north to south')
  assert.ok(cell('vancouver')[1] < cell('chicago')[1] && cell('chicago')[1] < cell('new_york')[1], 'Vancouver, Chicago, New York run west to east')
  assert.ok(cell('sydney')[1] > cell('melbourne')[1] || cell('sydney')[0] < cell('melbourne')[0], 'Sydney is north-east of Melbourne')
  assert.deepEqual(cellOf('EUROPE', 71, -25), [0, 0])
  assert.deepEqual(cellOf('EUROPE', 35, 40), [5, 7], 'edges clamp into the grid')
})

test("country cells: every country has cells on the grid, and each city lies in (or right beside) its country's cells", () => {
  for (const c of COUNTRIES) {
    const cells = MAPS.countryCells[c.id]
    assert.ok(Array.isArray(cells) && cells.length >= 1, c.id)
    for (const x of cells) assert.ok(inGrid(x), `${c.id} ${x}`)
    assert.equal(new Set(cells.map(String)).size, cells.length, `${c.id}: no repeated cell`)
  }
  let exact = 0, checked = 0
  for (const ct of CITIES) {
    const k = COUNTRIES.find((x) => x.name === ct.country && x.continent === ct.continent)
    if (!k) continue
    checked++
    const at = G.cityCell(ct)
    const d = Math.min(...MAPS.countryCells[k.id].map(([r, c]) => Math.abs(r - at[0]) + Math.abs(c - at[1])))
    assert.ok(d <= 1, `${ct.name} is ${d} cells from ${k.name}`)
    if (d === 0) exact++
  }
  assert.ok(checked >= 45 && exact / checked >= 0.85, `${exact} of ${checked} cities inside their country's cells`)
  // Big countries cover several cells, small ones one; Samoa and Tonga (past the date line) are on the Oceania map's east side.
  assert.ok(MAPS.countryCells.brazil.length >= 10 && MAPS.countryCells.singapore.length === 1)
  for (const id of ['samoa', 'tonga', 'fiji']) assert.ok(MAPS.countryCells[id].every(([, c]) => c >= 6), id)
})

test('levels: the phone question counts (8, 12, 15) at 30 s each; Expert and Master keep 15 with less time', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((l) => G.levelOf(l).questions), [8, 12, 15, 15, 15])
  assert.deepEqual([1, 2, 3, 4, 5].map((l) => G.levelOf(l).secondsEach), [30, 30, 30, 25, 20])
  assert.equal(G.levelOf('medium').questions, 12)
  for (let s = 0; s < 200; s++) {
    for (const kind of ['cities', 'countries']) {
      const q = G.pickQuestions(kind, 15, seeded(s))
      assert.equal(q.length, 15)
      assert.equal(new Set(q.map((x) => x.id)).size, 15, 'no place twice in a round')
    }
  }
})

test('city scoring: the phone table by cells away; hints sit beside the right cell, never on it', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 9].map((d) => G.scoreCity([0, 0], [Math.min(d, 5), Math.max(0, d - 5)]).score), [50, 45, 35, 25, 20, 15, 10, 5, 5])
  assert.equal(G.scoreCity([2, 3], [2, 3]).isCorrect, true)
  assert.equal(G.scoreCity([2, 3], [2, 4]).accuracy, 'Excellent!')
  for (let s = 0; s < 100; s++) {
    const h = G.cityHintCells([0, 7], seeded(s))
    assert.equal(h.length, 2)
    for (const x of h) { assert.ok(inGrid(x)); assert.equal(Math.abs(x[0]) + Math.abs(x[1] - 7), 1) }
  }
  assert.equal(G.nearbyCells([0, 0]).length, 4)
  assert.equal(G.nearbyCells([3, 3]).length, 9)
  assert.equal(G.geographicHint(city('paris'), 'Europe'), 'the capital of France')
  assert.equal(G.geographicHint(city('sydney'), 'Oceania'), "on Australia's eastern coast")
})

test('country scoring: perfect 50, close selections still score, a wrong cell no longer scores 45, select-all is capped', () => {
  const four = [[2, 2], [2, 3], [3, 2], [3, 3]]
  assert.equal(G.scoreCountry(four, four).score, 50)
  assert.equal(G.scoreCountry(four, four).isCorrect, true)
  assert.equal(G.scoreCountry(four, [[2, 2], [2, 3], [3, 2]]).score, 45, 'three of four')
  assert.ok(G.scoreCountry(four, [[1, 2]]).score >= 20, 'right beside it')
  assert.equal(G.scoreCountry(four, [[5, 7]]).score, 5, 'far away')
  // Phone bug: for a one-cell country (0.7 * 1 rounds down to 0) any selection at all scored 45.
  assert.equal(G.scoreCountry([[1, 1]], [[1, 1]]).score, 50)
  assert.ok(G.scoreCountry([[1, 1]], [[5, 6]]).score <= 10)
  assert.ok(G.scoreCountry([[1, 1]], [[1, 2]]).score < 45)
  // Selecting the whole grid used to score 45 for any country.
  const all = []
  for (let r = 0; r < GRID_ROWS; r++) for (let c = 0; c < GRID_COLS; c++) all.push([r, c])
  assert.ok(G.scoreCountry(four, all).score <= 15)
  assert.ok(G.scoreCountry(MAPS.countryCells.brazil, all).score <= 15)
  assert.equal(G.expandedArea([[0, 0]]).length, 4)
  assert.ok(G.expandedArea(four).length === 16)
})

test('round result: 25 for the continent + up to 50 for the placement, won at 60% of 75 a question', () => {
  assert.equal(G.CONTINENT_POINTS + 50, G.MAX_PER_QUESTION)
  assert.equal(G.passed(360, 8), true, '360 / 600 = 60%')
  assert.equal(G.passed(359, 8), false)
  assert.equal(G.finalPercent(450, 8), 75)
})

test('geography tutorials are valid and use the real picker order', () => {
  assert.deepEqual(GEO_CONTINENTS, ['North America', 'Europe', 'Asia', 'South America', 'Africa', 'Oceania'])
  for (const slug of ['geographycities', 'geographycountries']) {
    const t = MATHGEO_TUTORIALS[slug]
    assert.equal(t.slug, slug)
    assert.deepEqual(validateTutorial(t), [], slug)
    assert.equal(t.board.cells[t.steps[1].tap.cell].v, 'Europe')
  }
})

test('phone answer cells (android): every city cell follows from the control points, and every picture has enough of them', async () => {
  const { parseDrawable, toPicture } = await import('../../scripts/phonePictureWarp.mjs')
  const repo = path.resolve(here, '../../../..')
  const phone = JSON.parse(fs.readFileSync(path.join(repo, 'android/app/src/test/resources/geography/phone-answer-cells.json'), 'utf8'))
  const control = JSON.parse(fs.readFileSync(path.resolve(here, '../../scripts/phoneControlPoints.json'), 'utf8'))
  for (const { id } of CONTINENTS) {
    const p = phone.pictures[id]
    const pic = parseDrawable(fs.readFileSync(path.join(repo, 'android/app/src/main/res/drawable', p.drawable), 'utf8'))
    assert.equal(pic.width, p.width, `${id} width`)
    assert.ok(control[id].length >= 8, `${id}: ${control[id].length} control points`)
    for (const q of control[id]) assert.ok(q.x >= 0 && q.x <= pic.width && q.y >= 0 && q.y <= pic.height, `${id} ${q.name} inside the picture`)
    const warp = { width: pic.width, height: pic.height, points: control[id] }
    // the warp passes through each control point
    for (const q of control[id]) { const [fx, fy] = toPicture(warp, q.lon, q.lat); assert.ok(Math.abs(fx * pic.width - q.x) < 0.01 && Math.abs(fy * pic.height - q.y) < 0.01, q.name) }
    for (const c of CITIES.filter((x) => x.continent === id)) {
      const [fx, fy] = toPicture(warp, c.lon, c.lat)
      const cell = [Math.min(GRID_ROWS - 1, Math.max(0, Math.floor(fy * GRID_ROWS))), Math.min(GRID_COLS - 1, Math.max(0, Math.floor(fx * GRID_COLS)))]
      assert.deepEqual(phone.cities[c.id], cell, c.id)
    }
  }
  assert.equal(Object.keys(phone.countries).length, 103)
  assert.ok(!('samoa' in phone.countries) && !('tonga' in phone.countries), 'off the Oceania picture')
  // the reported phone mistakes
  assert.ok(phone.cities.amsterdam[0] <= phone.cities.paris[0] && phone.cities.stockholm[0] < phone.cities.berlin[0] && phone.cities.prague[0] <= phone.cities.vienna[0])
})
