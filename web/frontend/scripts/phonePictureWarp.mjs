// Phone continent pictures (android/app/src/main/res/drawable/<continent>.xml) are clip-art with no coordinates and match no
// world projection well enough. Each is georeferenced from control points (phoneControlPoints.json: clear coastal features,
// their real lon/lat and where the picture draws them), warped with a thin-plate spline. Used by build-geography-maps.mjs --phone.

/** Vector drawable -> { width, height, rings: [[x, y], ...] in viewport units }. Handles M m L l C c Z z (all the files use). */
export function parseDrawable(xml) {
  const num = (re, d) => { const m = xml.match(re); return m ? parseFloat(m[1]) : d }
  const width = num(/android:viewportWidth="([-\d.]+)"/), height = num(/android:viewportHeight="([-\d.]+)"/)
  const g = (xml.match(/<group([^>]*)>/) || ['', ''])[1]
  const ga = (k, d) => { const m = g.match(new RegExp(`android:${k}="([-\\d.]+)"`)); return m ? parseFloat(m[1]) : d }
  const sx = ga('scaleX', 1), sy = ga('scaleY', 1), tx = ga('translateX', 0), ty = ga('translateY', 0)
  const T = ([x, y]) => [x * sx + tx, y * sy + ty]
  const rings = []
  for (const [, d] of xml.matchAll(/android:pathData="([^"]+)"/g)) {
    const toks = d.match(/[MmLlCcZzHhVv]|-?\d*\.?\d+(?:e-?\d+)?/g)
    let i = 0, cmd = '', cur = [0, 0], start = [0, 0], ring = []
    const n = () => parseFloat(toks[i++])
    const flush = () => { if (ring.length > 2) rings.push(ring.map(T)); ring = [] }
    while (i < toks.length) {
      if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++]
      const rel = cmd === cmd.toLowerCase()
      switch (cmd.toLowerCase()) {
        case 'm': { flush(); const x = n(), y = n(); cur = rel ? [cur[0] + x, cur[1] + y] : [x, y]; start = cur; ring.push(cur); cmd = rel ? 'l' : 'L'; break }
        case 'l': { const x = n(), y = n(); cur = rel ? [cur[0] + x, cur[1] + y] : [x, y]; ring.push(cur); break }
        case 'h': { const x = n(); cur = [rel ? cur[0] + x : x, cur[1]]; ring.push(cur); break }
        case 'v': { const y = n(); cur = [cur[0], rel ? cur[1] + y : y]; ring.push(cur); break }
        case 'c': {
          const p = [n(), n(), n(), n(), n(), n()]
          const [c1, c2, e] = rel ? [[cur[0] + p[0], cur[1] + p[1]], [cur[0] + p[2], cur[1] + p[3]], [cur[0] + p[4], cur[1] + p[5]]] : [[p[0], p[1]], [p[2], p[3]], [p[4], p[5]]]
          for (let k = 1; k <= 4; k++) { const t = k / 4, u = 1 - t; ring.push([u * u * u * cur[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * e[0], u * u * u * cur[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * e[1]]) }
          cur = e; break
        }
        case 'z': { flush(); cur = start; break }
        default: i++
      }
    }
    flush()
  }
  return { width, height, rings }
}

/**
 * Picture fraction (0..1, 0..1 from top-left) of a lon/lat point.
 * warp: { width, height, points: [{ lon, lat, x, y }] } (x, y in the drawable's viewport units).
 */
export function toPicture(warp, lon, lat) {
  const t = tpsFor(warp)
  return [t.x(lon, lat) / warp.width, t.y(lon, lat) / warp.height]
}

// Thin-plate spline through the control points (exact at each point, smooth between, linear far away).
const tpsCache = new WeakMap()
function tpsFor(fit) {
  if (!tpsCache.has(fit)) {
    const P = fit.points.map((p) => [p.lon, p.lat])
    tpsCache.set(fit, { x: tps(P, fit.points.map((p) => p.x)), y: tps(P, fit.points.map((p) => p.y)) })
  }
  return tpsCache.get(fit)
}
function tps(P, v) {
  const n = P.length, U = (r2) => (r2 > 0 ? r2 * Math.log(r2) : 0)
  const N = n + 3, A = Array.from({ length: N }, () => new Array(N + 1).fill(0))
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) { const dx = P[i][0] - P[j][0], dy = P[i][1] - P[j][1]; A[i][j] = U(dx * dx + dy * dy) }
    A[i][n] = 1; A[i][n + 1] = P[i][0]; A[i][n + 2] = P[i][1]
    A[n][i] = 1; A[n + 1][i] = P[i][0]; A[n + 2][i] = P[i][1]
    A[i][N] = v[i]
  }
  // Gaussian elimination with partial pivoting
  for (let c = 0; c < N; c++) {
    let piv = c
    for (let r = c + 1; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r
    ;[A[c], A[piv]] = [A[piv], A[c]]
    for (let r = 0; r < N; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= N; k++) A[r][k] -= f * A[c][k] }
  }
  const w = A.map((row, i) => row[N] / row[i])
  return (x, y) => {
    let s = w[n] + w[n + 1] * x + w[n + 2] * y
    for (let i = 0; i < n; i++) { const dx = x - P[i][0], dy = y - P[i][1]; s += w[i] * U(dx * dx + dy * dy) }
    return s
  }
}

