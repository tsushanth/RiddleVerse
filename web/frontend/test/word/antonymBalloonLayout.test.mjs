import test from 'node:test'
import assert from 'node:assert/strict'
import {
  layoutBalloons, boxesIntersect, columnsFor, GAP, FLOAT_PX, SELECT_SCALE, PILL_H,
} from '../../src/components/puzzles/antonymBalloonLayout.js'

// The balloon area is the page width less the page padding; check the viewport widths and a little narrower.
const WIDTHS = [360, 390, 768, 1280].flatMap((v) => [v, v - 32, v - 82])
const COUNTS = [2, 4, 6, 8, 10, 12, 16, 20]
const SEEDS = Array.from({ length: 300 }, (_, i) => (i * 2654435761) >>> 0)

// The area a balloon can cover while it floats up and is drawn selected (pill grown to SELECT_SCALE).
function reach(b) {
  const growX = (b.w * (SELECT_SCALE - 1)) / 2
  const growY = (PILL_H * (SELECT_SCALE - 1)) / 2
  return { x: b.x - growX, y: b.y - FLOAT_PX - growY, w: b.w + 2 * growX, h: b.h + FLOAT_PX + growY }
}

test('no two balloon rectangles intersect, for many seeds, counts and widths 360/390/768/1280', () => {
  let layouts = 0
  for (const width of WIDTHS) for (const count of COUNTS) for (const seed of SEEDS) {
    const { boxes, height } = layoutBalloons(count, width, seed)
    assert.equal(boxes.length, count)
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i]
      assert.ok(a.w > 0 && a.h > 0)
      // inside the play area
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= width + 1e-9 && a.y + a.h <= height + 1e-9, `w${width} n${count} s${seed} #${i} outside`)
      for (let j = i + 1; j < boxes.length; j++) {
        assert.ok(!boxesIntersect(a, boxes[j]), `w${width} n${count} s${seed}: #${i} and #${j} overlap`)
      }
    }
    layouts++
  }
  assert.equal(layouts, WIDTHS.length * COUNTS.length * SEEDS.length)
})

test('floating and selected balloons keep at least 2*GAP apart and stay in the area', () => {
  for (const width of WIDTHS) for (const count of [8, 12, 16]) for (const seed of SEEDS.slice(0, 100)) {
    const { boxes, height } = layoutBalloons(count, width, seed)
    const r = boxes.map(reach)
    for (let i = 0; i < r.length; i++) {
      assert.ok(r[i].x >= GAP - 1e-9 && r[i].y >= GAP - 1e-9 && r[i].x + r[i].w <= width - GAP + 1e-9 && r[i].y + r[i].h <= height - GAP + 1e-9)
      for (let j = i + 1; j < r.length; j++) {
        const pad = { x: r[i].x - GAP, y: r[i].y - GAP, w: r[i].w + 2 * GAP, h: r[i].h + 2 * GAP }
        assert.ok(!boxesIntersect(pad, r[j]), `w${width} n${count} s${seed}: #${i} and #${j} closer than ${2 * GAP}px`)
      }
    }
  }
})

test('matching pairs are never stacked: partners (2k, 2k+1) never share area', () => {
  for (const width of [360, 390, 768, 1280]) for (const seed of SEEDS) {
    const { boxes } = layoutBalloons(16, width, seed)
    for (let k = 0; k < 16; k += 2) assert.ok(!boxesIntersect(boxes[k], boxes[k + 1]))
  }
})

test('same seed and width give the same layout; balloons stay readable at 360px', () => {
  assert.deepEqual(layoutBalloons(12, 390, 7), layoutBalloons(12, 390, 7))
  assert.notDeepEqual(layoutBalloons(12, 390, 7).boxes, layoutBalloons(12, 390, 8).boxes)
  assert.equal(columnsFor(16, 278), 3) // 360px phone
  assert.equal(columnsFor(8, 620), 4)
  for (const n of [8, 16]) assert.ok(layoutBalloons(n, 278, 1).boxes.every((b) => b.w >= 70))
})

test('zero balloons and a zero-width area do not throw', () => {
  assert.deepEqual(layoutBalloons(0, 390, 1).boxes, [])
  const z = layoutBalloons(4, 0, 1)
  assert.equal(z.boxes.length, 4)
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.ok(!boxesIntersect(z.boxes[i], z.boxes[j]))
})
