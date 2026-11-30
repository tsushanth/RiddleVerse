import test from 'node:test'
import assert from 'node:assert/strict'
import { hasSeenTutorial, markTutorialSeen, shouldAutoOpenTutorial } from '../../src/utils/tutorialSeen.js'

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) } }
const broken = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') } }

test('a first visit opens the tutorial once and remembers it per game', () => {
  const st = memory()
  assert.equal(shouldAutoOpenTutorial('lightflip', { webdriver: false }, st), true)
  markTutorialSeen('lightflip', st)
  assert.equal(hasSeenTutorial('lightflip', st), true)
  assert.equal(shouldAutoOpenTutorial('lightflip', { webdriver: false }, st), false)
  assert.equal(shouldAutoOpenTutorial('cagemath', { webdriver: false }, st), true)
})

test('automated browsers never get the tutorial opened for them', () => {
  assert.equal(shouldAutoOpenTutorial('lightflip', { webdriver: true }, memory()), false)
})

test('blocked storage means do not nag: treated as already seen, and writing never throws', () => {
  assert.equal(hasSeenTutorial('lightflip', broken), true)
  assert.equal(shouldAutoOpenTutorial('lightflip', { webdriver: false }, broken), false)
  assert.doesNotThrow(() => markTutorialSeen('lightflip', broken))
})
