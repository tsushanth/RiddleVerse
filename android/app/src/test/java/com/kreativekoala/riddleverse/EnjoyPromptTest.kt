package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class EnjoyPromptTest {
    @Test fun hasTextGoesToAnalyticsAsABoolean() {
        assertEquals(mapOf<String, Any>("has_text" to true), EnjoyPrompt.analyticsParams(mapOf("has_text" to "true")))
        assertEquals(mapOf<String, Any>("has_text" to false), EnjoyPrompt.analyticsParams(mapOf("has_text" to "false")))
    }

    @Test fun otherParamsPassThrough() {
        assertEquals(emptyMap<String, Any>(), EnjoyPrompt.analyticsParams(emptyMap()))
        assertEquals(mapOf<String, Any>("x" to "y"), EnjoyPrompt.analyticsParams(mapOf("x" to "y")))
    }

    private val src = File("src/main/java/com/kreativekoala/riddleverse")

    @Test fun askedOnlyFromTheCalmMomentNeverMidPuzzle() {
        val callers = src.walkTopDown().filter { it.extension == "kt" && it.name != "EnjoyPrompt.kt" }
            .filter { it.readText().contains("EnjoyPrompt.maybeShow") }.map { it.name }.toSet()
        assertEquals(setOf("RatingMoments.kt"), callers)
        for (f in listOf("PuzzleActivity.kt", "SplashActivity.kt", "OnboardingActivity.kt")) {
            val file = File(src, f)
            if (file.exists()) assertFalse(f, file.readText().contains("Enjoy"))
        }
    }

    @Test fun placementsAreValidIds() {
        for (p in listOf(EnjoyPrompt.PLACEMENT_RESULT, EnjoyPrompt.PLACEMENT_DAILY_RESULT, EnjoyPrompt.PLACEMENT_HOME)) {
            assertTrue(p, Regex("[a-z0-9_]{1,40}").matches(p))
        }
    }

    @Test fun everyFinishedSetIsAnEnjoyActionButOnlyGoodOnesAskForAReview() {
        assertTrue(RatingMoments.countsForEnjoy(isResult = true, cutShort = false))
        assertFalse(RatingMoments.countsForEnjoy(isResult = true, cutShort = true))
        assertFalse(RatingMoments.countsForEnjoy(isResult = false, cutShort = false))
        assertFalse(RatingMoments.countsAsSuccess(isResult = true, correctAnswers = 0, cutShort = false))
        val completion = File(src, "DailyCompletionScreen.kt").readText()
        assertTrue(completion.contains("if (solveCounts) RatingMoments.recordSolve(this)"))
        assertTrue(completion.contains("RatingMoments.recordEnjoyAction(this)"))
        val moments = File(src, "RatingMoments.kt").readText()
        assertTrue(moments.contains("RatingKit.recordSuccess(context)\n        recordEnjoyAction(context)"))
        assertTrue(File(src, "DailyPuzzleActivity.kt").readText().contains("RatingMoments.recordSolve(context)"))
    }

    @Test fun noEligibilityOverrides() {
        val app = File(src, "MyApplication.kt").readText()
        for (k in listOf("minSuccesses", "minDistinctDays", "totalSuccesses")) assertFalse(k, app.contains(k))
    }
}
