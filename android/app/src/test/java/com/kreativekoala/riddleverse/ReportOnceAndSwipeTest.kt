package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Android 210: one result per puzzle, Symbol Swipe gestures and the Real or AI fixes. */
class ReportOnceAndSwipeTest {

    private fun main(path: String) = listOf(File("src/main/$path"), File("app/src/main/$path")).first { it.exists() }
    private fun src(name: String) = main("java/com/kreativekoala/riddleverse/$name").readText()

    @Test fun aPuzzleReportsOnlyOnce() {
        val once = PuzzleReportOnce()
        assertFalse(once.reported)
        assertTrue(once.claim())
        assertTrue(once.reported)
        assertFalse(once.claim())
        assertFalse(once.claim())
    }

    @Test fun completionHandlerChecksTheGuardBeforeAnythingElse() {
        val s = src("PuzzleCompletionHandler.kt")
        val body = s.substringAfter("fun handlePuzzleCompletion(")
        val guard = body.indexOf("if (!reportOnce.claim())")
        assertTrue("guard missing", guard >= 0)
        assertTrue("guard must run before the result is logged", guard < body.indexOf("PuzzleEvents.puzzleFinished"))
        assertTrue("guard must run before flow progression", guard < body.indexOf("handleFlowProgression()"))
        // One handler per puzzle screen: created once per PuzzleActivity composition, never per call.
        assertTrue(src("PuzzleScreen.kt").contains("remember {\n        PuzzleCompletionHandler(viewModel, context, onComplete)"))
    }

    @Test fun symbolSwipeNoLongerReportsFromTheStatsCallback() {
        val s = src("AdaptiveSymbolSwipePuzzleScreen.kt")
        val callback = s.substringAfter("UnifiedSessionCompletionHandler(").substringAfter("currentDifficulty = currentDifficultyLevel")
            .substringBefore("@Composable")
        assertFalse(callback.substringBefore("SymbolSwipeLoss(").contains("onGameComplete("))
        assertFalse(s.contains("result.shouldShowRanking"))
        // A loss shows the card first; the result is reported from it once.
        assertTrue(s.contains("SymbolSwipeLoss.Kind.TIME_UP"))
        assertTrue(s.contains("SymbolSwipeLoss.Kind.OUT_OF_LIVES"))
        assertTrue(s.contains("if (lossReported) return"))
        assertFalse(s.substringAfter("fun SymbolSwipeLossCard").contains("Confetti", ignoreCase = true))
    }

    @Test fun swipeIsJudgedInDpAndAcceptsFlicks() {
        assertEquals(0, SwipeGesture.direction(59f, 0f))
        assertEquals(1, SwipeGesture.direction(60f, 0f))
        assertEquals(-1, SwipeGesture.direction(-75f, 0f))
        // A short fast flick counts, in the direction it went.
        assertEquals(1, SwipeGesture.direction(20f, 900f))
        assertEquals(-1, SwipeGesture.direction(-20f, -900f))
        // A flick that reverses, or one that barely moved, does not.
        assertEquals(0, SwipeGesture.direction(20f, -900f))
        assertEquals(0, SwipeGesture.direction(8f, 2000f))
        assertEquals(0, SwipeGesture.direction(30f, 300f))
        // Snapped back after a real attempt: hint. A tap or tiny wobble: no hint.
        assertTrue(SwipeGesture.needsFurtherHint(30f, 300f))
        assertFalse(SwipeGesture.needsFurtherHint(5f, 0f))
        assertFalse(SwipeGesture.needsFurtherHint(70f, 0f))
    }

    @Test fun progressDotsShowWrongAnswersInRed() {
        val results = listOf(true, false, true)
        assertEquals(SwipeDot.RIGHT, swipeDotState(0, 3, results))
        assertEquals(SwipeDot.WRONG, swipeDotState(1, 3, results))
        assertEquals(SwipeDot.CURRENT, swipeDotState(3, 3, results))
        assertEquals(SwipeDot.TODO, swipeDotState(4, 3, results))
    }

    @Test fun realOrAiAsksForTheRealPhotoAndScoresItTheRightWayRound() {
        val s = src("WhichIsRealScreen.kt")
        assertFalse(s.contains("userWasCorrect = !userWasCorrect"))
        assertFalse(s.contains("Which image is AI-generated?"))
        assertTrue(s.contains("R.string.roai_question"))
        assertTrue(s.contains("R.string.roai_bonus"))
        assertEquals(R.string.roai_image_a, realOrAiImageLabel("image_a"))
        assertEquals(R.string.roai_image_b, realOrAiImageLabel("image_b"))
        val res = listOf(File("src/main/res"), File("app/src/main/res")).first { it.exists() }
        val xml = File(res, "values/strings_swipe_realai.xml").readText()
        assertTrue(xml.contains(">Which one is the real photo?<"))
        assertTrue(xml.contains("Why did you think this was the real photo?"))
        assertTrue(xml.contains(">The real photo was %1\$s.<"))
    }

    @Test fun realOrAiHasNoMadeUpCommunityNumbers() {
        val s = src("WhichIsRealScreen.kt")
        assertFalse(s.contains("helpfulVotes"))
        assertFalse(s.contains("found this helpful"))
        assertFalse(s.contains("Learn from Community Insights"))
    }

    @Test fun realOrAiWelcomeScrollsHasOneStatusBarGapAndShowsOncePerSession() {
        val s = src("WhichIsRealScreen.kt")
        val welcome = s.substringAfter("fun WhichIsRealWelcomeScreen(").substringBefore("fun BulletPoint(")
        assertTrue(welcome.contains("WindowInsets.safeDrawing"))
        assertFalse(welcome.contains("statusBarsPadding()"))
        assertTrue(welcome.contains("verticalScroll("))
        assertTrue(s.contains("mutableStateOf(!RealOrAiWelcome.shown)"))
        assertTrue(s.contains("RealOrAiWelcome.shown = true"))
    }
}
