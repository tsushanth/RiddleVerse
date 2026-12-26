package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized
import java.io.File

/**
 * About 25 puzzle wrappers called handlePuzzleCompletion(true, true, score) whatever the screen reported, so every lost
 * round (out of hearts, time up, wrong answer) was recorded as a win in session stats, streaks, scores and analytics.
 * Each wrapper now passes the screen's own result through RoundOutcomeRelay.
 */
class RoundWinFlagTest {

    private data class Reported(val isCorrect: Boolean, val inTime: Boolean, val score: Int)

    private fun RoundOutcomeRelay.finish(score: Int): Reported {
        var reported: Reported? = null
        complete(score) { c, t, s -> reported = Reported(c, t, s) }
        return reported!!
    }

    // Memory Squares: hearts, time limit and a submit button, so losses certainly happen.

    @Test fun memorySquaresSubmitRule() {
        assertTrue(memorySquaresSubmitWon(correctCount = 4, incorrectCount = 0, targetCount = 4))
        assertFalse("a missed target loses", memorySquaresSubmitWon(correctCount = 3, incorrectCount = 0, targetCount = 4))
        assertFalse("a wrong square loses", memorySquaresSubmitWon(correctCount = 4, incorrectCount = 1, targetCount = 4))
    }

    @Test fun memorySquaresWonGridIsRecordedAsAWin() {
        val relay = RoundOutcomeRelay()
        relay.record(memorySquaresSubmitWon(4, 0, 4)) // onSubmitAnswer(isCorrect) before fetchNextPuzzle
        assertEquals(Reported(true, true, 120), relay.finish(120))
    }

    @Test fun memorySquaresWrongGridIsRecordedAsALoss() {
        val relay = RoundOutcomeRelay()
        relay.record(memorySquaresSubmitWon(3, 1, 4))
        assertEquals(Reported(false, true, 15), relay.finish(15))
    }

    @Test fun memorySquaresOutOfHeartsIsALoss() {
        val relay = RoundOutcomeRelay()
        relay.record(false) // currentLives <= 0 sets isCorrect = false, then the dialog reports it
        assertFalse(relay.finish(0).isCorrect)
    }

    @Test fun memorySquaresTimeUpIsALoss() {
        // The time-up path calls fetchNextPuzzle without onSubmitAnswer: no report is a loss, not a win.
        assertFalse(RoundOutcomeRelay().finish(5).isCorrect)
    }

    // Average: hearts and a timer; onSubmitAnswer only carries the typed number, so the screen reports onRoundResult.

    @Test fun averageAnswerRule() {
        assertTrue(averageAnswerIsCorrect(12.0, 12.0))
        assertTrue(averageAnswerIsCorrect(12.0, 12.4))
        assertTrue(averageAnswerIsCorrect(13.0, 12.5))
        assertFalse(averageAnswerIsCorrect(13.0, 12.4))
        assertFalse("time-up with an empty box submits 0", averageAnswerIsCorrect(0.0, 12.0))
    }

    @Test fun averageWrongAnswerIsRecordedAsALoss() {
        val relay = RoundOutcomeRelay()
        relay.record(averageAnswerIsCorrect(9.0, 12.0)) // onRoundResult(isCorrect) just before fetchNextPuzzle
        assertEquals(Reported(false, true, 40), relay.finish(40))
    }

    @Test fun averageRightAnswerIsRecordedAsAWin() {
        val relay = RoundOutcomeRelay()
        relay.record(averageAnswerIsCorrect(12.0, 12.0))
        assertEquals(Reported(true, true, 90), relay.finish(90))
    }

    @Test fun retryAfterAWrongAnswerReportsTheFinalAttempt() {
        // Division, Conversion and Tip Bubble let a wrong answer retry while hearts remain: the last result counts.
        val relay = RoundOutcomeRelay()
        relay.record(false)
        relay.record(true)
        assertTrue(relay.finish(50).isCorrect)
    }

    // Source checks: the hardcoded win must not come back.

    @Test fun noRoutedWrapperHardcodesAWin() {
        val offenders = mainKotlinFiles()
            .filter { it.name != "ClientSideConversionWrapper.kt" } // not routed from PuzzleScreen; see the PR
            .filter { it.readText().contains("handlePuzzleCompletion(true, true,") }
            .map { it.name }
        assertEquals("wrappers still recording every round as a win", emptyList<String>(), offenders)
    }

    @Test fun cryptoPassesItsResultAsTheWinFlagNotAsInTime() {
        val src = mainFile("CryptoPuzzleScreenWrapper.kt").readText()
        assertTrue(src.contains("handlePuzzleCompletion(isCorrect, true, finalScore)"))
        assertFalse(src.contains("handlePuzzleCompletion(true, isCorrect"))
    }

    @Test fun screensReportTheResultBeforeFetchingTheNextPuzzle() {
        // The relay is read inside fetchNextPuzzle, so a result reported after it would be lost (Word Prefix did this).
        val reversed = Regex("""fetchNextPuzzle\([^)]*\)[^\n]*\n\s*(onSubmitAnswer|onRoundResult)\(""")
        val offenders = RESULT_SCREENS.filter { reversed.containsMatchIn(mainFile(it).readText()) }
        assertEquals(emptyList<String>(), offenders)
    }

    @Test fun rawAnswerScreensReportOnRoundResult() {
        for ((file, calls) in ROUND_RESULT_SCREENS) {
            val src = mainFile(file).readText()
            assertTrue("$file declares onRoundResult", src.contains("onRoundResult: (Boolean) -> Unit = {}"))
            assertEquals("$file onRoundResult calls", calls, Regex("""\bonRoundResult\(""").findAll(src).count())
        }
    }

    companion object {
        val ROUND_RESULT_SCREENS = mapOf(
            "AdaptiveAveragePuzzleScreen.kt" to 2,
            "DivisionScreen.kt" to 2,
            "PercentagePuzzleScreen.kt" to 2,
            "AdaptiveSubtractionPuzzleScreen.kt" to 2,
            "AdaptiveSubscriptionPuzzleScreen.kt" to 1,
            "AdaptiveConversionPuzzleScreen.kt" to 2,
            "AdaptiveMathEstimationScreen.kt" to 1,
            "SwipeWordScreen.kt" to 2,
        )

        val RESULT_SCREENS = ROUND_RESULT_SCREENS.keys + listOf(
            "AdaptiveMemorySquaresPuzzleScreen.kt", "AntonymBalloonPuzzleScreen.kt", "SynonymGroupingPuzzleScreen.kt",
            "MemoryStoryPuzzleScreen.kt", "MemorySequencingPuzzleScreen.kt", "MemoryRetentionPuzzleScreen.kt",
            "GeographyCountriesSelect.kt", "GeographyCitiesSelect.kt", "ColorTextMatchingMemoryGame.kt",
            "CrosswordPuzzleScreen.kt", "WordPrefixPuzzleScreen.kt", "MemoryPreviousPairScreen.kt",
            "AdaptiveContextSwitchPuzzle.kt", "AdaptivePinballDeflectorPuzzleScreen.kt", "AdaptiveImageVortexPuzzleScreen.kt",
            "AdaptiveMathComprisonScreen.kt", "WordSearchPuzzleScreen.kt", "TipBubbleScreen.kt",
            "DiscountPriceOrderingPuzzleScreen.kt", "WordSnakeScreen.kt",
        )

        private val MAIN = "java/com/kreativekoala/riddleverse"

        fun mainFile(name: String): File =
            listOf(File("src/main/$MAIN/$name"), File("app/src/main/$MAIN/$name")).first { it.exists() }

        fun mainKotlinFiles(): List<File> =
            listOf(File("src/main/$MAIN"), File("app/src/main/$MAIN")).first { it.exists() }
                .walkTopDown().filter { it.extension == "kt" }.toList()
    }
}

/** Every wrapper that used to hardcode a win now takes the screen's result from a RoundOutcomeRelay. */
@RunWith(Parameterized::class)
class WrapperUsesRoundOutcomeRelayTest(private val file: String, private val wrapper: String) {

    companion object {
        @JvmStatic
        @Parameterized.Parameters(name = "{1}")
        fun wrappers(): List<Array<String>> = listOf(
            "PuzzleScreenWrapperRemaining.kt" to "AntonymBalloonScreenWrapper",
            "PuzzleScreenWrapperRemaining.kt" to "SynonymGroupingScreenWrapper",
            "PuzzleScreenWrapperRemaining.kt" to "MemoryStoryScreenWrapper",
            "PuzzleScreenWrapperRemaining.kt" to "MemorySequencingScreenWrapper",
            "PuzzleScreenWrapperRemaining.kt" to "MemoryRetentionScreenWrapper",
            "PuzzleScreenWrappers1.kt" to "GeographyCountryScreenWrapper",
            "PuzzleScreenWrappers1.kt" to "GeographyCityScreenWrapper",
            "PuzzleScreenWrappers2.kt" to "ColorTextMatchingScreenWrapper",
            "PuzzleScreenWrappers3.kt" to "CrosswordScreenWrapper",
            "PuzzleScreenWrappers3.kt" to "WordPrefixScreenWrapper",
            "PuzzleScreenWrappers3.kt" to "MemoryPreviousPairScreenWrapper",
            "PuzzleScreenWrappers4.kt" to "ContextSwitchScreenWrapper",
            "PuzzleScreenWrappers4.kt" to "PinballDeflectorScreenWrapper",
            "PuzzleScreenWrappers5.kt" to "MemorySquaresScreenWrapper",
            "PuzzleScreenWrappers5.kt" to "ImageVortexScreenWrapper",
            "PuzzleScreenWrappers5.kt" to "SwipeWordScreenWrapper",
            "PuzzleScreenWrappers7.kt" to "MathComparisonScreenWrapper",
            "PuzzleScreenWrappers7.kt" to "WordSearchScreenWrapper",
            "PuzzleScreenWrappers7.kt" to "MathEstimationScreenWrapper",
            "PuzzleScreenWrappers7.kt" to "TipBubbleScreenWrapper",
            "PuzzleScreenWrappers8.kt" to "AveragesScreenWrapper",
            "PuzzleScreenWrappers8.kt" to "DivisionScreenWrapper",
            "PuzzleScreenWrappersMissing.kt" to "PercentageScreenWrapper",
            "PuzzleScreenWrappersMissing.kt" to "DiscountPriceScreenWrapper",
            "PuzzleScreenWrappersMissing.kt" to "SubscriptionScreenWrapper",
            "PuzzleScreenWrappersMissing.kt" to "ConversionScreenWrapper",
            "PuzzleScreenWrappersMissing.kt" to "SubtractionScreenWrapper",
            "WordSnakeScreenWrapper.kt" to "WordSnakeScreenWrapper",
        ).map { arrayOf(it.first, it.second) }
    }

    private fun body(): String {
        val src = RoundWinFlagTest.mainFile(file).readText()
        val start = src.indexOf("fun $wrapper(")
        check(start >= 0) { "$wrapper not found in $file" }
        val end = Regex("""\n(@Composable|fun |private fun |internal )""").find(src, start + 1)?.range?.first ?: src.length
        return src.substring(start, end)
    }

    @Test fun passesTheScreensResultThrough() {
        val b = body()
        assertTrue("one relay per screen", b.contains("remember { RoundOutcomeRelay() }"))
        assertTrue("records the screen's result",
            b.contains("roundOutcome.record(isCorrect)") || b.contains("onRoundResult = roundOutcome::record"))
        assertTrue("reports it", b.contains("roundOutcome.complete(finalScore, handlePuzzleCompletion)"))
        assertFalse("no hardcoded win", b.contains("handlePuzzleCompletion(true, true"))
    }
}
