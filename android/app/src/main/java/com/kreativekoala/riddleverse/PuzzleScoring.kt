package com.kreativekoala.riddleverse

/**
 * Points for one correct answer in the question-and-answer games (Math, Trivia, Story Puzzle and the other screens that
 * report through PuzzleViewModel.handlePuzzleCompletion). Pure, so tutorials and tests can quote the same numbers.
 * A wrong answer scores 0 and resets the streak (in PuzzleViewModel); [streak] already counts this answer.
 */
object PuzzleScoring {
    fun basePoints(difficulty: String): Int = when (difficulty.lowercase()) {
        "easy" -> 50
        "medium" -> 100
        "hard" -> 150
        "expert" -> 200
        else -> 100
    }

    /** Seconds limits of the speed bonus tiers and their share of the base points. */
    val SPEED_TIERS: List<Pair<Int, Double>> = listOf(10 to 0.6, 20 to 0.4, 30 to 0.2, 45 to 0.1)

    /** Correct answers in a row needed for each streak bonus tier, and its share of the base points. */
    val STREAK_TIERS: List<Pair<Int, Double>> = listOf(10 to 0.3, 5 to 0.2, 3 to 0.1)

    const val MIN_POINTS = 10

    fun points(difficulty: String, timeSpentSeconds: Int, inTime: Boolean, streak: Int): Int {
        val base = basePoints(difficulty)
        val timeBonus = SPEED_TIERS.firstOrNull { timeSpentSeconds <= it.first }?.let { (base * it.second).toInt() } ?: 0
        val inTimeModifier = if (inTime) 0 else -(base * 0.15).toInt() // -15% for overtime
        val streakBonus = STREAK_TIERS.firstOrNull { streak >= it.first }?.let { (base * it.second).toInt() } ?: 0
        return maxOf(MIN_POINTS, base + timeBonus + inTimeModifier + streakBonus)
    }
}
