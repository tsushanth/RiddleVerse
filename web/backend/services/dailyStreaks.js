// Daily puzzle streak of a signed-in account: one Postgres row per account (table daily_streaks, migration
// supabase/migrations/20261222010000_daily_streaks.sql). Not Firestore: the project's Firestore is on the free tier.
// Every call touches one row by primary key: GET = 1 read; a solve = 1 function call (1 upsert, plus 1 read when the
// day was already counted); an import = 1 insert (plus 1 read when a row already existed). No scans, no scheduled jobs.
//
// Days are UTC epoch days, numbered like the web and Android daily schedules (frontend/src/daily/dailySchedule.js,
// android DailyPuzzleSchedule): Daily #1 is 2026-11-01 UTC. Coins are not granted here: the web keeps its coin balance in
// the browser (GameContext), so the page pays its 10 coins only for a solve that counts.

export const DAY_MS = 86_400_000
export const FIRST_DAY = Math.floor(Date.UTC(2026, 10, 1) / DAY_MS) // never edit: renumbers every daily
export const dayOf = (ms) => Math.floor(ms / DAY_MS)
export const numberOf = (day) => day - FIRST_DAY + 1
export const dateOf = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10)

export class StreakInputError extends Error {
    constructor(code, message) {
        super(message)
        this.code = code
    }
}

const COLUMNS = 'current_streak, best_streak, last_solve_day, last_daily_number, total_solved'

/** What the client sees. `current` is 0 once the streak is broken (no solve today or yesterday), like the page shows it. */
export function toPublic(row, today) {
    if (!row) return null
    const last = Number.isInteger(row.last_solve_day) ? row.last_solve_day : null
    const alive = last != null && last >= today - 1
    return {
        current: alive ? row.current_streak : 0,
        best: row.best_streak,
        lastSolveDay: last,
        lastSolveDate: last != null ? dateOf(last) : null,
        lastDailyNumber: row.last_daily_number ?? null,
        totalSolved: row.total_solved,
        solvedToday: last != null && last >= today,
    }
}

export async function getStreak(db, uid) {
    const { data, error } = await db.from('daily_streaks').select(COLUMNS).eq('user_id', uid).maybeSingle()
    if (error) throw new Error(`daily_streaks read failed: ${error.message}`)
    return data || null
}

/** Records "solved Daily #number on date". Only today's date and today's number are accepted (UTC). */
export async function recordSolve(db, uid, { date, number }, now = Date.now()) {
    const today = dayOf(now)
    if (date !== dateOf(today)) throw new StreakInputError('not_today', `date must be today (${dateOf(today)} UTC)`)
    if (number !== numberOf(today)) throw new StreakInputError('wrong_number', `today's daily is #${numberOf(today)}`)
    const { data, error } = await db.rpc('record_daily_solve', { p_user_id: uid, p_day: today, p_number: number })
    if (error || !data) throw new Error(`record_daily_solve failed: ${error?.message || 'no result'}`)
    return { counted: data.counted === true, row: data, today }
}

const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null)

/**
 * One-time carry-over of a browser's local streak, only when the account has no row yet. Values are bounded by how many
 * dailies have existed (no streak longer than the daily itself), a last solve must be a real past day, and a streak
 * whose last solve is before yesterday comes over as 0 (its best is kept). Returns { imported, row }.
 */
export async function importLocal(db, uid, local, now = Date.now()) {
    const today = dayOf(now)
    const cap = numberOf(today)
    const last = Number.isInteger(local?.lastSolveDay) && local.lastSolveDay >= FIRST_DAY && local.lastSolveDay <= today ? local.lastSolveDay : null
    let current = Math.min(count(local?.current) ?? 0, cap)
    if (last == null || last < today - 1) current = 0
    const best = Math.max(current, Math.min(count(local?.best) ?? 0, cap))
    const totalSolved = Math.max(current, Math.min(count(local?.totalSolved) ?? 0, cap))
    if (last == null && best === 0) throw new StreakInputError('nothing_to_import', 'no local streak to import')
    const row = {
        user_id: uid,
        current_streak: current,
        best_streak: best,
        last_solve_day: last,
        last_daily_number: last != null ? numberOf(last) : null,
        total_solved: totalSolved,
        source: 'import',
    }
    const { data, error } = await db.from('daily_streaks').upsert(row, { onConflict: 'user_id', ignoreDuplicates: true }).select(COLUMNS)
    if (error) throw new Error(`daily_streaks import failed: ${error.message}`)
    if (Array.isArray(data) && data.length) return { imported: true, row: data[0], today }
    return { imported: false, row: await getStreak(db, uid), today }
}
