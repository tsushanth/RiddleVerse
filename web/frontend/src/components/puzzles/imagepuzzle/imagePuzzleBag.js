// Shuffle bag over the image puzzle pool (one entry per distinct picture, backend /api/image-puzzles): every picture of a
// difficulty comes up once, in a random order kept on this device, before any repeats. When the bag is used up it is
// shuffled again, never starting with the picture just played. A pool of a different size starts a new bag.

export const bagKey = (difficulty) => `rv_imgbag_${difficulty}`

export function shuffled(count, rand = Math.random) {
  const order = Array.from({ length: count }, (_, i) => i)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

function readBag(storage, key) {
  try {
    const bag = JSON.parse(storage.getItem(key) || 'null')
    if (bag && Number.isInteger(bag.count) && Array.isArray(bag.order) && Number.isInteger(bag.cursor)) return bag
  } catch { /* unreadable: start a new bag */ }
  return null
}

/** The pool index to play next for this difficulty (null when the pool is empty). Advances and saves the bag. */
export function nextPoolIndex(storage, difficulty, count, rand = Math.random) {
  return nextBagIndex(storage, bagKey(difficulty), count, rand)
}

/** The same shuffle bag under any storage key (the other games' pools: puzzles/pool/poolSource.js). */
export function nextBagIndex(storage, key, count, rand = Math.random) {
  if (!Number.isInteger(count) || count <= 0) return null
  let bag = readBag(storage, key)
  if (!bag || bag.count !== count || bag.order.length !== count) bag = { count, order: shuffled(count, rand), cursor: 0, last: null }
  if (bag.cursor >= bag.order.length) {
    const order = shuffled(count, rand)
    if (count > 1 && order[0] === bag.last) [order[0], order[1]] = [order[1], order[0]]
    bag = { count, order, cursor: 0, last: bag.last }
  }
  const index = bag.order[bag.cursor]
  bag.cursor += 1
  bag.last = index
  try { storage.setItem(key, JSON.stringify(bag)) } catch { /* storage full or blocked: this visit only */ }
  return index
}
