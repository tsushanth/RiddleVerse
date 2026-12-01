// End-of-round logic for timed "find as many as you can" games. Pure functions, no React, so it is unit tested directly.
// Opt-in: only Word Prefix uses it today. The rule it enforces: a round ends exactly once, whether the clock ran out or the
// player pressed Done, and both routes report the same thing to onAnswer (same inputs, same output).

/** No new word for this long (and at least one word found) makes the Done button pulse. It never ends the round. */
export const IDLE_NUDGE_MS = 15000

/** What the round reports to the page. Identical for timer expiry and for Done. */
export function summarizeRound(foundWords) {
  return { isCorrect: foundWords.length > 0, answer: foundWords.join(', ') }
}

/**
 * Once-only round end. `getFound()` is read at the moment the round ends, so the result always reflects the latest words.
 * end(reason) returns true the first time and false on every later call (timer + Done at the same moment, StrictMode
 * double-invoked state updaters, a second tap).
 */
export function createRoundEnd(onAnswer, getFound) {
  let ended = false
  let endedBy = null
  return {
    end(reason) {
      if (ended) return false
      ended = true
      endedBy = reason
      const { isCorrect, answer } = summarizeRound(getFound())
      onAnswer(isCorrect, answer)
      return true
    },
    isEnded: () => ended,
    endedBy: () => endedBy,
    reset() { ended = false; endedBy = null },
  }
}

/** What pressing Done does right now: nothing (round over), ask first (no words yet), or end the round. */
export function doneAction({ ended, foundCount }) {
  if (ended) return 'ignore'
  return foundCount === 0 ? 'confirm' : 'end'
}

/** Pulse the Done button: every findable word found, or at least one word found and then no new word for IDLE_NUDGE_MS. */
export function shouldNudge({ ended, foundCount, totalWords, idleMs }) {
  if (ended || foundCount === 0) return false
  if (totalWords > 0 && foundCount >= totalWords) return true
  return idleMs >= IDLE_NUDGE_MS
}

/** Helper line under the Done button. Words, not colour, say what to press. */
export function helperText({ nudge, allFound, seenBefore }) {
  if (allFound) return 'You found every word. Press Done to see your score.'
  if (nudge) return 'No new words for a while? Press Done to see your score.'
  return seenBefore ? '' : 'Finished? Press Done to see your score.'
}
