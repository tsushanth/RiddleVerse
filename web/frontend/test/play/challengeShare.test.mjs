import test from 'node:test'
import assert from 'node:assert/strict'
import { shareChallenge, copyChallenge } from '../../src/utils/challengeShare.js'

const msg = { title: 'T', text: 'RiddleVerse challenge: Sudoku\nhttps://puzzleverseai.com/play/sudoku?x=1' }
const abort = () => Object.assign(new Error('x'), { name: 'AbortError' })

test('uses the share sheet when there is one, passing only the title and the text', async () => {
  const calls = []
  const env = { navigator: { share: async (d) => { calls.push(d) }, clipboard: { writeText: async () => { throw new Error('must not copy') } } } }
  assert.equal(await shareChallenge(env, msg), 'shared')
  assert.deepEqual(calls, [msg])
})

test('a closed share sheet is not an error and does not copy behind the player\'s back', async () => {
  const copied = []
  const env = { navigator: { share: async () => { throw abort() }, clipboard: { writeText: async (t) => { copied.push(t) } } } }
  assert.equal(await shareChallenge(env, msg), 'cancelled')
  assert.deepEqual(copied, [])
})

test('any other share failure falls back to copying the same text', async () => {
  const copied = []
  const env = { navigator: { share: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }) }, clipboard: { writeText: async (t) => { copied.push(t) } } } }
  assert.equal(await shareChallenge(env, msg), 'copied')
  assert.deepEqual(copied, [msg.text])
})

test('no share API: copy; no clipboard either: failed (never throws)', async () => {
  const copied = []
  assert.equal(await shareChallenge({ navigator: { clipboard: { writeText: async (t) => { copied.push(t) } } } }, msg), 'copied')
  assert.deepEqual(copied, [msg.text])
  assert.equal(await shareChallenge({ navigator: {} }, msg), 'failed')
  assert.equal(await shareChallenge({}, msg), 'failed')
  assert.equal(await shareChallenge(undefined, msg), 'failed')
  assert.equal(await copyChallenge({ navigator: { clipboard: { writeText: async () => { throw new Error('denied') } } } }, 'x'), 'failed')
})
