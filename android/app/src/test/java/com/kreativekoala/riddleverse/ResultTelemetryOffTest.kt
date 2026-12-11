package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.core.app.ApplicationProvider
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The result_telemetry flag on the real wiring (Robolectric, real SharedPreferences, the real [PuzzleEvents] with a client that
 * records what it would send). Flag off: the result callback is not provided, detail is not recorded, no background check is
 * scheduled, and nothing is written to the flag file. The "on" tests show the same calls do act once the flag is on, so the off
 * checks are not vacuous. (The unflagged score change in PuzzleCompletionHandler is not part of this test; see docs/metrics.md.)
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class ResultTelemetryOffTest {
    @get:Rule val compose = createComposeRule()

    private lateinit var app: Application
    private val bodies = mutableListOf<String>()
    private val puzzle = Puzzle("p-${System.nanoTime()}", "sudoku", "q", "a", "h", "Medium")

    private fun flagsFile() = File(File(app.applicationInfo.dataDir, "shared_prefs"), PrefsFlagStore.FILE + ".xml")
    private fun client() = PuzzleEventsClient(installId = "i-1", appVersion = "t", send = { b, _ -> bodies += b; 200 })
    private fun sent(): String { PuzzleEvents.drainForTest(); return bodies.joinToString("\n") }

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        flagsFile().delete()
        bodies.clear()
    }

    @After fun tearDown() { PuzzleEvents.cancelBackgroundCheckForTest() }

    private fun install(on: Boolean): PuzzleEventsClient {
        val c = client()
        PuzzleEvents.installForTest(c, on)
        return c
    }

    private fun switchOn() { app.getSharedPreferences(PrefsFlagStore.FILE, Context.MODE_PRIVATE).edit().putBoolean("remote_result_telemetry", true).commit() }

    // ---- the callback the dialogs use ----

    @Test fun flagOffLeavesTheResultCallbackAsItWas() {
        var outside: Any? = null
        var inside: Any? = null
        compose.setContent {
            outside = LocalWordResult.current
            ProvideResultReport(puzzle, "sudoku") { inside = LocalWordResult.current }
        }
        compose.waitForIdle()
        assertSame(outside, inside)
        assertFalse("flag file was created", flagsFile().exists())
    }

    @Test fun flagOffADialogResultSendsNothing() {
        val c = install(false)
        compose.setContent {
            ProvideResultReport(puzzle, "sudoku") { ClassicResultDialog(success = true, headline = "h", lines = emptyList(), onContinue = {}, resultScore = 40) }
        }
        compose.waitForIdle()
        assertEquals(0, c.size)
        assertEquals("", sent())
    }

    @Test fun flagOnADialogResultIsReportedWhenItAppears() {
        switchOn()
        val c = install(true)
        PuzzleEvents.puzzleShown(puzzle, "sudoku")
        compose.setContent {
            ProvideResultReport(puzzle, "sudoku") { ClassicResultDialog(success = true, headline = "h", lines = emptyList(), onContinue = {}, resultScore = 40) }
        }
        compose.waitForIdle()
        val out = sent()
        c.flush()
        val all = bodies.joinToString("\n")
        assertTrue(out + all, all.contains("\"type\":\"complete\"") && all.contains("\"score\":40"))
    }

    @Test fun flagOnProvidesADifferentCallback() {
        switchOn()
        var outside: Any? = null
        var inside: Any? = null
        compose.setContent {
            outside = LocalWordResult.current
            ProvideResultReport(puzzle, "sudoku") { inside = LocalWordResult.current }
        }
        compose.waitForIdle()
        assertNotSame(outside, inside)
    }

    // ---- which dialogs report ----

    @Test fun aWinDialogReportsWhenItAppearsAndALossDialogOfTheSpatialShellDoesNot() {
        val got = mutableListOf<Pair<Boolean, Int>>()
        compose.setContent {
            CompositionLocalProvider(LocalWordResult provides { ok, sc -> got += ok to sc }) {
                SpatialResultDialog(success = true, title = "t", detail = "d", primaryLabel = "p", onPrimary = {}, resultScore = 70)
            }
        }
        compose.waitForIdle()
        assertEquals(listOf(true to 70), got)
    }

    @Test fun theSpatialLossDialogIsNotAResult() {
        val got = mutableListOf<Pair<Boolean, Int>>()
        compose.setContent {
            CompositionLocalProvider(LocalWordResult provides { ok, sc -> got += ok to sc }) {
                SpatialResultDialog(success = false, title = "t", detail = "d", primaryLabel = "Try again", onPrimary = {})
            }
        }
        compose.waitForIdle()
        assertTrue("a retryable loss must not be final: $got", got.isEmpty())
    }

    @Test fun aClassicLossDialogReportsTheLoss() {
        val got = mutableListOf<Pair<Boolean, Int>>()
        compose.setContent {
            CompositionLocalProvider(LocalWordResult provides { ok, sc -> got += ok to sc }) {
                ClassicResultDialog(success = false, headline = "h", lines = emptyList(), onContinue = {})
            }
        }
        compose.waitForIdle()
        assertEquals(listOf(false to 0), got)
    }

    // ---- detail and the background check ----

    @Test fun flagOffDetailIsNotRecordedAndNoBackgroundCheckIsScheduled() {
        val c = install(false)
        PuzzleEvents.puzzleShown(puzzle, "sudoku")
        PuzzleEvents.noteDetail(mistakes = 3, hints = 2, moves = 9)
        PuzzleEvents.puzzleFinished(puzzle, "sudoku", true, 50)
        PuzzleEvents.scheduleBackgroundCheck()
        assertFalse(PuzzleEvents.backgroundCheckPending())
        val before = sent()
        c.flush()
        val all = before + bodies.joinToString("\n")
        assertTrue(all, all.contains("\"type\":\"complete\""))
        assertFalse(all, all.contains("\"mistakes\"") || all.contains("\"hintsUsed\"") || all.contains("\"moves\""))
        assertFalse(flagsFile().exists())
    }

    @Test fun flagOnDetailIsRecordedAndABackgroundCheckIsScheduled() {
        val c = install(true)
        PuzzleEvents.puzzleShown(puzzle, "sudoku")
        PuzzleEvents.noteDetail(mistakes = 3, hints = 2, moves = 9)
        PuzzleEvents.puzzleFinished(puzzle, "sudoku", true, 50)
        PuzzleEvents.scheduleBackgroundCheck()
        assertTrue(PuzzleEvents.backgroundCheckPending())
        PuzzleEvents.drainForTest()
        c.flush()
        val all = bodies.joinToString("\n")
        assertTrue(all, all.contains("\"mistakes\":3") && all.contains("\"hintsUsed\":2") && all.contains("\"moves\":9"))
    }

    // ---- where the flag is read ----

    @Test fun theFlagIsReadOnceOnTheEventsExecutorNotOnTheMainThread() {
        val src = File("src/main/java/com/kreativekoala/riddleverse/PuzzleEvents.kt").readText()
        val reads = Regex("PrefsFlagStore\\.isOn\\(").findAll(src).count()
        assertEquals(1, reads)
        val initClient = src.substring(src.indexOf("private fun initClient"))
        assertTrue(initClient.contains("resultTelemetry = PrefsFlagStore.isOn(app, GameFixFlags.Flag.RESULT_TELEMETRY)"))
    }
}
