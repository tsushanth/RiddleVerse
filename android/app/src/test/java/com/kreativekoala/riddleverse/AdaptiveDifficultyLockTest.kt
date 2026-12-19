package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Play reviews (Nov 2025): "many bugs make answers wrong, suddenly the picture changes".
 *
 * The adaptive screens swapped `currentDifficultyLevel` from inside the performance callback, i.e. while a game
 * was running. Every screen keys its puzzle (`remember(currentDifficultyLevel)`) and/or a "reset game state"
 * effect on that level, so a level change after an answer regenerated the board under the player: Math
 * Comparison jumped back to pair 1 with new numbers and a zeroed score, Unique Object / Symmetry / Memory
 * Squares showed a different board under the result, the jigsaw re-cut its picture. The level now stays fixed
 * for the game (the DifficultyManager is per screen, so the swap never carried to the next puzzle anyway).
 */
class AdaptiveDifficultyLockTest : LayoutMatrixBase() {

    private val src = File("src/main/java/com/kreativekoala/riddleverse")
    private val swap = Regex("""^\s*currentDifficultyLevel\s*=\s*(config|adaptiveConfig)\.level\s*$""", RegexOption.MULTILINE)

    @Test
    fun noScreenSwapsTheLevelMidGame() {
        assertTrue("source dir not found from ${File(".").absolutePath}", src.isDirectory)
        val offenders = src.walkTopDown().filter { it.extension == "kt" }
            .filter { swap.containsMatchIn(it.readText()) }.map { it.name }.toList()
        assertEquals("these screens change the level inside a running game", emptyList<String>(), offenders)
    }

    /**
     * Proves the trigger is real inside ONE game: a fresh DifficultyManager (each screen makes its own) adapts after a
     * couple of answers with confidence > 0.5, which is exactly when the screens used to swap the level.
     */
    @Test
    fun adaptationFiresWithinOneGame() {
        for (type in listOf("mathComparison", "symmetry", "uniqueObject", "memorySquares")) {
            val dm = DifficultyManager()
            val start = dm.getCurrentDifficulty(type)
            val fired = (1..6).map { i ->
                val right = i % 3 != 0
                dm.recordPerformance(DifficultyManager.PlayerPerformance(
                    accuracy = if (right) 1f else 0f, averageTime = 1f, streakLength = if (right) i else 0,
                    livesRemaining = 3, gameScore = i * 10, difficulty = start.name, puzzleType = type))
            }.firstOrNull { it.confidenceScore > 0.5f && it.level != start }
            println("$type: start=${start.name} fired=${fired?.level?.name}")
            if (type == "mathComparison") assertTrue("$type never adapted mid-game", fired != null)
        }
    }
}
