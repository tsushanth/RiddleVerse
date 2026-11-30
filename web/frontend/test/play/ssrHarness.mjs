// Shared by the challenge wiring tests and the golden generator: server-renders a /play route with the real pages.
// Effects do not run in a server render, so this shows each page's first paint (which is what a visitor and a crawler get first).
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const FIXED_NOW = Date.UTC(2026, 10, 30, 12, 0, 0) // 2026-11-30 12:00 UTC = Daily #30 (a Sudoku)
export const TODAY_DAY = Math.floor(FIXED_NOW / 86400000) // 20787

/** A localStorage holding a Daily solved today in 95 seconds, as the page itself would have saved it. */
export function solvedDailyStorage() {
  const m = new Map([['rv_daily_v1', JSON.stringify({ streak: { current: 1, best: 1, lastSolveDay: TODAY_DAY, totalSolved: 1 }, result: { day: TODAY_DAY, seconds: 95, attempts: 1 }, tries: null })]])
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) } }
}

export const GAME_LINK = '?src=share&utm_source=challenge&utm_medium=web_challenge&utm_campaign=SLUG&cv=1&c=161&s=123456789&d=2'
export const DAILY_LINK = '?src=share&utm_source=challenge&utm_medium=web_challenge&utm_campaign=daily&cv=1&c=95&n=30'

export async function startServer() {
  return createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
}

/** Renders `element` for `location` (path plus query) inside a router. Date.now and window.location are pinned for the duration. */
export function render(element, location, routePath, { localStorage } = {}) {
  const realNow = Date.now
  const hadWindow = 'window' in globalThis
  const realWindow = globalThis.window
  const u = new URL(location, 'https://puzzleverseai.com')
  Date.now = () => FIXED_NOW
  globalThis.window = { location: { search: u.search, hash: '', pathname: u.pathname, origin: u.origin }, doNotTrack: null, ...(localStorage ? { localStorage } : {}) }
  try {
    return renderToString(
      React.createElement(StaticRouter, { location },
        React.createElement(Routes, null, React.createElement(Route, { path: routePath, element }))),
    ).replace(/<!-- -->/g, '')
      // A lazy game suspends in a server render; React then writes an error template holding absolute file paths. Keep only the marker.
      .replace(/<template[^>]*><\/template>/g, '<template data-suspended=""></template>')
  } finally {
    Date.now = realNow
    if (hadWindow) globalThis.window = realWindow
    else delete globalThis.window
  }
}
export { React, MemoryRouter }
