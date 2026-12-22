// Signed-in players' daily streak on the server (backend routes/dailyStreak.routes.js, table daily_streaks).
// The browser state in dailyStreak.js stays the working copy; this file keeps it in step with the account:
//   - on load: read the account's streak; an account with no row yet gets this browser's streak imported once
//   - a solve that counts here is sent to the server; until the server has it, it is kept as "pending" and sent
//     again on the next load (the server accepts only today's UTC date, so a solve that reaches it after midnight
//     UTC is refused and the server streak may miss that day)
//   - when the server already has today's solve (another device, another browser), this browser shows today as
//     solved, so the puzzle cannot be solved again here for a second payout
// No imports from the app: the page passes in fetch and auth headers, so node --test can run all of this.

import { FIRST_DAY, DAY_MS } from './dailySchedule.js'

const PENDING_SLOT = 'rv_daily_pending_v1'

export const dateOfDay = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10)
export const numberOfDay = (day) => day - FIRST_DAY + 1

/** The streak part of the browser state taken from the server's answer (null answer: keep the local streak). */
export function streakFromServer(server) {
  if (!server) return null
  return {
    current: server.current,
    best: server.best,
    lastSolveDay: Number.isInteger(server.lastSolveDay) ? server.lastSolveDay : null,
    totalSolved: server.totalSolved,
  }
}

/**
 * The browser state after reading the server. The server's streak wins, except that a local solve the server has
 * not got yet (pending, same day) is kept so the page does not jump back while it is being sent.
 */
export function mergeServer(local, server, pendingDay) {
  const fromServer = streakFromServer(server)
  if (!fromServer) return local
  const localLast = local.streak.lastSolveDay
  const serverLast = fromServer.lastSolveDay
  if (pendingDay != null && localLast === pendingDay && (serverLast == null || serverLast < pendingDay)) return local
  return { ...local, streak: fromServer }
}

/** True when this browser has a streak worth carrying over to an account that has none on the server. */
export function worthImporting(streak) {
  return !!streak && (streak.totalSolved > 0 || streak.best > 0 || streak.lastSolveDay != null)
}

export function loadPending(storage) {
  try {
    const o = JSON.parse((storage && storage.getItem(PENDING_SLOT)) || 'null')
    return o && Number.isInteger(o.day) ? { day: o.day } : null
  } catch {
    return null
  }
}

export function savePending(storage, pending) {
  try {
    if (pending) storage.setItem(PENDING_SLOT, JSON.stringify({ day: pending.day }))
    else storage.removeItem(PENDING_SLOT)
  } catch { /* private mode: the solve is just not retried */ }
}

/**
 * Thin client. `fetchImpl` and `headers` (async, returns the auth headers) come from the page. Every call resolves to
 * the parsed body on 2xx and throws otherwise; `timeoutMs` bounds each call so a slow server never blocks the board.
 */
export function createStreakClient({ fetchImpl, base = '', headers, timeoutMs = 4000 }) {
  const call = async (method, path, body) => {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null
    try {
      const res = await fetchImpl(`${base}/api/daily-streak${path}`, {
        method,
        headers: await headers(),
        ...(body !== undefined && { body: JSON.stringify(body) }),
        ...(ctl && { signal: ctl.signal }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || json.success === false) {
        const err = new Error(json.error || `HTTP ${res.status}`)
        err.status = res.status
        throw err
      }
      return json
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  return {
    get: () => call('GET', ''),
    solve: (day) => call('POST', '/solve', { date: dateOfDay(day), number: numberOfDay(day) }),
    import: (s) => call('POST', '/import', { current: s.current, best: s.best, lastSolveDay: s.lastSolveDay, totalSolved: s.totalSolved }),
  }
}

/**
 * Load-time sync. Returns { state, serverSolvedToday } or throws when the server could not be read (the page then
 * carries on with the browser state). Sends a pending solve for `today` and drops a pending one from an earlier day
 * (the server refuses those).
 */
export async function syncOnLoad({ client, local, today, storage }) {
  let { streak: server } = await client.get()
  if (!server && worthImporting(local.streak)) {
    try {
      server = (await client.import(local.streak)).streak
    } catch { /* imported on a later load */ }
  }
  let pending = loadPending(storage)
  if (pending && pending.day !== today) {
    savePending(storage, null)
    pending = null
  }
  if (pending && !(server && server.solvedToday)) {
    try {
      const out = await client.solve(pending.day)
      server = out.streak
      savePending(storage, null)
      pending = null
    } catch { /* stays pending */ }
  } else if (pending) {
    savePending(storage, null)
    pending = null
  }
  return { state: mergeServer(local, server, pending ? pending.day : null), serverSolvedToday: !!(server && server.solvedToday) }
}
