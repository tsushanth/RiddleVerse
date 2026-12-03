package com.kreativekoala.riddleverse

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Guards where the Play review ask lives: on result screens that stay, never on a screen that closes itself. */
class RatingMomentsTest {
    private val src = File("src/main/java/com/kreativekoala/riddleverse")
    private fun text(name: String) = File(src, name).readText()

    @Test fun aResultWithARightAnswerCounts() =
        assertTrue(RatingMoments.countsAsSuccess(isResult = true, correctAnswers = 1, cutShort = false))

    @Test fun nothingRightDoesNotCount() =
        assertFalse(RatingMoments.countsAsSuccess(isResult = true, correctAnswers = 0, cutShort = false))

    @Test fun aSetCutShortByAFailedFetchDoesNotCount() =
        assertFalse(RatingMoments.countsAsSuccess(isResult = true, correctAnswers = 4, cutShort = true))

    @Test fun nonResultScreensDoNotCount() =
        assertFalse(RatingMoments.countsAsSuccess(isResult = false, correctAnswers = 4, cutShort = false))

    @Test fun thePuzzleScreenNeverAsks() {
        val puzzle = text("PuzzleActivity.kt")
        assertFalse(puzzle.contains("RatingKit.trackAction"))
        assertFalse(puzzle.contains("askIfPending"))
    }

    @Test fun bothResultScreensAsk() {
        assertTrue(text("DailyCompletionScreen.kt").contains("AskForRatingWhenSettled"))
        assertTrue(text("DailyPuzzleUi.kt").contains("AskForRatingWhenSettled"))
    }

    @Test fun theFetchErrorPathMarksTheSetAsCutShort() =
        assertTrue(text("PuzzleCompletionHandler.kt").contains("endedByFetchError = true"))
}
