// The signed-in daily keeps its streak on the account (src/daily/dailyStreakSync.js). A fake server stands in for
// /api/daily-streak, so these cover: import once, server wins, a solve from another device shows today as solved,
// a pending solve is sent again on the next load (today only), and the request body the backend expects.
import test from 'node:test'
import assert from 'node:assert/strict'
import { syncOnLoad, mergeServer, createStreakClient, loadPending, savePending, dateOfDay, numberOfDay, worthImporting } from '../../src/daily/dailyStreakSync.js'
import { emptyDailyState } from '../../src/daily/dailyStreak.js'
import { FIRST_DAY } from '../../src/daily/dailySchedule.js'

const memory = () => {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }
}
const TODAY = FIRST_DAY + 50
const pub = (o) => ({ current: 0, best: 0, lastSolveDay: null, totalSolved: 0, solvedToday: false, ...o })
const local = (streak, extra = {}) => ({ ...emptyDailyState(), streak: { current: 0, best: 0, lastSolveDay: null, totalSolved: 0, ...streak }, ...extra })

function fakeClient(server) {
  const calls = []
  return {
    calls,
    get: async () => { calls.push(['get']); if (server.down) throw new Error('down'); return { streak: server.row } },
    import: async (s) => { calls.push(['import', s]); server.row = pub({ ...s, solvedToday: s.lastSolveDay === TODAY }); return { streak: server.row } },
    solve: async (day) => {
      calls.push(['solve', day])
      if (server.solveFails) throw new Error('down')
      const r = server.row || pub({})
      const next = r.lastSolveDay === day - 1 ? r.current + 1 : 1
      server.row = pub({ current: next, best: Math.max(r.best, next), lastSolveDay: day, totalSolved: r.totalSolved + 1, solvedToday: true })
      return { counted: true, streak: server.row }
    },
  }
}

test('an account with no row gets this browser\'s streak imported once; an empty browser imports nothing', async () => {
  const server = { row: null }
  const c = fakeClient(server)
  const out = await syncOnLoad({ client: c, local: local({ current: 3, best: 5, lastSolveDay: TODAY - 1, totalSolved: 9 }), today: TODAY, storage: memory() })
  assert.deepEqual(c.calls.map((x) => x[0]), ['get', 'import'])
  assert.equal(out.state.streak.current, 3)
  assert.equal(out.serverSolvedToday, false)

  const c2 = fakeClient({ row: null })
  await syncOnLoad({ client: c2, local: emptyDailyState(), today: TODAY, storage: memory() })
  assert.deepEqual(c2.calls.map((x) => x[0]), ['get'])
  assert.equal(worthImporting(emptyDailyState().streak), false)
})

test('the account\'s streak wins over this browser, and keeps the browser\'s result and tries', () => {
  const l = local({ current: 1, best: 1, lastSolveDay: TODAY - 1, totalSolved: 1 }, { tries: { day: TODAY, failed: 2 } })
  const m = mergeServer(l, pub({ current: 7, best: 9, lastSolveDay: TODAY - 1, totalSolved: 30 }), null)
  assert.deepEqual(m.streak, { current: 7, best: 9, lastSolveDay: TODAY - 1, totalSolved: 30 })
  assert.deepEqual(m.tries, { day: TODAY, failed: 2 })
  assert.equal(mergeServer(l, null, null), l, 'no row and nothing imported: the browser state stands')
})

test('today solved on another device shows as solved here', async () => {
  const c = fakeClient({ row: pub({ current: 4, best: 4, lastSolveDay: TODAY, totalSolved: 4, solvedToday: true }) })
  const out = await syncOnLoad({ client: c, local: local({ current: 3, best: 3, lastSolveDay: TODAY - 1, totalSolved: 3 }), today: TODAY, storage: memory() })
  assert.equal(out.serverSolvedToday, true)
  assert.equal(out.state.streak.lastSolveDay, TODAY)
  assert.equal(out.state.result, null, 'no local result: the page shows "already solved", not a playable board')
})

test('a pending solve from today is sent again on load; one from an earlier day is dropped', async () => {
  const store = memory()
  savePending(store, { day: TODAY })
  const server = { row: pub({ current: 2, best: 2, lastSolveDay: TODAY - 1, totalSolved: 2 }) }
  const c = fakeClient(server)
  const out = await syncOnLoad({ client: c, local: local({ current: 3, best: 3, lastSolveDay: TODAY, totalSolved: 3 }), today: TODAY, storage: store })
  assert.deepEqual(c.calls.map((x) => x[0]), ['get', 'solve'])
  assert.equal(out.state.streak.current, 3)
  assert.equal(loadPending(store), null)

  const old = memory()
  savePending(old, { day: TODAY - 1 })
  const c2 = fakeClient({ row: pub({}) })
  await syncOnLoad({ client: c2, local: emptyDailyState(), today: TODAY, storage: old })
  assert.deepEqual(c2.calls.map((x) => x[0]), ['get'], 'the server accepts today only, so yesterday\'s pending solve is not sent')
  assert.equal(loadPending(old), null)
})

test('a pending solve that still cannot be sent stays pending and the browser\'s solve is kept on screen', async () => {
  const store = memory()
  savePending(store, { day: TODAY })
  const c = fakeClient({ row: pub({ current: 2, best: 2, lastSolveDay: TODAY - 1, totalSolved: 2 }), solveFails: true })
  const l = local({ current: 3, best: 3, lastSolveDay: TODAY, totalSolved: 3 })
  const out = await syncOnLoad({ client: c, local: l, today: TODAY, storage: store })
  assert.deepEqual(out.state.streak, l.streak)
  assert.deepEqual(loadPending(store), { day: TODAY })
})

test('server unreachable: syncOnLoad throws so the page keeps the browser state', async () => {
  await assert.rejects(syncOnLoad({ client: fakeClient({ down: true }), local: emptyDailyState(), today: TODAY, storage: memory() }))
})

test('client: today\'s UTC date and Daily number, the auth headers, and errors thrown on non-2xx', async () => {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push({ url, init })
    if (url.endsWith('/solve')) return { ok: false, status: 400, json: async () => ({ success: false, error: 'not_today' }) }
    return { ok: true, status: 200, json: async () => ({ success: true, streak: null }) }
  }
  const c = createStreakClient({ fetchImpl, base: 'https://api.test', headers: async () => ({ Authorization: 'Bearer t' }) })
  assert.deepEqual(await c.get(), { success: true, streak: null })
  assert.equal(seen[0].url, 'https://api.test/api/daily-streak')
  assert.equal(seen[0].init.headers.Authorization, 'Bearer t')
  await assert.rejects(c.solve(TODAY), (e) => e.status === 400 && e.message === 'not_today')
  assert.deepEqual(JSON.parse(seen[1].init.body), { date: dateOfDay(TODAY), number: numberOfDay(TODAY) })
  assert.equal(numberOfDay(FIRST_DAY), 1)
  assert.equal(dateOfDay(FIRST_DAY), '2026-11-01')
})
