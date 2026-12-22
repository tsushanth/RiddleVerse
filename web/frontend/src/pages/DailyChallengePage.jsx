// /daily for signed-in players: today's daily puzzle (the same one as the public /play/daily) inside the app layout.
// A solve that counts for today also advances the app's streak (and its milestone coin rewards) and pays the usual
// 10 coins for a correct answer. The daily streak is kept on the account (POST /api/daily-streak/solve), and the
// coins are paid only when the account's solve counts, so solving again on a second device earns nothing. Signed-out visitors are sent to /play/daily by the route (App.jsx).
//
// This page used to list "today's puzzles" from GET /api/daily-puzzles. That route serves the Android per-topic daily
// sets and needs ?email=&topic=, which the web never sent, so it always answered 400 "Missing email or topic
// parameter" and the page showed "No daily puzzles available right now".
import { useCallback, useMemo } from 'react'
import { useGameContext } from '../context/GameContext'
import { DailyChallenge } from './DailyPage'
import { API_BASE_URL, getAuthHeaders } from '../services/api'
import { createStreakClient } from '../daily/dailyStreakSync.js'

export const DAILY_SOLVE_COINS = 10

export default function DailyChallengePage() {
  const { incrementStreak, addCoins } = useGameContext()

  const onCountedSolve = useCallback(({ number }) => {
    addCoins(DAILY_SOLVE_COINS, `Daily puzzle #${number} solved`)
    incrementStreak()
  }, [addCoins, incrementStreak])
  const sync = useMemo(
    () => ({ client: createStreakClient({ fetchImpl: (...a) => fetch(...a), base: API_BASE_URL, headers: getAuthHeaders }) }),
    []
  )

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-24 text-white">
      <DailyChallenge inApp onCountedSolve={onCountedSolve} sync={sync} />
    </div>
  )
}
