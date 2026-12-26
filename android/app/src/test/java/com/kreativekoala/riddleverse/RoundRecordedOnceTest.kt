package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import com.google.gson.Gson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * Player stats get one completion per round, under the puzzle's registry type. The game screens' own feedback
 * (UnifiedFeedbackManager -> ProgressionEngine) used to record every answer as well, under the screen's own spelling:
 * Average twice under "average", Memory Match under "memorysingle" and "memoryprevioussingle", Unique Object under
 * "uniqueObject" and "uniqueobject".
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class RoundRecordedOnceTest {

    private lateinit var context: Application
    private lateinit var stats: UserStatsManager

    @Before fun setUp() {
        context = ApplicationProvider.getApplicationContext()
        stats = UserStatsManager.getInstance(context)
        stats.clearAllData()
    }

    private fun viewModelFor(registryType: String) = PuzzleViewModel().also {
        it.initializeFromIntent(
            Intent()
                .putExtra("puzzle", Gson().toJson(Puzzle("p1", registryType, "q", "a", "h", "Medium")))
                .putExtra("screenType", "qa")
                .putExtra("targetPuzzleCount", 5)
                .putExtra("currentPuzzleNumber", 1),
            context,
        )
    }

    /** One round as the screens play it: the screen's feedback with its own key, then the wrapper's result. */
    private fun playRound(screenKey: String, registryType: String, correct: Boolean) {
        ProgressionEngine(context, stats).processPuzzleCompletion(
            puzzleType = screenKey, isCorrect = correct, score = 0, timeSpentSeconds = 12,
            timeRemaining = 48, totalTime = 60, difficulty = "Medium",
        )
        viewModelFor(registryType).handlePuzzleCompletion(context, correct)
    }

    private fun assertOneCompletion(registryType: String, wins: Int) {
        val all = stats.getAllUserStats().filterValues { it.totalPlays > 0 }
        assertEquals("only the registry type is recorded: $all", setOf(registryType), all.keys)
        assertEquals(1, all.getValue(registryType).totalPlays)
        assertEquals(wins, all.getValue(registryType).wins)
    }

    @Test fun average_oneCompletionPerRound() {
        playRound("average", "average", correct = true)
        assertOneCompletion("average", wins = 1)
    }

    @Test fun memoryMatch_recordedOnlyUnderMemoryPreviousSingle() {
        playRound("memorysingle", "memoryprevioussingle", correct = true)
        assertOneCompletion("memoryprevioussingle", wins = 1)
    }

    @Test fun uniqueObject_recordedOnlyUnderLowerCaseKey() {
        playRound("uniqueObject", "uniqueobject", correct = false)
        assertOneCompletion("uniqueobject", wins = 0)
    }

    @Test fun twoRounds_twoCompletions() {
        playRound("average", "average", correct = true)
        playRound("average", "average", correct = false)
        val s = stats.getPuzzleStats("average")
        assertEquals(2, s.totalPlays)
        assertEquals(1, s.wins)
    }

    @Test fun feedbackStillKeepsDailyActivity() {
        ProgressionEngine(context, stats).processPuzzleCompletion("average", true, 0, 12, 48, 60)
        assertTrue(stats.getDailyActivityData().hasPlayedToday)
        assertTrue(stats.getAllUserStats().values.none { it.totalPlays > 0 })
    }

    @Test fun onlyTheViewModelRecordsCompletions() {
        val main = listOf(File("src/main/java"), File("app/src/main/java")).first { it.exists() }
        val callers = main.walkTopDown().filter { it.isFile && it.extension == "kt" && it.name != "UserStatsManager.kt" }
            .filter { it.readText().contains("recordPuzzleCompletion(") }.map { it.name }.toSet()
        assertEquals(setOf("PuzzleViewModel.kt"), callers)
    }
}

/** Number Sequence reports one result per session: time-up no longer reports a loss before the real result. */
class NumberSequenceResultTest {

    private fun src(): String = listOf(
        File("src/main/java/com/kreativekoala/riddleverse/AdaptiveNumberSequencePuzzleScreen.kt"),
        File("app/src/main/java/com/kreativekoala/riddleverse/AdaptiveNumberSequencePuzzleScreen.kt"),
    ).first { it.exists() }.readText()

    @Test fun timeUpAfterFinishedRounds_isAWinWithTheSessionScore() {
        // The phone check: a Hard session ended on time-up after finishing rounds worth 3030 points.
        assertEquals(NumberSequenceSessionResult(true, 3030), NumberSequenceSessionResult.of(correctRounds = 4, totalScore = 3030))
    }

    @Test fun timeUpBeforeAnyFinishedRound_isALoss() {
        assertEquals(NumberSequenceSessionResult(false, 0), NumberSequenceSessionResult.of(correctRounds = 0, totalScore = 0))
    }

    @Test fun everyEndOfSessionReportsThroughTheOneGuard() {
        val s = src()
        assertFalse("no placeholder loss", s.contains("onGameComplete(false, 10)"))
        // onGameComplete is called in one place only, behind the report-once guard.
        val screen = s.substringAfter("fun AdaptiveNumberSequencePuzzleScreen(").substringAfter("onBack: () -> Unit")
        assertEquals(1, Regex("""onGameComplete\(""").findAll(screen).count())
        val report = screen.substringAfter("fun reportResult()").substringBefore("\n    }")
        assertTrue(report.contains("if (!resultReport.claim()) return"))
        assertTrue(report.contains("NumberSequenceSessionResult.of(correctRounds, totalScore)"))
        // Time-up, out-of-hearts and the session handler all go through it.
        assertTrue(s.substringAfter("if (timeLeft == 0) {").substringBefore("}").contains("reportResult()"))
        assertTrue(s.substringAfter("if (currentHearts == 0 && gameStarted && !gameCompleted) {").substringBefore("\n        }").contains("reportResult()"))
        assertTrue(s.substringAfter("UnifiedSessionCompletionHandler(").substringAfter("{ result ->").substringBefore("}").contains("reportResult()"))
    }

    @Test fun guardReportsOnce() {
        val once = PuzzleReportOnce()
        var reports = 0
        repeat(3) { if (once.claim()) reports++ }
        assertEquals(1, reports)
    }
}
