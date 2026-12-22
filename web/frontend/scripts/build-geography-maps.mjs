// Builds src/components/puzzles/mathgeo/geographyMaps.json for City Geography and Country Geography from Natural Earth
// (public domain, naturalearthdata.com), using the phone's latitude/longitude box for each continent:
//   - one map per continent: every country's land inside the box, clipped to it, simplified, in board units
//     (800 wide; height from the box's real proportions at its middle latitude, plotted plate carree like the phone's grid);
//   - each quiz country's correct cells on the phone's 6 x 8 grid, worked out from how much of each cell it covers.
// Run: node scripts/build-geography-maps.mjs <path to ne_50m_admin_0_countries.geojson>
// Source: https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_countries.geojson
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BOUNDS, COUNTRIES, CONTINENTS, GRID_ROWS, GRID_COLS, cellOf } from '../src/components/puzzles/mathgeo/geographyData.js'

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
