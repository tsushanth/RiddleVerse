// Server-render wiring tests for "Challenge a friend". Effects do not run in a server render, so these cover each page's first paint:
//  - flag off: byte-identical to the pages as they were before this feature (golden HTML taken from main), even with a challenge link;
//  - flag on, no link: the same first paint (nothing changes until a round is solved);
//  - flag on, valid link: the banner and a pinned level; hostile or unsupported links: ignored, same first paint as no link;
//  - solved Daily: the challenge box with the right link, and both results when the visitor came from a link.
// Clicks, solving and the events are covered by the browser check (scratchpad script, described in the PR).
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { startServer, render, React, root, solvedDailyStorage, GAME_LINK, DAILY_LINK } from './ssrHarness.mjs'

let server, Play, PlayGame, Daily, C, getPlayGame
before(async () => {
  server = await startServer()
  const pg = await server.ssrLoadModule('/src/pages/PlayGamePage.jsx')
  Play = pg.default; PlayGame = pg.PlayGame
  Daily = (await server.ssrLoadModule('/src/pages/DailyPage.jsx')).default
  C = await server.ssrLoadModule('/src/components/play/Challenge.jsx')
  getPlayGame = (await server.ssrLoadModule('/src/utils/playCatalog.js')).getPlayGame
})
after(async () => { await server?.close() })

const golden = (name) => fs.readFileSync(path.join(root, 'test', 'play', 'golden', `${name}.html`), 'utf8').replace(/\n$/, '')
const playOff = (loc) => render(React.createElement(Play), loc, '/play/:type')
const playOn = (loc) => render(React.createElement(PlayRoute, { enabled: true }), loc, '/play/:type')
const dailyOff = (loc, ls) => render(React.createElement(Daily), loc, '/play/daily', { localStorage: ls })
const dailyOn = (loc, ls) => render(React.createElement(Daily, { challengeEnabled: true }), loc, '/play/daily', { localStorage: ls })
// PlayGamePage resolves the game from the route; the flag is a prop of PlayGame, so mirror that route here.
function PlayRoute({ enabled }) {
  const slug = globalThis.window.location.pathname.split('/')[2]
  return React.createElement(PlayGame, { game: getPlayGame(slug), challengeEnabled: enabled })
}
const link = (slug) => GAME_LINK.replace('SLUG', slug)
const BANNER = 'Your friend finished this in <span class="font-mono">2:41</span>. Can you beat it?'

test('flag off: every touched page renders exactly as before', () => {
  assert.equal(playOff('/play/sudoku'), golden('play-sudoku'))
  assert.equal(playOff('/play/trail'), golden('play-trail'))
  assert.equal(playOff('/play/wordguess'), golden('play-wordguess'))
  assert.equal(playOff('/play/tilemerge'), golden('play-tilemerge'))
  assert.equal(dailyOff('/play/daily'), golden('daily'))
  assert.equal(dailyOff('/play/daily', solvedDailyStorage()), golden('daily-solved'))
})

test('flag off: a challenge link is ignored completely (same page as before, no banner, no share box)', () => {
  assert.equal(playOff(`/play/sudoku${link('sudoku')}`), golden('play-sudoku-link'))
  assert.equal(playOff(`/play/trail${link('trail')}`), golden('play-trail-link'))
  assert.equal(dailyOff(`/play/daily${DAILY_LINK}`), golden('daily-link'))
  assert.equal(dailyOff(`/play/daily${DAILY_LINK}`, solvedDailyStorage()), golden('daily-solved-link'))
  for (const html of [golden('play-trail-link'), golden('daily-solved-link')]) assert.ok(!/Challenge|beat it/.test(html))
})

test('the flag is a build-time constant that defaults to off', async () => {
  const f = await server.ssrLoadModule('/src/utils/challengeFlag.js')
  assert.equal(f.CHALLENGE_LINKS_ENABLED, false)
  const dockerfile = fs.readFileSync(path.join(root, '..', 'Dockerfile'), 'utf8')
  assert.match(dockerfile, /ARG VITE_CHALLENGE_LINKS=0/)
})

test('flag on, no link: the first paint is unchanged for supported games, and an unsupported game is untouched', () => {
  assert.equal(playOn('/play/sudoku'), golden('play-sudoku'))
  assert.equal(playOn('/play/trail'), golden('play-trail'))
  assert.equal(playOn('/play/wordguess'), golden('play-wordguess'))
  assert.equal(playOn('/play/tilemerge'), golden('play-tilemerge'))
  assert.equal(dailyOn('/play/daily'), golden('daily'))
})

test('flag on, valid game link: banner with the friend\'s time, level picker hidden, New puzzle button hidden', () => {
  const html = playOn(`/play/trail${link('trail')}`)
  assert.ok(html.includes(BANNER), 'banner')
  assert.match(html, /data-testid="challenge-banner"/)
  assert.ok(!html.includes('aria-label="Difficulty"'), 'level is pinned by the link')
  assert.ok(!html.includes('New puzzle'))
  assert.match(html, /Play a different puzzle instead/)
  assert.match(html, /browser version only/) // web only, said on the page
  const sud = playOn(`/play/sudoku${link('sudoku')}`)
  assert.ok(sud.includes(BANNER))
})

test('flag on, links that must be ignored give exactly the page without a link', () => {
  const q = (s) => `/play/trail?src=share&${s}`
  const base = playOn('/play/trail?src=share')
  for (const s of [
    'cv=1&c=0&s=5&d=2', 'cv=1&c=86401&s=5&d=2', 'cv=1&c=%3Cscript%3Ealert(1)%3C%2Fscript%3E&s=5&d=2', 'cv=1&c=161&s=0&d=2',
    'cv=1&c=161&s=5&d=9', 'cv=1&c=1&c=2&s=5&d=2', 'c=161&s=5&d=2', 'cv=1&c=161&s=%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E&d=2',
  ]) assert.equal(playOn(q(s)), base, s)
  // an unsupported game with a perfectly valid-looking link
  assert.equal(playOn(`/play/tilemerge${link('tilemerge')}`), render(React.createElement(PlayRoute, { enabled: false }), `/play/tilemerge${link('tilemerge')}`, '/play/:type'))
})

test('nothing from the link is reflected into the page, even when it is ignored or valid', () => {
  const evil = '"><img src=x onerror=alert(1)>'
  for (const loc of [
    `/play/trail?cv=1&c=161&s=5&d=2&x=${encodeURIComponent(evil)}`, `/play/trail?cv=1&c=${encodeURIComponent(evil)}&s=5&d=2`,
    `/play/daily?cv=1&c=95&n=30&x=${encodeURIComponent(evil)}`,
  ]) {
    const html = loc.includes('/daily') ? dailyOn(loc) : playOn(loc)
    assert.ok(!html.includes('onerror') && !html.includes('<img src=x') && !html.includes('alert(1)'), loc)
  }
})

test('components escape and format: only whole-second numbers can ever be shown', () => {
  const html = render(
    React.createElement('div', null,
      React.createElement(C.ChallengeBanner, { seconds: '<b>x</b>' }),
      React.createElement(C.ChallengeResult, { mine: { seconds: '<i>1</i>', outcome: 'beat', diff: '<u>2</u>' }, target: '<s>3</s>' }),
      React.createElement(C.ChallengeStale, { number: '<em>', todayNumber: 30 })),
    '/x', '/x',
  )
  assert.ok(!/<b>x|<i>1|<s>3|<u>2/.test(html))
  assert.ok(!html.includes('<em>'))
  assert.match(html, /0:00/)
})

test('Daily, flag on: a link for today shows the banner above the puzzle; an old number gets a plain notice; a future number is ignored', () => {
  const today = dailyOn(`/play/daily${DAILY_LINK}`)
  assert.ok(today.includes('Your friend finished today&#x27;s puzzle in <span class="font-mono">1:35</span>. Can you beat it?'), 'banner')
  assert.match(today, /Android app has its own boards/) // web only, said on the page
  assert.ok(!today.includes('has ended'), 'today is not stale')
  const old = dailyOn('/play/daily?cv=1&c=95&n=12')
  assert.match(old, /This challenge was for Daily #12, which has ended\. Today is Daily #30\./)
  assert.ok(!old.includes('Can you beat it'))
  const future = dailyOn('/play/daily?cv=1&c=95&n=31')
  assert.equal(future, golden('daily'))
  for (const s of ['cv=1&c=0&n=30', 'cv=1&c=95&n=0', 'cv=1&c=95&n=30&n=30', 'cv=1&c=95']) assert.equal(dailyOn(`/play/daily?${s}`), golden('daily'), s)
})

test('Daily, flag on, solved: a Challenge a friend box whose link carries the day number and the player\'s own time', () => {
  const html = dailyOn('/play/daily', solvedDailyStorage())
  assert.match(html, /data-testid="challenge-share"/)
  assert.match(html, /Challenge a friend/)
  const url = 'https://puzzleverseai.com/play/daily?src=share&amp;utm_source=challenge&amp;utm_medium=web_challenge&amp;utm_campaign=daily&amp;cv=1&amp;c=95&amp;n=30'
  assert.ok(html.includes(url), 'link in the text')
  assert.match(html, /RiddleVerse challenge: Daily #30, Sudoku/)
  assert.match(html, /Plays in your browser\./)
  assert.ok(html.includes('href="https://t.me/share/url?url=https%3A%2F%2Fpuzzleverseai.com%2Fplay%2Fdaily%3Fsrc%3Dshare%26utm_source%3Dchallenge'), 'Telegram share carries the challenge link')
  assert.ok(!html.includes('challenge-result')) // no link, so no comparison
  assert.ok(!/@|email/i.test(html.slice(html.indexOf('data-testid="challenge-share"'), html.indexOf('data-testid="challenge-share"') + 1500)))
})

test('Daily, flag on, solved after a link: both results are shown, local only, and the box offers a challenge back', () => {
  const html = dailyOn(`/play/daily${DAILY_LINK}`, solvedDailyStorage()) // link time 1:35, own time 1:35: a tie
  assert.match(html, /data-testid="challenge-result"/)
  assert.match(html, /A tie\./)
  assert.match(html, /Challenge a friend back/)
  const slower = dailyOn('/play/daily?cv=1&c=60&n=30', solvedDailyStorage()) // friend 1:00, own 1:35
  assert.match(slower, /Not quite: 35 seconds slower\./)
  const faster = dailyOn('/play/daily?cv=1&c=200&n=30', solvedDailyStorage())
  assert.match(faster, /You beat it by 105 seconds\./)
  assert.ok(!slower.includes('Your friend finished today')) // already solved: no "can you beat it" banner
})

test('Daily, flag off, solved: no challenge box at all', () => {
  assert.ok(!/Challenge a friend/.test(dailyOff('/play/daily', solvedDailyStorage())))
})

test('telegramChallengeUrl puts the link in url= and only the words in text=', () => {
  const url = 'https://puzzleverseai.com/play/sudoku?src=share&cv=1&c=161&s=5&d=2'
  const href = C.telegramChallengeUrl(url, `RiddleVerse challenge: Sudoku, Medium\n\u23F1 2:41  Can you beat it?\n${url}`)
  const u = new URL(href)
  assert.equal(u.origin + u.pathname, 'https://t.me/share/url')
  assert.equal(u.searchParams.get('url'), url)
  assert.equal(u.searchParams.get('text'), 'RiddleVerse challenge: Sudoku, Medium\n\u23F1 2:41  Can you beat it?')
})
