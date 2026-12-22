import test from 'node:test'
import assert from 'node:assert/strict'
import {
  layoutBalloons, boxesIntersect, columnsFor, chooseGrid, fontPxFor, SELECT_SCALE, SIZES, MIN_READABLE_W,
} from '../../src/components/puzzles/antonymBalloonLayout.js'

// The balloon area is the page width less the page padding; check the viewport widths and a little narrower.
const WIDTHS = [360, 390, 768, 1280].flatMap((v) => [v, v - 32, v - 82])
const COUNTS = [2, 4, 6, 8, 10, 12, 16, 20]
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761) >>> 0)
// no limit, then the room above the bottom nav on a 360x740 / 390x844 phone, a short window, and a tiny one
const MAX_HEIGHTS = [0, 355, 316, 459, 411, 240, 120]

// The area a balloon can cover while it floats up and is drawn selected (pill grown to SELECT_SCALE).
function reach(b, size) {
  const growX = (b.w * (SELECT_SCALE - 1)) / 2
  const growY = (size.pillH * (SELECT_SCALE - 1)) / 2
  return { x: b.x - growX, y: b.y - size.float - growY, w: b.w + 2 * growX, h: b.h + size.float + growY }
}

test('no two balloon rectangles intersect, for many seeds, counts, height limits and widths 360/390/768/1280', () => {
  let layouts = 0
  for (const width of WIDTHS) for (const count of COUNTS) for (const maxH of MAX_HEIGHTS) for (const seed of SEEDS.slice(0, 120)) {
    const { boxes, height } = layoutBalloons(count, width, seed, maxH)
    assert.equal(boxes.length, count)
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i]
      assert.ok(a.w > 0 && a.h > 0)
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= width + 1e-9 && a.y + a.h <= height + 1e-9, `w${width} n${count} m${maxH} s${seed} #${i} outside`)
      for (let j = i + 1; j < boxes.length; j++) {
        assert.ok(!boxesIntersect(a, boxes[j]), `w${width} n${count} m${maxH} s${seed}: #${i} and #${j} overlap`)
      }
    }
    layouts++
  }
  assert.equal(layouts, WIDTHS.length * COUNTS.length * MAX_HEIGHTS.length * 120)
})

test('without a height limit: 300 seeds per width and count, no overlaps', () => {
  for (const width of WIDTHS) for (const count of COUNTS) for (const seed of SEEDS) {
    const { boxes } = layoutBalloons(count, width, seed)
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!boxesIntersect(boxes[i], boxes[j]))
  }
})

test('floating and selected balloons keep at least 2*gap apart and stay in the area, every size', () => {
  for (const width of WIDTHS) for (const count of [8, 12, 16]) for (const maxH of MAX_HEIGHTS) for (const seed of SEEDS.slice(0, 60)) {
    const { boxes, height, size } = layoutBalloons(count, width, seed, maxH)
    const g = size.gap
    const r = boxes.map((b) => reach(b, size))
    for (let i = 0; i < r.length; i++) {
      assert.ok(r[i].x >= g - 1e-9 && r[i].y >= g - 1e-9 && r[i].x + r[i].w <= width - g + 1e-9 && r[i].y + r[i].h <= height - g + 1e-9)
      for (let j = i + 1; j < r.length; j++) {
        const pad = { x: r[i].x - g, y: r[i].y - g, w: r[i].w + 2 * g, h: r[i].h + 2 * g }
        assert.ok(!boxesIntersect(pad, r[j]), `w${width} n${count} m${maxH} s${seed}: #${i} and #${j} closer than ${2 * g}px`)
      }
    }
  }
})

test('matching pairs are never stacked: partners (2k, 2k+1) never share area', () => {
  for (const width of [360, 390, 768, 1280]) for (const maxH of MAX_HEIGHTS) for (const seed of SEEDS.slice(0, 100)) {
    const { boxes } = layoutBalloons(16, width, seed, maxH)
    for (let k = 0; k < 16; k += 2) assert.ok(!boxesIntersect(boxes[k], boxes[k + 1]))
  }
})

test('a Hard round (16) fits above the bottom nav on 360x740 and 390x844 with readable balloons', () => {
  // area 278 / 308 px wide; room above the nav 355 / 459 px (area top 299, nav 77.5 px, 8 px margin)
  // 316: a streak badge above the card pushes the area down 40 px on a 360x740 phone
  for (const [width, maxH] of [[278, 316], [278, 339], [278, 355], [308, 419], [308, 459]]) {
    for (const count of [8, 12, 16]) {
      const l = layoutBalloons(count, width, 5, maxH)
      assert.ok(l.height <= maxH, `w${width} n${count}: ${l.height} > ${maxH}`)
      assert.ok(l.boxes.every((b) => b.w >= MIN_READABLE_W), `w${width} n${count}: balloons ${l.boxes[0].w}px wide`)
    }
  }
  // the largest size is kept whenever it fits
  assert.equal(chooseGrid(8, 620, 411).size.name, 'normal')
  assert.equal(chooseGrid(16, 620, 0).size.name, 'normal')
  // nothing fits a tiny window: the shortest layout is used (the page scrolls)
  const tiny = chooseGrid(16, 278, 120)
  assert.equal(tiny.size, SIZES[SIZES.length - 1])
})

test('same seed and width give the same layout; columns and fonts', () => {
  assert.deepEqual(layoutBalloons(12, 390, 7), layoutBalloons(12, 390, 7))
  assert.notDeepEqual(layoutBalloons(12, 390, 7).boxes, layoutBalloons(12, 390, 8).boxes)
  assert.equal(columnsFor(16, 278), 3)
  assert.equal(columnsFor(8, 620), 4)
  assert.equal(fontPxFor('hot', 120), 14)
  assert.ok(fontPxFor('superficial', 77) >= 9 && 'superficial'.length * fontPxFor('superficial', 77) * 0.62 <= 77 - 4)
})

test('zero balloons and a zero-width area do not throw', () => {
  assert.deepEqual(layoutBalloons(0, 390, 1, 300).boxes, [])
  const z = layoutBalloons(4, 0, 1, 300)
  assert.equal(z.boxes.length, 4)
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.ok(!boxesIntersect(z.boxes[i], z.boxes[j]))
})
