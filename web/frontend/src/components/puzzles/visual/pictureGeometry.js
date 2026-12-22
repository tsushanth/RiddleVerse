// Where a click lands on a picture, in the picture's own coordinates (percent of its natural width and height), and back.
// Pure functions (no DOM), unit-tested in test/visual/pictureGeometry.test.mjs.
//
// Why: the scene games' targets are stored as percentages of the picture file (the Find Object files are 1024x1024). A
// click must be measured against the part of the <img> box the picture is actually drawn in. With object-fit: contain the
// picture is letterboxed inside its box whenever the box's shape differs from the file's, and measuring against the whole
// box (or forcing the box into a stored, wrong shape: the Find Object rows say 1024x512) puts the click somewhere else on
// the picture than where the cursor was.

/**
 * The rectangle, inside an element box of boxW x boxH, that a picture of naturalW x naturalH is drawn in with
 * object-fit: contain (centred, aspect kept). Offsets are from the box's top-left corner, in the same units as the box.
 */
export function containRect(boxW, boxH, naturalW, naturalH) {
  if (!(boxW > 0 && boxH > 0)) return { x: 0, y: 0, w: 0, h: 0 }
  if (!(naturalW > 0 && naturalH > 0)) return { x: 0, y: 0, w: boxW, h: boxH }
  const scale = Math.min(boxW / naturalW, boxH / naturalH)
  const w = naturalW * scale
  const h = naturalH * scale
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h }
}

/**
 * A click at (clientX, clientY) on an image whose element box is `rect` (getBoundingClientRect: left, top, width, height),
 * as percent of the picture's natural size: { x, y } in 0..100, or null when the click is outside the drawn picture (on a
 * letterbox band or outside the box).
 */
export function clientToImagePercent(clientX, clientY, rect, naturalW, naturalH) {
  if (!rect || !(rect.width > 0 && rect.height > 0)) return null
  const c = containRect(rect.width, rect.height, naturalW, naturalH)
  const px = clientX - rect.left - c.x
  const py = clientY - rect.top - c.y
  const EDGE = 0.5 // half a pixel of slack for rounding at the picture's edge
  if (px < -EDGE || py < -EDGE || px > c.w + EDGE || py > c.h + EDGE) return null
  const pct = (v, size) => Math.min(100, Math.max(0, (v / size) * 100))
  return { x: pct(px, c.w), y: pct(py, c.h) }
}

/**
 * A point given in percent of the picture's natural size, as percent of the element box (for absolutely positioned markers
 * laid over the box). The identity when the box has the picture's shape.
 */
export function imagePercentToBoxPercent(x, y, boxW, boxH, naturalW, naturalH) {
  if (!(boxW > 0 && boxH > 0)) return { x, y }
  const c = containRect(boxW, boxH, naturalW, naturalH)
  return { x: ((c.x + (x / 100) * c.w) / boxW) * 100, y: ((c.y + (y / 100) * c.h) / boxH) * 100 }
}

/**
 * Distance between two points given in percent of a naturalW x naturalH picture, as percent of the picture's longer side
 * (so a radius means the same on screen across and down, whatever the picture's shape).
 */
export function imageDistance(a, b, naturalW = 1, naturalH = 1) {
  const w = naturalW > 0 ? naturalW : 1
  const h = naturalH > 0 ? naturalH : 1
  const long = Math.max(w, h)
  return Math.hypot(((a.x - b.x) * w) / long, ((a.y - b.y) * h) / long)
}
