package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Test

class ImageVortexDifficultyTest {
    private fun level(name: String) = getDifficultyFromString(name)

    @Test fun lostGameStepsDownOneLevel() {
        assertEquals("Hard", difficultyAfterGame(level("Expert"), success = false, correctAnswers = 1, sequenceLength = 10))
        assertEquals("Medium", difficultyAfterGame(level("Hard"), success = false, correctAnswers = 0, sequenceLength = 10))
        assertEquals("Easy", difficultyAfterGame(level("Medium"), success = false, correctAnswers = 0, sequenceLength = 10))
        assertEquals("Beginner", difficultyAfterGame(level("Easy"), success = false, correctAnswers = 0, sequenceLength = 10))
    }

    @Test fun lostGameNeverGoesBelowBeginner() {
        assertEquals("Beginner", difficultyAfterGame(level("Beginner"), success = false, correctAnswers = 0, sequenceLength = 10))
    }

    @Test fun lostGameStepsDownEvenWithManyCorrectAnswers() {
        assertEquals("Easy", difficultyAfterGame(level("Medium"), success = false, correctAnswers = 9, sequenceLength = 10))
    }

    @Test fun strongWinStepsUpOneLevelAndStaysAtExpert() {
        assertEquals("Easy", difficultyAfterGame(level("Beginner"), success = true, correctAnswers = 8, sequenceLength = 10))
        assertEquals("Expert", difficultyAfterGame(level("Hard"), success = true, correctAnswers = 10, sequenceLength = 10))
        assertEquals("Expert", difficultyAfterGame(level("Expert"), success = true, correctAnswers = 10, sequenceLength = 10))
    }

    @Test fun weakWinKeepsTheLevel() {
        assertEquals("Medium", difficultyAfterGame(level("Medium"), success = true, correctAnswers = 7, sequenceLength = 10))
    }

    @Test fun previousDifficultyWalksTheWholeLadder() {
        assertEquals(
            listOf("Hard", "Medium", "Easy", "Beginner", "Beginner"),
            listOf("Expert", "Hard", "Medium", "Easy", "Beginner").map { getPreviousDifficulty(level(it)) }
        )
    }
}
