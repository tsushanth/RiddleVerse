import { lazy } from 'react'

// A deploy renames the hashed chunk files, and the server answers a missing /assets/*.js with index.html (HTTP 200), so a
// tab opened before a deploy fails to load a game ("Failed to fetch dynamically imported module"). React.lazy then keeps that
// rejected promise, so EVERY puzzle of that game fails with "Something went wrong" until the page is reloaded. The same
// happens when the network drops or a machine is waking at the moment the chunk is requested.
// lazyWithRetry retries the import, and when it still fails for a chunk reason, reloads the page once (a fresh index.html
// names the current chunks). Never twice in a row: a second failure surfaces as a normal error for the boundary to show.

const RELOAD_KEY = 'rv_chunk_reload_at'
const RELOAD_WINDOW_MS = 60_000
const CHUNK_ERROR = /dynamically imported module|importing a module script failed|failed to fetch|loading chunk|loading css chunk|expected a javascript|mime type|error loading dynamically/i

export function isChunkLoadError(err) {
  return CHUNK_ERROR.test(`${err?.name || ''} ${err?.message || err || ''}`)
}

function defaultReload() {
  window.location.reload()
}

/** Pure-ish core, exported for tests: `deps` replaces timers, storage and reload. */
export async function importWithRecovery(factory, deps = {}) {
  const {
    delays = [400, 1500],
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    now = () => Date.now(),
    storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
    reload = defaultReload,
  } = deps
  let lastErr
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await factory()
    } catch (err) {
      lastErr = err
      if (!isChunkLoadError(err)) throw err
      if (attempt < delays.length) await sleep(delays[attempt])
    }
  }
  let last = 0
  try { last = Number(storage?.getItem(RELOAD_KEY)) || 0 } catch { /* storage blocked */ }
  if (!last || now() - last > RELOAD_WINDOW_MS) {
    try { storage?.setItem(RELOAD_KEY, String(now())) } catch { /* storage blocked: reload once anyway, the page will not loop without it only if the chunk loads */ }
    reload()
    return new Promise(() => {}) // the page is reloading: show the loading state, not an error
  }
  throw lastErr
}

export function lazyWithRetry(factory) {
  return lazy(() => importWithRecovery(factory))
}
