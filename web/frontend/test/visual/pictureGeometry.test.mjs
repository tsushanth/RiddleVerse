// Click -> picture coordinates for the scene games (Find Object, Find It, Find Differences): pictureGeometry.js.
// The bug these guard: clicks were measured against an <img> box forced to the row's stored 1024x512 shape while the file
// is 1024x1024, and found markers were drawn at the stored point, so the green ring appeared away from the click.
import test from 'node:test'
import assert from 'node:assert/strict'
import { containRect, clientToImagePercent, imagePercentToBoxPercent, imageDistance } from '../../src/components/puzzles/visual/pictureGeometry.js'

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps
const rect = (left, top, width, height) => ({ left, top, width, height })

// [box w, box h, natural w, natural h]: the sizes the game renders at (desktop 1280 and 1920, phone 390) and some letterboxes.
const CASES = [
  [622, 622, 1024, 1024], // desktop, square picture, box fits the picture
  [496, 496, 1024, 1024],
  [308, 308, 1024, 1024], // phone
  [622, 311, 1024, 1024], // the old forced 2:1 box around a square file: letterboxed left and right
  [308, 600, 1024, 1024], // tall box: bands above and below
  [622, 356, 1792, 1024], // Find Differences file in its own shape
  [400, 400, 1792, 1024], // ... in a square box: bands above and below
  [1000, 300, 640, 480],
]

test('containRect: centred, aspect kept, touching the box on the limiting side', () => {
  for (const [bw, bh, nw, nh] of CASES) {
    const c = containRect(bw, bh, nw, nh)
    assert.ok(near(c.w / c.h, nw / nh, 1e-9), `aspect kept for ${bw}x${bh} / ${nw}x${nh}`)
    assert.ok(near(c.w, bw) || near(c.h, bh), 'fills one side')
    assert.ok(c.w <= bw + 1e-9 && c.h <= bh + 1e-9, 'inside the box')
    assert.ok(near(c.x * 2 + c.w, bw) && near(c.y * 2 + c.h, bh), 'centred')
  }
  assert.deepEqual(containRect(622, 311, 1024, 1024), { x: 155.5, y: 0, w: 311, h: 311 })
  assert.deepEqual(containRect(0, 100, 10, 10), { x: 0, y: 0, w: 0, h: 0 }, 'empty box')
  assert.deepEqual(containRect(200, 100, 0, 0), { x: 0, y: 0, w: 200, h: 100 }, 'unknown natural size: the whole box')
})

test('clientToImagePercent: the point under the cursor, in percent of the picture file, at every size and letterbox', () => {
  for (const [bw, bh, nw, nh] of CASES) {
    const r = rect(37, 412, bw, bh)   // a scrolled page: the box is not at the origin
    const c = containRect(bw, bh, nw, nh)
    for (const [px, py] of [[0, 0], [100, 100], [50, 50], [12.5, 87.5], [73, 21]]) {
      const cx = r.left + c.x + (px / 100) * c.w
      const cy = r.top + c.y + (py / 100) * c.h
      const p = clientToImagePercent(cx, cy, r, nw, nh)
      assert.ok(p && near(p.x, px, 1e-6) && near(p.y, py, 1e-6), `${bw}x${bh} ${nw}x${nh}: (${px},${py}) -> ${JSON.stringify(p)}`)
      // and back to a marker position in the box: the marker sits exactly under the click
      const m = imagePercentToBoxPercent(p.x, p.y, bw, bh, nw, nh)
      assert.ok(near(r.left + (m.x / 100) * bw, cx, 1e-6) && near(r.top + (m.y / 100) * bh, cy, 1e-6), 'marker under the cursor')
    }
  }
})

test('clientToImagePercent: clicks on a letterbox band or outside the box are not on the picture', () => {
  const r = rect(100, 50, 622, 311) // square file in a 2:1 box: picture spans x 255.5..566.5
  assert.equal(clientToImagePercent(120, 200, r, 1024, 1024), null, 'left band')
  assert.equal(clientToImagePercent(700, 200, r, 1024, 1024), null, 'right band')
  assert.equal(clientToImagePercent(400, 40, r, 1024, 1024), null, 'above the box')
  assert.deepEqual(clientToImagePercent(411, 205.5, r, 1024, 1024), { x: 50, y: 50 }, 'centre')
  assert.equal(clientToImagePercent(10, 10, rect(0, 0, 0, 0), 1024, 1024), null, 'not laid out yet')
  assert.equal(clientToImagePercent(10, 10, null, 1024, 1024), null)
})

test('the old measurement: percent of a box forced to 2:1 around a square file was off by up to a quarter of the picture', () => {
  // Before the fix the box itself was squashed (no letterbox) so percent-of-box equalled percent-of-file, but the picture
  // was drawn at half height; after it the box has the file's shape. Either way the click maps to the same file point as
  // long as it is measured on the drawn picture, which is what clientToImagePercent does in every case above.
  const r = rect(0, 0, 622, 311)
  const p = clientToImagePercent(155.5 + 311 * 0.25, 311 * 0.5, r, 1024, 1024)
  assert.deepEqual(p, { x: 25, y: 50 })
  const naive = { x: ((155.5 + 311 * 0.25) / 622) * 100, y: 50 } // percent of the whole box
  assert.ok(Math.abs(naive.x - p.x) > 12, `naive x ${naive.x} vs ${p.x}`)
})

test('imageDistance: measured in the picture\'s pixels, as percent of its longer side', () => {
  assert.equal(imageDistance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5)
  assert.equal(imageDistance({ x: 0, y: 0 }, { x: 3, y: 4 }, 1024, 1024), 5)
  assert.equal(imageDistance({ x: 0, y: 0 }, { x: 0, y: 10 }, 1792, 1024), (10 * 1024) / 1792)
  assert.equal(imageDistance({ x: 0, y: 0 }, { x: 10, y: 0 }, 1792, 1024), 10)
})
