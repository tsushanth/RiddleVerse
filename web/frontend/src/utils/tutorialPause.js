// While a how-to-play tutorial is open the game underneath must not lose time: its countdown stops, its clock stops and
// the duration it reports to analytics (and to the Telegram score) leaves the tutorial out.
//
// One module-level store, shared by every surface (play page, Daily, signed-in puzzle page):
//   pauseForTutorial()  -> release()   called by the open tutorial; release is safe to call twice
//   isTutorialOpen()                   true while at least one tutorial is open
//   activeNow()                        Date.now() minus all the time a tutorial was open; use it for every duration
//   useTutorialOpen()                  React hook for components that render a timer
import { useSyncExternalStore } from 'react'

let openCount = 0
let openedAt = 0
let pausedTotal = 0
const listeners = new Set()

const emit = () => { for (const fn of [...listeners]) fn() }

/** Mark a tutorial as open. Returns a function that marks it closed again (calling it twice is harmless). */
export function pauseForTutorial(now = Date.now()) {
  if (openCount === 0) openedAt = now
  openCount += 1
  emit()
  let released = false
  return (at = Date.now()) => {
    if (released) return
    released = true
    openCount = Math.max(0, openCount - 1)
    if (openCount === 0) pausedTotal += Math.max(0, at - openedAt)
    emit()
  }
}

export const isTutorialOpen = () => openCount > 0

/** Time that excludes every moment a tutorial was open. Equal to Date.now() when no tutorial was ever opened. */
export function activeNow(now = Date.now()) {
  return now - pausedTotal - (openCount > 0 ? Math.max(0, now - openedAt) : 0)
}

export function subscribeTutorialOpen(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useTutorialOpen() {
  return useSyncExternalStore(subscribeTutorialOpen, isTutorialOpen, () => false)
}

/** Test helper: forget everything. */
export function _resetTutorialPause() {
  openCount = 0
  openedAt = 0
  pausedTotal = 0
  listeners.clear()
}
