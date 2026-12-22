// The signed-in Daily Challenge (/daily) plays today's daily, counts a solve once per UTC day (shared with /play/daily),
// pays the app's streak and coins only for that counted solve, and never calls /api/daily-puzzles (it needs
// ?email=&topic= and answered 400 to the web). Signed-out /daily goes to the public daily; /puzzle/daily goes to /daily.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { recordSolve, emptyDailyState, loadDailyState, saveDailyState } from '../../src/daily/dailyStreak.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) } }

test('a solve counts once per UTC day and is remembered for the result screen', () => {
  const day = 20808
  const first = recordSolve(emptyDailyState(), day, 42, 2)
  assert.equal(first.counted, true)
  assert.deepEqual(first.state.result, { day, seconds: 42, attempts: 2 })
  assert.equal(first.state.streak.current, 1)

  const again = recordSolve(first.state, day, 10, 1)
  assert.equal(again.counted, false, 'a second solve on the same day adds nothing')
  assert.equal(again.state, first.state)

  const next = recordSolve(first.state, day + 1, 30, 1)
  assert.equal(next.counted, true)
  assert.equal(next.state.streak.current, 2)

  // round trip through storage: what /daily saves, /play/daily reads (and the other way round)
  const store = memory()
  saveDailyState(store, next.state)
  assert.deepEqual(loadDailyState(store), next.state)
})

test('routes: signed-out /daily opens the public daily instead of bouncing to /welcome', () => {
  const app = read('src/App.jsx')
  assert.match(app, /<Route path="\/daily" element=\{<DailyRoute \/>\} \/>/)
  assert.match(app, /function DailyRoute\(\)[\s\S]*?if \(!isAuthenticated\) return <Navigate to="\/play\/daily" replace \/>/)
  assert.match(app, /const DailyChallengePage = lazyWithRetry\(/, 'kept out of the main bundle, like the public daily')
})

test('nothing calls /api/daily-puzzles from the web, and the home Daily Challenge banner opens /daily', () => {
  assert.doesNotMatch(read('src/services/api.js'), /api\/daily-puzzles/)
  assert.doesNotMatch(read('src/pages/DailyChallengePage.jsx'), /getDailyPuzzles|daily-puzzles`/)
  assert.match(read('src/pages/HomePage.jsx'), /navigate\('\/daily'\)/)
})

let server, Page, Daily, Game
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  Page = (await server.ssrLoadModule('/src/pages/DailyChallengePage.jsx')).default
  Daily = await server.ssrLoadModule('/src/pages/DailyPage.jsx')
  Game = await server.ssrLoadModule('/src/context/GameContext.jsx')
})
after(async () => { await server?.close() })

function render(el) {
  // GameProvider reads localStorage on first render
  globalThis.localStorage = globalThis.localStorage || memory()
  return renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(Game.GameProvider, null, el))
  )
}

test('signed-in /daily renders today\'s playable daily inside the app, not the empty list', () => {
  const html = render(React.createElement(Page))
  assert.match(html, /Daily puzzle #\d+/)
  assert.match(html, /Today is <strong>[^<]+<\/strong>/)
  assert.match(html, /href="\/"[^>]*>Home</, 'breadcrumb goes back to the app home')
  assert.doesNotMatch(html, /No account needed/)
  assert.doesNotMatch(html, /No daily puzzles available/)
})

test('the public /play/daily still renders the same daily with its no-account copy', () => {
  const html = render(React.createElement(Daily.DailyChallenge))
  assert.match(html, /Daily puzzle #\d+/)
  assert.match(html, /No account needed/)
  assert.match(html, /href="\/play"/)
})
