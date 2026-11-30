// "Challenge a friend" state for one /play/<slug> page: the incoming challenge (recipient), the result to share (sender), and the
// events. With `enabled` false it is inert: no state changes, no events, and decorate() returns the page's puzzle untouched.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  buildChallengePuzzle, buildChallengeText, buildGameChallengeUrl, compareTimes, isChallengeGame, isGridGame, levelOfTier,
  parseChallenge, randomSeed31, secondsOf,
} from '../utils/challengeLink.js'

export default function usePlayChallenge({ game, enabled, analytics }) {
  const { search } = useLocation()
  const supported = Boolean(enabled) && isChallengeGame(game.slug)
  // Read once, when the page opens; later query changes inside the page are ignored.
  const initial = useMemo(() => (supported ? parseChallenge(search, game.slug) : null), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [incoming, setIncoming] = useState(initial) // null once the player leaves the challenge
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [mine, setMine] = useState(null) // recipient: { seconds, outcome, diff }
  const [sent, setSent] = useState(null) // sender: { seconds, level, seed }
  const board = useRef(null) // grid games: the board actually on screen { game, tier, seed }

  useEffect(() => {
    if (initial && analytics) analytics.challenge('opened', game.slug, 'link')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const pinned = useMemo(() => {
    if (!incoming) return null
    const p = buildChallengePuzzle(game.slug, incoming.difficulty, incoming.seed)
    // Grid games: fixed board, no level picker, no re-roll, no solution reveal (the Daily mode of the grid renderer).
    return isGridGame(game.slug) ? { ...p, daily: true } : p
  }, [incoming, game.slug])

  /** Takes the page's own puzzle object and returns the one to render. Identity when the feature is off. */
  const decorate = useCallback((base) => {
    if (!supported) return base
    if (pinned) return pinned
    if (isGridGame(game.slug)) {
      return {
        ...base,
        onBoard: (b) => {
          board.current = b
          setSent((s) => (s && (s.seed !== b.seed || s.level !== levelOfTier(b.tier)) ? null : s)) // a new board: the old result no longer applies
        },
      }
    }
    return buildChallengePuzzle(game.slug, base.difficulty, randomSeed31())
  }, [supported, pinned, game.slug])

  /** Call from the page's answer handler. `round` is the tracker's { durationMs } for a counted solve, else undefined. */
  const onAnswer = useCallback((isCorrect, round, puzzle) => {
    if (!supported) return
    if (incoming) {
      if (isCorrect && round && !mine) {
        const seconds = secondsOf(round.durationMs)
        const cmp = seconds == null ? null : compareTimes(seconds, incoming.seconds)
        if (cmp) {
          setMine({ seconds, ...cmp })
          if (analytics) analytics.challenge('completed', game.slug, cmp.outcome)
        }
      } else if (!isCorrect && !mine) {
        setFailed(true)
      }
      return
    }
    if (!(isCorrect && round)) return
    const seconds = secondsOf(round.durationMs)
    if (seconds == null) return
    if (isGridGame(game.slug)) {
      const b = board.current
      const level = b && levelOfTier(b.tier)
      if (b && level) setSent({ seconds, level, seed: b.seed })
    } else if (puzzle && Number.isInteger(puzzle.challengeSeed)) {
      setSent({ seconds, level: puzzle.difficulty, seed: puzzle.challengeSeed })
    }
  }, [supported, incoming, mine, analytics, game.slug])

  const clearSent = useCallback(() => { setSent(null); board.current = null }, [])
  const leave = useCallback(() => { setIncoming(null); setFailed(false); setMine(null); setSent(null) }, [])
  const retry = useCallback(() => { setFailed(false); setAttempt((n) => n + 1) }, [])

  const share = useMemo(() => {
    const src = incoming && mine
      ? { seconds: mine.seconds, level: incoming.difficulty, seed: incoming.seed }
      : !incoming ? sent : null
    if (!supported || !src) return null
    const url = buildGameChallengeUrl({ slug: game.slug, seconds: src.seconds, seed: src.seed, difficulty: src.level })
    if (!url) return null
    return {
      title: `${game.name} challenge`,
      url,
      seconds: src.seconds,
      text: buildChallengeText({ gameName: game.name, difficulty: src.level, seconds: src.seconds, url }),
    }
  }, [supported, incoming, mine, sent, game.slug, game.name])

  const created = useCallback((method) => { if (analytics) analytics.challenge('created', game.slug, method) }, [analytics, game.slug])

  return { enabled: supported, incoming, attempt, failed, mine, share, decorate, onAnswer, clearSent, leave, retry, created }
}
