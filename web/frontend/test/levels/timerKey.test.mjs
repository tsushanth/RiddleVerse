// Hard, Expert and Master share a time string in these games, and PuzzleTimer restarts only when its string changes, so a
// level switch mid-round kept the old clock running. Each game keys its timer by the round.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

for (const name of ['NumberSumPuzzle', 'SymmetryPuzzle', 'ContextSwitchPuzzle']) {
  test(`${name} restarts its clock on every new round`, () => {
    const src = readFileSync(new URL(`../../src/components/puzzles/${name}.jsx`, import.meta.url), 'utf8')
    assert.match(src, /<PuzzleTimer key=\{p\.puzzleId\}/)
  })
}
