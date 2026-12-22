// Shared by the phone games ported in this folder (Symbol Swipe, Pinball Physics, Color Shape Match).
// On the phone these three screens ask DifficultyManager for "symbolSwipe", "pinballDeflector" and "colorShapeMatching",
// keys it has no table for, so all three use its fallback table ("average"): the five rows below, Beginner..Expert, which the
// site plays as Easy..Master. Source: android/.../DifficultyManager.kt (puzzleTypeConfigs["average"]).

export const PHONE_LEVELS = {
  1: { phone: 'Beginner', timeLimit: 60, lives: 5, basePoints: 40, complexity: 0.8 },
  2: { phone: 'Easy', timeLimit: 50, lives: 4, basePoints: 60, complexity: 1.0 },
  3: { phone: 'Medium', timeLimit: 40, lives: 3, basePoints: 80, complexity: 1.2 },
  4: { phone: 'Hard', timeLimit: 35, lives: 2, basePoints: 100, complexity: 1.5 },
  5: { phone: 'Expert', timeLimit: 30, lives: 2, basePoints: 120, complexity: 2.0 },
}

/** 1..5 from the page's level number (or 'easy'|'medium'|'hard' from stored rows). */
export function levelOf(value) {
  const n = Number(value)
  if (Number.isInteger(n) && n >= 1 && n <= 5) return n
  return { easy: 1, medium: 2, hard: 3, expert: 4, master: 5 }[String(value ?? '').toLowerCase()] || 1
}

/** The phone's calculateUnifiedAdaptiveScore (UnifiedAdaptiveIntegration.kt). */
export function unifiedScore({ correct, timeSpentMs, level, challengeComplexity, streak, challengesCompleted, puzzleType }) {
  if (!correct) return 0
  const lv = PHONE_LEVELS[levelOf(level)]
  const base = lv.basePoints
  const complexity = 1 + (challengeComplexity - 1) * 0.15
  const expected = lv.timeLimit / Math.max(1, challengesCompleted)
  const secs = timeSpentMs / 1000
  const speed = secs <= expected * 0.3 ? base * 0.4 : secs <= expected * 0.5 ? base * 0.3 : secs <= expected * 0.7 ? base * 0.2 : secs <= expected ? base * 0.1 : 0
  const streakMul = 1 + streak * 0.1
  const typeBonus = puzzleType === 'colorShapeMatching' || puzzleType === 'colorTextMatching' ? base * 0.2 : base * 0.15
  const per = { 5: base / 8, 4: base / 6, 3: base / 5, 2: base / 4, 1: base / 3 }[lv.lives] || 0
  const lives = lv.lives * Math.floor(per)
  const final = Math.floor(base * complexity * streakMul) + Math.floor(speed) + Math.floor(typeBonus) + lives
  return Math.max(final, Math.floor(base / 4))
}
