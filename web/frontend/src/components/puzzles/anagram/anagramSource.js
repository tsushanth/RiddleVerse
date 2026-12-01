// The Anagram game's puzzle source: the bundled word bank behind a per-page selector. Loaded on demand by PuzzlePage
// (dynamic import) so the bank stays out of the main chunk. English only.

import bank from './anagramBank.json'
import { createAnagramSelector } from './anagramSelector.js'

let selector = null

function browserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null // access itself can throw (blocked site data)
  }
}

/** Next Anagram puzzle for a difficulty label ('easy' | 'medium' | 'hard'), or null if the bank is empty. */
export function nextAnagramPuzzle(difficulty) {
  if (!selector) selector = createAnagramSelector({ bank, storage: browserStorage() })
  return selector.next(difficulty)
}
