// React wiring of PLAY_SEO_V2 in the public /play pages, tested without a DOM (see test/helpers/bundleJsx.mjs):
//  - PlayStoreButton: one GA click event always; the anonymous web_play_cta only when the flag marker is on AND the page did not
//    already count the click itself (`counted`, set by the game pages). Otherwise a game page would send web_play_cta twice per click.
//  - /play and /play/daily send one web_play_view per mount, only with the flag marker.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadJsx, freshRuntime, runEffects } from '../helpers/bundleJsx.mjs'

const shell = await loadJsx('components/play/PlayShell.jsx')
const indexPage = await loadJsx('pages/PlayIndexPage.jsx')
const dailyPage = await loadJsx('pages/DailyPage.jsx')

const click = (rt, props) => {
  const el = shell.PlayStoreButton(props)
  assert.equal(el.type, 'a')
  el.props.onClick()
  return { el, calls: rt.calls }
}

test('PlayStoreButton, marker on, page does not count the click itself (/play, /play/daily): GA click plus one web_play_cta', () => {
  const rt = freshRuntime('2')
  const { calls, el } = click(rt, { campaign: 'daily' })
  assert.deepEqual(calls, [['trackEvent', 'play_page_cta_click', { puzzle_type: 'daily' }], ['webPlay.cta', 'daily']])
  assert.match(el.props.href, /&referrer=/)
})

test('PlayStoreButton, marker on, counted (game pages count the click in their own wrapper): GA click only, no second web_play_cta', () => {
  const rt = freshRuntime('2')
  const { calls } = click(rt, { campaign: 'sudoku', counted: true })
  assert.deepEqual(calls, [['trackEvent', 'play_page_cta_click', { puzzle_type: 'sudoku' }]])
})

test('PlayStoreButton, marker off or not "2": GA click only and the Play link has no referrer parameter, whatever `counted` is', () => {
  for (const marker of [undefined, '1', '']) {
    for (const counted of [false, true]) {
      const rt = freshRuntime(marker)
      const { calls, el } = click(rt, { campaign: 'index', counted })
      assert.deepEqual(calls, [['trackEvent', 'play_page_cta_click', { puzzle_type: 'index' }]], `marker=${marker} counted=${counted}`)
      assert.ok(!el.props.href.includes('referrer='), `marker=${marker}`)
    }
  }
})

test('PlayStoreButton: every click is one event (two clicks, two web_play_cta); the count is per click, not per mount', () => {
  const rt = freshRuntime('2')
  const el = shell.PlayStoreButton({ campaign: 'index' })
  el.props.onClick(); el.props.onClick()
  assert.equal(rt.calls.filter((c) => c[0] === 'webPlay.cta').length, 2)
})

test('game pages: the Play button sits inside the page-level web_play_cta wrapper and is marked `counted` (so the click is not counted twice)', () => {
  const src = readFileSync(new URL('../../src/pages/PlayGamePage.jsx', import.meta.url), 'utf8')
  assert.match(src, /onClickCapture=\{\(\) => webPlay\.cta\(game\.slug\)\}>\s*<PlayStoreButton campaign=\{game\.slug\} counted \/>/)
  // the other two pages must NOT pass `counted`: they have no wrapper, so the button is their only web_play_cta
  for (const f of ['PlayIndexPage.jsx', 'DailyPage.jsx']) {
    const s = readFileSync(new URL(`../../src/pages/${f}`, import.meta.url), 'utf8')
    assert.ok(/<PlayStoreButton campaign="[a-z]+" \/>/.test(s) && !/<PlayStoreButton[^>]*counted/.test(s), f)
  }
})

for (const [name, mod, slug] of [['/play', indexPage, 'index'], ['/play/daily', dailyPage, 'daily']]) {
  test(`${name}: one web_play_view('${slug}') when the marker is on, in an effect that runs once per mount; nothing without the marker`, () => {
    let rt = freshRuntime('2')
    mod.default()
    const views = rt.effects.filter((e) => Array.isArray(e.deps) && e.deps.length === 0)
    assert.ok(views.length >= 1, 'the page registers a mount-only effect')
    const calls = runEffects(rt)
    assert.deepEqual(calls.filter((c) => c[0] === 'webPlay.view'), [['webPlay.view', slug]])

    for (const marker of [undefined, '1']) {
      rt = freshRuntime(marker)
      mod.default()
      assert.deepEqual(runEffects(rt).filter((c) => c[0] === 'webPlay.view'), [], `marker=${marker}`)
    }
  })
}
