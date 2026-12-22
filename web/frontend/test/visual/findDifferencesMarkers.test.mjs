// Find Differences shows no marker (found ring, hint, miss, missed answer) on the picture before the player has tapped:
// owner bug 2026-12-22 ("showing dots and rectangles even before attempting"). The cause was drawn shapes baked into
// generated pictures (fixed in tools/find-differences, test_no_markers.py); this guards the page side.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToString } from 'react-dom/server'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const rows = JSON.parse(fs.readFileSync(path.join(here, 'storedRows.json'), 'utf8'))
let server, G
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  G = await server.ssrLoadModule('/src/components/puzzles/visual/TapSceneGame.jsx')
})
after(async () => { await server?.close() })

test('a fresh Find Differences puzzle at every level renders no markers and hides every answer', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const row = rows[`find_differences:${level}`]
    assert.ok(row, `fixture for ${level}`)
    const html = renderToString(React.createElement(G.default, { type: 'find_differences', puzzle: row, onAnswer() {} })).replace(/<!-- -->/g, '')
    assert.match(html, /Found 0\/\d+/)
    assert.doesNotMatch(html, /aria-label="(Found|Hint|Miss|Missed[^"]*)"/, `${level}: a marker is drawn before any tap`)
    assert.doesNotMatch(html, /border-green-400|border-yellow-300|border-red-400/, `${level}: marker styling present before any tap`)
    // descriptions give answers away, so the list shows only "Difference n" until found
    const q = JSON.parse(row.question).question
    for (const d of q.differences) if (d.description) assert.ok(!html.includes(`>${d.description}<`), `${level}: "${d.description}" shown before found`)
  }
})
