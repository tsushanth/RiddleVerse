// The signed-in account's daily puzzle streak (services/dailyStreaks.js). Every route needs the account's own token
// (Authorization: Bearer <Firebase or Supabase ID token>); there is no streak for signed-out players.
//   GET  /api/daily-streak          -> { streak }            (streak null when the account has never solved)
//   POST /api/daily-streak/solve    { date, number } -> { counted, streak }   today's UTC date and Daily number only
//   POST /api/daily-streak/import   { current, best, lastSolveDay, totalSolved } -> { imported, streak }   once, no row yet
import express from 'express'
import { supabase } from '../config/database.js'
import { verifiedCaller } from '../middleware/callerIdentity.js'
import { getStreak, recordSolve, importLocal, toPublic, dayOf, StreakInputError } from '../services/dailyStreaks.js'

export function createDailyStreakRouter(deps = {}) {
    const d = { db: supabase, caller: verifiedCaller, now: () => Date.now(), ...deps }
    const router = express.Router()

    const signedIn = async (req, res) => {
        const caller = await d.caller(req)
        if (!caller) res.status(401).json({ success: false, error: 'Authentication required' })
        return caller
    }
    const failed = (res, stage, e) => {
        if (e instanceof StreakInputError) return res.status(400).json({ success: false, error: e.code, message: e.message })
        console.error(`[DailyStreak] ${stage} failed: ${e.message}`)
        return res.status(503).json({ success: false, error: 'streak_unavailable', retryable: true })
    }

    router.get('/', async (req, res) => {
        const caller = await signedIn(req, res)
        if (!caller) return
        try {
            const row = await getStreak(d.db, caller.uid)
            return res.json({ success: true, streak: toPublic(row, dayOf(d.now())) })
        } catch (e) {
            return failed(res, 'read', e)
        }
    })

    router.post('/solve', express.json({ limit: '4kb' }), async (req, res) => {
        const caller = await signedIn(req, res)
        if (!caller) return
        try {
            const { date, number } = req.body || {}
            const out = await recordSolve(d.db, caller.uid, { date, number }, d.now())
            return res.json({ success: true, counted: out.counted, streak: toPublic(out.row, out.today) })
        } catch (e) {
            return failed(res, 'solve', e)
        }
    })

    router.post('/import', express.json({ limit: '4kb' }), async (req, res) => {
        const caller = await signedIn(req, res)
        if (!caller) return
        try {
            const out = await importLocal(d.db, caller.uid, req.body || {}, d.now())
            return res.json({ success: true, imported: out.imported, streak: toPublic(out.row, out.today) })
        } catch (e) {
            return failed(res, 'import', e)
        }
    })

    return router
}

export default createDailyStreakRouter()
