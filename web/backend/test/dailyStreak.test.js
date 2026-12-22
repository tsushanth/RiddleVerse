// Daily streak endpoints (routes/dailyStreak.routes.js, services/dailyStreaks.js) against an in-memory stand-in for the
// daily_streaks table and its record_daily_solve function (the SQL itself was checked on a local Postgres 17).
// Also counts database calls per request: every call is one row by primary key.
import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { FIRST_DAY, DAY_MS, dayOf, numberOf, dateOf, importLocal } from '../services/dailyStreaks.js'
import * as webSchedule from '../../frontend/src/daily/dailySchedule.js'

process.env.DOCKER_BUILD = 'true'
process.env.SUPABASE_URL = 'http://supabase.test'
process.env.SUPABASE_ANON_KEY = 'test-anon-key'
process.env.SUPABASE_SERVICE_KEY = 'test-service-key'
const { createDailyStreakRouter } = await import('../routes/dailyStreak.routes.js')

function fakeDb() {
    const rows = new Map()
    const calls = []
    const pick = (r) => r && { current_streak: r.current_streak, best_streak: r.best_streak, last_solve_day: r.last_solve_day, last_daily_number: r.last_daily_number, total_solved: r.total_solved }
    return {
        rows, calls,
        from(table) {
            assert.equal(table, 'daily_streaks')
            return {
                select() {
                    return { eq(col, v) { assert.equal(col, 'user_id'); return { async maybeSingle() { calls.push('read'); return { data: pick(rows.get(v)) || null, error: null } } } } }
                },
                upsert(row, opts) {
                    assert.equal(opts.onConflict, 'user_id'); assert.equal(opts.ignoreDuplicates, true)
                    return { async select() { calls.push('insert'); if (rows.has(row.user_id)) return { data: [], error: null }; rows.set(row.user_id, { ...row }); return { data: [pick(row)], error: null } } }
                },
            }
        },
        async rpc(name, { p_user_id: uid, p_day: day, p_number: n }) {
            assert.equal(name, 'record_daily_solve')
            calls.push('rpc')
            const s = rows.get(uid)
            if (s && s.last_solve_day != null && s.last_solve_day >= day) return { data: { counted: false, ...pick(s) }, error: null }
            const cur = s && s.last_solve_day === day - 1 ? s.current_streak + 1 : 1
            const next = { ...(s || {}), user_id: uid, current_streak: cur, best_streak: Math.max(s?.best_streak || 0, cur), last_solve_day: day, last_daily_number: n, total_solved: (s?.total_solved || 0) + 1 }
            rows.set(uid, next)
            return { data: { counted: true, ...pick(next) }, error: null }
        },
    }
}

const NOW = Date.UTC(2026, 11, 22, 9, 30) // Daily #52
const TODAY = dayOf(NOW)

async function harness({ db = fakeDb(), now = NOW } = {}) {
    let clock = now
    const app = express()
    app.use(express.json())
    app.use('/api/daily-streak', createDailyStreakRouter({
        db,
        now: () => clock,
        caller: async (req) => { const t = req.headers.authorization?.slice(7); return t ? { uid: t } : null },
    }))
    const server = app.listen(0)
    const base = `http://127.0.0.1:${server.address().port}/api/daily-streak`
    const call = async (method, path, body, uid) => {
        const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(uid && { authorization: `Bearer ${uid}` }) }, body: body && JSON.stringify(body) })
        return { status: r.status, body: await r.json() }
    }
    return { db, call, close: () => server.close(), setNow: (t) => { clock = t } }
}
const solveBody = (day) => ({ date: dateOf(day), number: numberOf(day) })

test('numbering matches the web daily schedule', () => {
    assert.equal(FIRST_DAY, webSchedule.FIRST_DAY)
    assert.equal(DAY_MS, webSchedule.DAY_MS)
    assert.equal(numberOf(TODAY), webSchedule.numberOf(TODAY))
    assert.equal(numberOf(TODAY), 52)
    assert.equal(dateOf(TODAY), '2026-12-22')
})

test('signed out: every route is 401 and nothing touches the database', async (t) => {
    const h = await harness(); t.after(h.close)
    assert.equal((await h.call('GET', '/')).status, 401)
    assert.equal((await h.call('POST', '/solve', solveBody(TODAY))).status, 401)
    assert.equal((await h.call('POST', '/import', { current: 3, best: 3, lastSolveDay: TODAY })).status, 401)
    assert.deepEqual(h.db.calls, [])
})

test('GET: null before any solve, one read', async (t) => {
    const h = await harness(); t.after(h.close)
    const r = await h.call('GET', '/', null, 'u1')
    assert.equal(r.status, 200)
    assert.equal(r.body.streak, null)
    assert.deepEqual(h.db.calls, ['read'])
})

test('solve: counts once a day, +1 the next day, back to 1 after a gap', async (t) => {
    const h = await harness(); t.after(h.close)
    let r = await h.call('POST', '/solve', solveBody(TODAY), 'u1')
    assert.equal(r.status, 200)
    assert.equal(r.body.counted, true)
    assert.equal(r.body.streak.current, 1)
    assert.equal(r.body.streak.solvedToday, true)
    assert.equal(r.body.streak.lastDailyNumber, 52)

    r = await h.call('POST', '/solve', solveBody(TODAY), 'u1')
    assert.equal(r.body.counted, false, 'second solve the same day changes nothing')
    assert.equal(r.body.streak.current, 1)
    assert.equal(r.body.streak.totalSolved, 1)

    h.setNow(NOW + DAY_MS)
    r = await h.call('POST', '/solve', solveBody(TODAY + 1), 'u1')
    assert.equal(r.body.streak.current, 2)
    assert.equal(r.body.streak.best, 2)

    h.setNow(NOW + 4 * DAY_MS)
    r = await h.call('GET', '/', null, 'u1')
    assert.equal(r.body.streak.current, 0, 'broken streak reads 0')
    assert.equal(r.body.streak.best, 2)
    r = await h.call('POST', '/solve', solveBody(TODAY + 4), 'u1')
    assert.equal(r.body.streak.current, 1)
    assert.equal(r.body.streak.best, 2)
    assert.equal(r.body.streak.totalSolved, 3)
    assert.ok(h.db.calls.every((c) => c === 'rpc' || c === 'read'))
})

test('solve: only today (UTC) and today\'s number are accepted; nothing is written otherwise', async (t) => {
    const h = await harness(); t.after(h.close)
    for (const body of [solveBody(TODAY - 1), solveBody(TODAY + 1), { date: dateOf(TODAY), number: 51 }, { date: dateOf(TODAY), number: '52' }, {}, { date: '2026-12-22T00:00:00Z', number: 52 }]) {
        const r = await h.call('POST', '/solve', body, 'u1')
        assert.equal(r.status, 400, JSON.stringify(body))
    }
    assert.deepEqual(h.db.calls, [])
})

test('accounts are separate', async (t) => {
    const h = await harness(); t.after(h.close)
    await h.call('POST', '/solve', solveBody(TODAY), 'u1')
    const r = await h.call('GET', '/', null, 'u2')
    assert.equal(r.body.streak, null)
})

test('import: once, only without a row, values bounded', async (t) => {
    const h = await harness(); t.after(h.close)
    let r = await h.call('POST', '/import', { current: 4, best: 6, lastSolveDay: TODAY - 1, totalSolved: 9 }, 'u1')
    assert.equal(r.status, 200)
    assert.equal(r.body.imported, true)
    assert.equal(r.body.streak.current, 4)
    assert.equal(r.body.streak.best, 6)
    assert.equal(r.body.streak.solvedToday, false)
    // solving today continues the imported streak
    r = await h.call('POST', '/solve', solveBody(TODAY), 'u1')
    assert.equal(r.body.streak.current, 5)
    // a second import changes nothing
    r = await h.call('POST', '/import', { current: 40, best: 40, lastSolveDay: TODAY, totalSolved: 40 }, 'u1')
    assert.equal(r.body.imported, false)
    assert.equal(r.body.streak.current, 5)
})

test('import bounds: no streak longer than the daily, dead streaks come over as 0, future days refused', async () => {
    const db = fakeDb()
    let out = await importLocal(db, 'a', { current: 999, best: 999, lastSolveDay: TODAY, totalSolved: 999 }, NOW)
    assert.equal(out.row.current_streak, 52)
    assert.equal(out.row.best_streak, 52)
    out = await importLocal(db, 'b', { current: 5, best: 7, lastSolveDay: TODAY - 3, totalSolved: 10 }, NOW)
    assert.equal(out.row.current_streak, 0)
    assert.equal(out.row.best_streak, 7)
    out = await importLocal(db, 'c', { current: 5, best: 5, lastSolveDay: TODAY + 2, totalSolved: 5 }, NOW)
    assert.equal(out.row.last_solve_day, null)
    assert.equal(out.row.current_streak, 0)
    await assert.rejects(importLocal(db, 'd', { current: 0, best: 0, lastSolveDay: null }, NOW), /no local streak/)
})

test('database errors answer 503 retryable, never 500', async (t) => {
    const broken = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'down' } }) }) }) }), rpc: async () => ({ data: null, error: { message: 'down' } }) }
    const h = await harness({ db: broken }); t.after(h.close)
    for (const [m, p, b] of [['GET', '/'], ['POST', '/solve', solveBody(TODAY)]]) {
        const r = await h.call(m, p, b, 'u1')
        assert.equal(r.status, 503)
        assert.equal(r.body.retryable, true)
    }
})
