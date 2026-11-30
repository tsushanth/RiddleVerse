import test from 'node:test'
import assert from 'node:assert/strict'
import { playSeoV2Enabled } from '../../src/utils/playSeoFlag.js'
import { playStoreUrl, PLAY_STORE_BASE } from '../../src/utils/playLinks.js'

const doc = (content) => ({ head: { querySelector: (sel) => (sel === 'meta[name="rv-play-seo"]' && content !== undefined ? { getAttribute: () => content } : null) } })

test('playSeoV2Enabled: only when the server marker says 2; false without a document or marker; never throws', () => {
  assert.equal(playSeoV2Enabled(undefined), false)
  assert.equal(playSeoV2Enabled(null), false)
  assert.equal(playSeoV2Enabled(doc(undefined)), false)
  assert.equal(playSeoV2Enabled(doc('1')), false)
  assert.equal(playSeoV2Enabled(doc('2')), true)
  assert.equal(playSeoV2Enabled({ head: { querySelector: () => { throw new Error('boom') } } }), false)
})

test('playStoreUrl: unchanged by default; referrer option adds the Play referrer parameter', () => {
  assert.equal(playStoreUrl('trail'), `${PLAY_STORE_BASE}&utm_source=web&utm_medium=play_page&utm_campaign=trail`)
  assert.equal(playStoreUrl('trail', { referrer: false }), playStoreUrl('trail'))
  const u = new URL(playStoreUrl('trail', { referrer: true }))
  assert.equal(u.searchParams.get('utm_campaign'), 'trail')
  assert.equal(new URLSearchParams(u.searchParams.get('referrer')).get('utm_medium'), 'play_page')
})
