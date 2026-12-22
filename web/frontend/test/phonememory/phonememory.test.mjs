// Memory Pairs and Image Vortex: the browser generators follow the phone's rules at every site level.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ANIMALS, PAIR_LEVELS, generateSequence, generatePairPuzzle, isValidSequence, passed, pairMemoryScore, timeLimitSeconds, levelOf,
} from '../../src/components/puzzles/phonememory/memoryPairsLogic.js'
import {
  EMOJI_POOL, VORTEX_LEVELS, initialImages, addNewImages, tapImage, levelScore, layoutPositions, picturesAtEnd, vortexLevelOf,
} from '../../src/components/puzzles/phonememory/imageVortexLogic.js'
import { localPhonePuzzle } from '../../src/components/puzzles/phonememory/localPuzzles.js'

function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) }

test('Memory Pairs: levels 1-3 equal the phone generator (easy/medium/hard), and they get harder', () => {
  assert.deepEqual([1, 2, 3].map((l) => [PAIR_LEVELS[l].sequenceLength, PAIR_LEVELS[l].objectsPerScreen, PAIR_LEVELS[l].maxObjectPool]), [[10, 2, 6], [16, 3, 8], [20, 4, 10]])
  for (let l = 2; l <= 5; l++) {
    const a = PAIR_LEVELS[l - 1], b = PAIR_LEVELS[l]
    assert.ok(b.objectsPerScreen >= a.objectsPerScreen && b.sequenceLength >= a.sequenceLength && b.secondsPerScreen <= a.secondsPerScreen, `level ${l}`)
  }
  // every animal number the generator can use has an animal (the phone's live screen only draws 1-6)
  for (const l of [1, 2, 3, 4, 5]) for (let n = 1; n <= PAIR_LEVELS[l].maxObjectPool; n++) assert.ok(ANIMALS[n]?.emoji, `animal ${n}`)
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => ANIMALS[n].emoji), ['🦁', '🦛', '🐘', '🐅', '🦒', '🐵'], 'the phone screen\'s six animals, same numbers')
})

test('Memory Pairs: every generated screen shares exactly one animal with the screen before, and it is the answer', () => {
  for (const l of [1, 2, 3, 4, 5]) {
    for (let seed = 1; seed <= 300; seed++) {
      const { screens, links } = generateSequence(l, lcg(seed * 31 + l))
      const cfg = PAIR_LEVELS[l]
      assert.equal(screens.length, cfg.sequenceLength)
      assert.ok(screens.every((s) => s.length === cfg.objectsPerScreen && s.every((n) => n >= 1 && n <= cfg.maxObjectPool)))
      assert.ok(isValidSequence(screens, links), `level ${l} seed ${seed}`)
    }
  }
})

test('Memory Pairs: pass mark, timer and score follow the phone', () => {
  assert.equal(passed(5, 9), true) // floor(9 * 0.6) = 5
  assert.equal(passed(4, 9), false)
  assert.equal(passed(0, 0), false)
  assert.equal(timeLimitSeconds(1, 10), 80)
  assert.equal(timeLimitSeconds(2, 16), 96)
  assert.equal(timeLimitSeconds(3, 20), 80)
  assert.equal(pairMemoryScore({ correct: 0, total: 9, avgReactionMs: 1000, level: 1, bestStreak: 0, memoryLoads: [], screenCount: 10 }), 0)
  // 9/9 on easy, fast: base 225 x1.6=360, recall 90, speed 56, load 0, streak 67, seq 33, wm 22
  assert.equal(pairMemoryScore({ correct: 9, total: 9, avgReactionMs: 1500, level: 1, bestStreak: 9, memoryLoads: Array(9).fill(2), screenCount: 10 }), 360 + 90 + 56 + 0 + 67 + 33 + 22)
  assert.equal(levelOf('hard'), 3); assert.equal(levelOf(5), 5); assert.equal(levelOf(undefined), 1)
})

test('Image Vortex: five levels are the phone\'s Beginner..Expert and get harder', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((l) => VORTEX_LEVELS[l].phone), ['Beginner', 'Easy', 'Medium', 'Hard', 'Expert'])
  for (let l = 2; l <= 5; l++) {
    const a = VORTEX_LEVELS[l - 1], b = VORTEX_LEVELS[l]
    assert.ok(b.responseSeconds < a.responseSeconds && b.studySeconds < a.studySeconds && b.sequenceLength > a.sequenceLength && b.imagesAddedPerLevel >= a.imagesAddedPerLevel)
  }
  assert.equal(new Set(EMOJI_POOL).size, EMOJI_POOL.length)
  assert.equal(EMOJI_POOL.length, 89)
  for (const l of [1, 2, 3, 4, 5]) assert.ok(picturesAtEnd(l) <= EMOJI_POOL.length, 'enough distinct pictures for a full game')
  assert.equal(vortexLevelOf('medium'), 2)
})

test('Image Vortex: new pictures are never repeats, old ones lose the "new" mark, and taps are judged like the phone', () => {
  const rng = lcg(7)
  let imgs = initialImages(1, rng)
  assert.equal(imgs.length, 1); assert.ok(imgs[0].isNew)
  // level 1: tap the only picture
  assert.equal(tapImage(imgs, [], imgs[0].id).result, 'cleared')
  for (let round = 2; round <= 18; round++) {
    imgs = addNewImages(imgs, 3, rng)
    assert.equal(new Set(imgs.map((i) => i.emoji)).size, imgs.length, 'no picture twice')
    assert.equal(new Set(imgs.map((i) => i.id)).size, imgs.length)
    const fresh = imgs.filter((i) => i.isNew)
    assert.equal(fresh.length, 3)
    const old = imgs.find((i) => !i.isNew)
    assert.equal(tapImage(imgs, [], old.id).result, 'wrong')
    let sel = []
    for (let k = 0; k < fresh.length; k++) {
      const r = tapImage(imgs, sel, fresh[k].id)
      sel = r.selected
      assert.equal(r.result, k === fresh.length - 1 ? 'cleared' : null)
    }
    assert.equal(tapImage(imgs, sel, fresh[0].id).result, null, 'a second tap on the same picture does nothing')
  }
})

test('Image Vortex: level score and layout', () => {
  // phone calculateLevelScore: base + speed + (images - 2) * 5 + streak
  assert.equal(levelScore({ reactionMs: 1000, responseSeconds: 8, basePoints: 10, imageCount: 1, streak: 1 }), 10 + 5 - 5 + 0)
  assert.equal(levelScore({ reactionMs: 3500, responseSeconds: 5, basePoints: 20, imageCount: 7, streak: 3 }), 20 + 2 + 25 + 4)
  const imgs = addNewImages(addNewImages(initialImages(1, lcg(3)), 3, lcg(4)), 3, lcg(5))
  const a = layoutPositions(imgs, 42)
  const b = layoutPositions([...imgs, { id: 99, emoji: 'x', isNew: true }], 42)
  for (const i of imgs) {
    assert.deepEqual(a[i.id], b[i.id], 'a picture never moves when others are added')
    assert.ok(a[i.id].x >= 10 && a[i.id].x <= 90 && a[i.id].y >= 10 && a[i.id].y <= 90)
  }
})

test('local puzzles: only the two browser games, with the page level', () => {
  assert.equal(localPhonePuzzle('trivia', 1), null)
  const iv = localPhonePuzzle('imageVortex', 4, 5)
  assert.equal(iv.puzzleType, 'imagevortex'); assert.equal(iv.level, 4); assert.ok(iv.answer.startsWith('{'))
})
