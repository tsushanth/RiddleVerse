// Builds src/components/puzzles/mathgeo/geographyMaps.json for City Geography and Country Geography from Natural Earth
// (public domain, naturalearthdata.com), using the phone's latitude/longitude box for each continent:
//   - one map per continent: every country's land inside the box, clipped to it, simplified, in board units
//     (800 wide; height from the box's real proportions at its middle latitude, plotted plate carree like the phone's grid);
//   - each quiz country's correct cells on the phone's 6 x 8 grid, worked out from how much of each cell it covers.
// With --phone it also writes the Android app's answer cells (see phoneAnswers below).
// Run: node scripts/build-geography-maps.mjs <path to ne_50m_admin_0_countries.geojson> [--phone]
// Source: https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_countries.geojson
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BOUNDS, COUNTRIES, CITIES, CONTINENTS, GRID_ROWS, GRID_COLS, cellOf } from '../src/components/puzzles/mathgeo/geographyData.js'
import { parseDrawable, toPicture } from './phonePictureWarp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(here, '../src/components/puzzles/mathgeo/geographyMaps.json')
const input = process.argv[2]
if (!input) { console.error('usage: node scripts/build-geography-maps.mjs <ne_50m_admin_0_countries.geojson>'); process.exit(1) }
const geo = JSON.parse(fs.readFileSync(input, 'utf8'))

const WIDTH = 800
const SIMPLIFY_PX = 0.6 // Douglas-Peucker tolerance in board units
const MIN_RING_PX2 = 1 // smaller rings are dropped, except for the continent's quiz countries
const COVER_MIN = 0.1 // a cell belongs to a country when the country covers at least this share of it
const SAMPLES = 20 // sample points per cell side for the coverage

const byA3 = new Map(geo.features.map((f) => [f.properties.ADM0_A3, f]))
const polygonsOf = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)

// Oceania's box runs past the date line: a ring entirely west of 100 W is moved east by 360 degrees.
function wrapRing(cont, ring) {
  if (cont !== 'OCEANIA') return ring
  return Math.max(...ring.map((p) => p[0])) < -100 ? ring.map(([x, y]) => [x + 360, y]) : ring
}

// Sutherland-Hodgman clip of one ring (lon/lat) against the box.
function clipRing(ring, b) {
  const edges = [
    [(p) => p[0] >= b.west, (a, c) => cutX(a, c, b.west)],
    [(p) => p[0] <= b.east, (a, c) => cutX(a, c, b.east)],
    [(p) => p[1] >= b.south, (a, c) => cutY(a, c, b.south)],
    [(p) => p[1] <= b.north, (a, c) => cutY(a, c, b.north)],
  ]
  let pts = ring
  for (const [inside, cut] of edges) {
    if (!pts.length) break
    const out = []
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i], prev = pts[(i + pts.length - 1) % pts.length]
      if (inside(cur)) { if (!inside(prev)) out.push(cut(prev, cur)); out.push(cur) } else if (inside(prev)) out.push(cut(prev, cur))
    }
    pts = out
  }
  return pts
}
const cutX = (a, c, x) => [x, a[1] + ((c[1] - a[1]) * (x - a[0])) / (c[0] - a[0])]
const cutY = (a, c, y) => [a[0] + ((c[0] - a[0]) * (y - a[1])) / (c[1] - a[1]), y]

function simplify(pts, tol) {
  if (pts.length < 4) return pts
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [s, e] = stack.pop()
    let best = -1, bi = -1
    const [ax, ay] = pts[s], [bx, by] = pts[e]
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len
      if (d > best) { best = d; bi = i }
    }
    if (best > tol) { keep[bi] = 1; stack.push([s, bi], [bi, e]) }
  }
  return pts.filter((_, i) => keep[i])
}
const area = (pts) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
const f1 = (v) => Math.round(v * 10) / 10

function inRing(x, y, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const ringBox = (r) => r.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity])

const out = { source: 'Natural Earth 1:50m Admin 0 Countries (public domain, naturalearthdata.com)', grid: [GRID_ROWS, GRID_COLS], continents: {}, countryCells: {} }

for (const { id: cont } of CONTINENTS) {
  const b = BOUNDS[cont]
  const midLat = ((b.north + b.south) / 2) * (Math.PI / 180)
  const height = Math.round((WIDTH * (b.north - b.south)) / ((b.east - b.west) * Math.cos(midLat)))
  const proj = ([x, y]) => [((x - b.west) / (b.east - b.west)) * WIDTH, ((b.north - y) / (b.north - b.south)) * height]
  const quiz = new Set(COUNTRIES.filter((c) => c.continent === cont).map((c) => c.a3))
  const features = []
  for (const f of geo.features) {
    const a3 = f.properties.ADM0_A3
    let d = ''
    for (const poly of polygonsOf(f)) {
      for (const raw of poly) {
        const ring = wrapRing(cont, raw)
        const [x0, y0, x1, y1] = ringBox(ring)
        if (x1 < b.west || x0 > b.east || y1 < b.south || y0 > b.north) continue
        let pts = clipRing(ring, b).map(proj)
        // GeoJSON rings repeat their first point at the end: drop it (and any other repeated points)
        pts = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return p[0] !== q[0] || p[1] !== q[1] })
        if (pts.length < 3) continue
        pts = simplify(pts, SIMPLIFY_PX) // open ring: first and last points differ, so the chord is not degenerate
        if (pts.length < 3) continue
        if (area(pts) < MIN_RING_PX2 && !quiz.has(a3)) continue
        d += 'M' + pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join('L') + 'Z'
      }
    }
    if (d) features.push({ a3, d })
  }
  out.continents[cont] = { width: WIDTH, height, features }
}

for (const c of COUNTRIES) {
  const b = BOUNDS[c.continent]
  const f = byA3.get(c.a3)
  if (!f) throw new Error(`no Natural Earth feature for ${c.id} (${c.a3})`)
  const rings = polygonsOf(f).flat().map((r) => wrapRing(c.continent, r)).map((r) => ({ r, box: ringBox(r) }))
  const cw = (b.east - b.west) / GRID_COLS, ch = (b.north - b.south) / GRID_ROWS
  const cover = []
  for (let row = 0; row < GRID_ROWS; row++) for (let col = 0; col < GRID_COLS; col++) {
    let hit = 0
    for (let i = 0; i < SAMPLES; i++) for (let j = 0; j < SAMPLES; j++) {
      const x = b.west + (col + (j + 0.5) / SAMPLES) * cw, y = b.north - (row + (i + 0.5) / SAMPLES) * ch
      let inside = false
      for (const { r, box } of rings) if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && inRing(x, y, r)) inside = !inside
      if (inside) hit++
    }
    cover.push({ row, col, frac: hit / (SAMPLES * SAMPLES) })
  }
  let cells = cover.filter((x) => x.frac >= COVER_MIN)
  if (!cells.length) {
    const best = cover.reduce((a, x) => (x.frac > a.frac ? x : a))
    cells = best.frac > 0 ? [best] : [(() => { const [row, col] = cellOf(c.continent, f.properties.LABEL_Y, f.properties.LABEL_X); return { row, col } })()]
  }
  out.countryCells[c.id] = cells.map((x) => [x.row, x.col])
}

fs.writeFileSync(OUT, JSON.stringify(out))
const kb = (fs.statSync(OUT).size / 1024).toFixed(0)
console.log(`wrote ${path.relative(process.cwd(), OUT)} (${kb} KB)`)
for (const [k, v] of Object.entries(out.continents)) console.log(`  ${k}: ${v.width}x${v.height}, ${v.features.length} countries, ${(JSON.stringify(v).length / 1024).toFixed(0)} KB`)

// ---------------------------------------------------------------------------------------------------------------------
// --phone: the Android app's answer cells. The phone draws its own clip-art continent pictures (res/drawable/<continent>.xml),
// which are not on the phone's latitude/longitude boxes and match no world projection. Each picture is georeferenced from
// control points (phoneControlPoints.json, next to this script) with a thin-plate spline (phonePictureWarp.mjs), and every
// cell is worked out against that picture, on the grid the phone lays exactly over the picture. Writes:
//   android/app/src/main/java/com/kreativekoala/riddleverse/GeographyAnswerData.kt   (used by the app; generated, do not edit)
//   android/app/src/test/resources/geography/phone-answer-cells.json                (the same data, read by GeographyAnswerDataTest)
if (process.argv.includes('--phone')) phoneAnswers()

function phoneAnswers() {
  const repo = path.resolve(here, '../../..')
  const drawables = path.join(repo, 'android/app/src/main/res/drawable')
  const KT = path.join(repo, 'android/app/src/main/java/com/kreativekoala/riddleverse/GeographyAnswerData.kt')
  const JSON_OUT = path.join(repo, 'android/app/src/test/resources/geography/phone-answer-cells.json')
  const FILES = { NORTH_AMERICA: 'north_america', SOUTH_AMERICA: 'south_america', EUROPE: 'europe', AFRICA: 'africa', ASIA: 'asia', OCEANIA: 'oceania' }
  const CONTROL = JSON.parse(fs.readFileSync(path.join(here, 'phoneControlPoints.json'), 'utf8'))
  const NOT_ON_PHONE = new Set(['samoa', 'tonga']) // east of 180 degrees, off the Oceania picture
  // Asia's picture runs past 180 degrees (Chukotka): like Oceania, longitudes west of 100 W are read as +360 there.
  const wrapPhone = (cont, ring) => ((cont === 'OCEANIA' || cont === 'ASIA') && Math.max(...ring.map((p) => p[0])) < -100 ? ring.map(([x, y]) => [x + 360, y]) : ring)
  const wrapped = (cont, f) => polygonsOf(f).map((poly) => poly.map((r) => wrapPhone(cont, r)))
  const pictures = {}
  for (const [cont, file] of Object.entries(FILES)) {
    const xml = fs.readFileSync(path.join(drawables, `${file}.xml`), 'utf8')
    const pic = parseDrawable(xml)
    if (!CONTROL[cont] || CONTROL[cont].length < 8) throw new Error(`${cont}: needs at least 8 control points in phoneControlPoints.json`)
    pictures[cont] = {
      drawable: `${file}.xml`, sha256: crypto.createHash('sha256').update(xml).digest('hex'), width: pic.width, height: pic.height,
      warp: { width: pic.width, height: pic.height, points: CONTROL[cont].map(({ lon, lat, x, y }) => ({ lon, lat, x, y })) },
    }
  }
  const at = (cont, lon, lat) => {
    const [fx, fy] = toPicture(pictures[cont].warp, lon, lat)
    const clamp = (v, n) => Math.min(n - 1, Math.max(0, Math.floor(v * n)))
    return [clamp(fy, GRID_ROWS), clamp(fx, GRID_COLS)]
  }
  const cities = {}
  for (const c of CITIES) cities[c.id] = at(c.continent, c.lon, c.lat)
  const countries = {}
  for (const c of COUNTRIES) {
    if (NOT_ON_PHONE.has(c.id)) continue
    const warp = pictures[c.continent].warp
    const f = byA3.get(c.a3)
    // rings in picture fractions (0..1); coverage sampled on the picture's own grid
    const rings = wrapped(c.continent, f).flat().map((r) => r.map(([lon, lat]) => toPicture(warp, lon, lat))).map((r) => ({ r, box: ringBox(r) }))
    const cover = []
    for (let row = 0; row < GRID_ROWS; row++) for (let col = 0; col < GRID_COLS; col++) {
      let hit = 0
      for (let i = 0; i < SAMPLES; i++) for (let j = 0; j < SAMPLES; j++) {
        const x = (col + (j + 0.5) / SAMPLES) / GRID_COLS, y = (row + (i + 0.5) / SAMPLES) / GRID_ROWS
        let inside = false
        for (const { r, box } of rings) if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && inRing(x, y, r)) inside = !inside
        if (inside) hit++
      }
      cover.push({ row, col, frac: hit / (SAMPLES * SAMPLES) })
    }
    let cells = cover.filter((x) => x.frac >= COVER_MIN)
    if (!cells.length) {
      const best = cover.reduce((a, x) => (x.frac > a.frac ? x : a))
      cells = best.frac > 0 ? [best] : [(() => { const [row, col] = at(c.continent, f.properties.LABEL_X, f.properties.LABEL_Y); return { row, col } })()]
    }
    countries[c.id] = cells.map((x) => [x.row, x.col])
  }
  const data = { source: out.source, generator: 'web/frontend/scripts/build-geography-maps.mjs --phone', grid: [GRID_ROWS, GRID_COLS], pictures: Object.fromEntries(Object.entries(pictures).map(([k, p]) => [k, { drawable: p.drawable, sha256: p.sha256, width: p.width, height: p.height, controlPoints: p.warp.points.length }])), cities, countries }
  fs.mkdirSync(path.dirname(JSON_OUT), { recursive: true })
  fs.writeFileSync(JSON_OUT, JSON.stringify(data, null, 1) + '\n')
  const cell = ([r, c]) => `GridCell(${r}, ${c})`
  const kt = `// GENERATED by web/frontend/scripts/build-geography-maps.mjs --phone. Do not edit by hand: rerun the script.
// Answer cells for City Geography and Country Geography on each continent picture's 6 x 8 grid, worked out from
// Natural Earth (public domain) through each picture's control-point warp. GeographyAnswerDataTest checks this file against
// src/test/resources/geography/phone-answer-cells.json, written by the same run.
package com.kreativekoala.riddleverse

internal object GeographyAnswerData {
    /** Width / height of each continent picture (its drawable's viewport); the grid is laid over exactly this area. */
    fun pictureAspect(continent: Continent): Float = when (continent) {
${Object.entries(pictures).map(([k, p]) => `        Continent.${k} -> ${p.width}f / ${p.height}f`).join('\n')}
    }

    val cityCells: Map<String, GridCell> = mapOf(
${Object.entries(cities).map(([id, c]) => `        "${id}" to ${cell(c)},`).join('\n')}
    )

    val countryCells: Map<String, List<GridCell>> = mapOf(
${Object.entries(countries).map(([id, cs]) => `        "${id}" to listOf(${cs.map(cell).join(', ')}),`).join('\n')}
    )
}
`
  fs.writeFileSync(KT, kt)
  console.log(`wrote ${path.relative(repo, KT)} and ${path.relative(repo, JSON_OUT)}: ${Object.keys(cities).length} cities, ${Object.keys(countries).length} countries`)
}
