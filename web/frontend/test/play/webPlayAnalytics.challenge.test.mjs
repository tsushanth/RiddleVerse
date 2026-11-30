import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebPlayAnalytics, WEB_PLAY_EVENTS, WEB_PLAY_CHALLENGE_EVENTS } from '../../src/utils/webPlayAnalytics.js'

function setup(over = {}) {
  const calls = []
  let n = 0
  const env = {
    navigator: { doNotTrack: null },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    fetch: async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return { ok: true } },
    endpoint: 'https://example.test/api/puzzle-events',
    now: () => 1_800_000_000_000,
    uuid: () => `id-${++n}`,
    ...over,
  }
  return { calls, a: createWebPlayAnalytics(env) }
}

test('the three challenge event names are separate from the five existing ones', () => {
  assert.deepEqual(Object.values(WEB_PLAY_CHALLENGE_EVENTS).sort(), ['web_play_challenge_completed', 'web_play_challenge_created', 'web_play_challenge_opened'])
  for (const v of Object.values(WEB_PLAY_CHALLENGE_EVENTS)) assert.ok(!Object.values(WEB_PLAY_EVENTS).includes(v))
})

test('each kind posts one anonymous event to the existing endpoint with a short channel label', () => {
  const { a, calls } = setup()
  a.challenge('created', 'sudoku', 'share')
  a.challenge('opened', 'daily', 'link')
  a.challenge('completed', 'trail', 'beat')
  assert.equal(calls.length, 3)
  assert.deepEqual(calls.map((c) => [c.body.events[0].type, c.body.events[0].puzzleType, c.body.events[0].channel]), [
    ['web_play_challenge_created', 'sudoku', 'share'], ['web_play_challenge_opened', 'daily', 'link'], ['web_play_challenge_completed', 'trail', 'beat'],
  ])
  for (const c of calls) {
    assert.equal(c.url, 'https://example.test/api/puzzle-events')
    assert.deepEqual(Object.keys(c.body).sort(), ['appVersion', 'events', 'installId', 'platform'])
    assert.equal(c.body.platform, 'web')
    assert.deepEqual(Object.keys(c.body.events[0]).sort(), ['channel', 'puzzleType', 'sessionId', 'ts', 'type'])
  }
})

test('nothing is sent under Global Privacy Control or Do Not Track', () => {
  for (const navigator of [{ globalPrivacyControl: true }, { doNotTrack: '1' }, { msDoNotTrack: '1' }, { doNotTrack: 'yes' }]) {
    const { a, calls } = setup({ navigator })
    a.challenge('created', 'sudoku', 'share'); a.challenge('opened', 'sudoku', 'link'); a.challenge('completed', 'sudoku', 'beat')
    assert.equal(calls.length, 0, JSON.stringify(navigator))
  }
  const { a, calls } = setup({ navigator: { doNotTrack: '0' } })
  a.challenge('opened', 'sudoku', 'link')
  assert.equal(calls.length, 1)
})

test('bad slugs, unknown kinds and malformed channels are dropped or sent without the channel', () => {
  const { a, calls } = setup()
  a.challenge('nope', 'sudoku', 'x'); a.challenge('created', 'app', 'share'); a.challenge('created', 'Sudoku', 'share'); a.challenge('created', '../x', 'share'); a.challenge('constructor', 'sudoku', 'x')
  assert.equal(calls.length, 0)
  a.challenge('created', 'sudoku', 'has space'); a.challenge('created', 'sudoku', 'A'.repeat(30)); a.challenge('created', 'sudoku', undefined)
  assert.equal(calls.length, 3)
  for (const c of calls) assert.equal('channel' in c.body.events[0], false)
})

test('the link\'s own values (time, seed, day number) cannot reach a request', () => {
  const { a, calls } = setup()
  a.challenge('completed', 'sudoku', 'beat', { seconds: 161, seed: 987654 }) // extra arguments do not exist
  const raw = JSON.stringify(calls[0].body)
  assert.ok(!raw.includes('161') && !raw.includes('987654'))
})
