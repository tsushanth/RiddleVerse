package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The flag-off guarantee, on the real WinnableFirst code with a real SharedPreferences: at percent 0 nothing in the winnable
 * change picks different games, stores anything, sends an event, starts background work or calls the network. The "on" tests
 * at the bottom prove the checks are not vacuous (the same calls do act once the percent is raised).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class WinnableFirstOffTest {
    private lateinit var app: Application
    private val sent = mutableListOf<Pair<String, String>>()
    private var backgroundJobs = 0

    private fun g(type: String) = GameRef(type, type, "Logic", false)
    private val registry = listOf("crowns", "trail", "linkup", "riddles", "wordhive", "sudoku", "anagram", "wordguess").map { g(it) }
    private val legacy = listOf(ForYouPick(g("sudoku"), ForYouReason.QUICK_START), ForYouPick(g("trail"), ForYouReason.QUICK_START))

    private fun prefsFile() = File(File(app.applicationInfo.dataDir, "shared_prefs"), "winnable_first_v1.xml")
    private fun winnablePrefs() = app.getSharedPreferences("winnable_first_v1", Context.MODE_PRIVATE)
    private fun fileSays(p: Int?) = if (p == null) """{"supporter_offer": false}""" else """{"supporter_offer": false, "winnable_first_percent": $p}"""

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        WinnableFirst.resetForTest()
        sent.clear(); backgroundJobs = 0
        WinnableFirst.events = { t, l -> sent += t to l }
        WinnableFirst.installId = { "install-1" }
        WinnableFirst.background = { r -> backgroundJobs++; r.run() }
    }

    private fun assertNothingStoredOrSent() {
        assertTrue("events: $sent", sent.isEmpty())
        assertTrue("prefs: ${winnablePrefs().all}", winnablePrefs().all.isEmpty())
        assertFalse("prefs file was created", prefsFile().exists())
        assertEquals("background jobs", 0, backgroundJobs)
    }

    // ---- flag off ----

    @Test fun offIsTheDefault() {
        assertEquals(0, WinnableFirst.percentInMemory())
        assertEquals(0, WinnableFirst.percent(app))
        assertFalse(WinnableFirst.experimentActive(app))
        assertFalse(WinnableFirst.isOn(app))
        assertNothingStoredOrSent()
    }

    @Test fun fileSayingZeroOrNothingStoresNothing() {
        WinnableFirst.applyFlagsBody(app, fileSays(0))
        WinnableFirst.applyFlagsBody(app, fileSays(null))
        WinnableFirst.applyFlagsBody(app, null)
        WinnableFirst.applyFlagsBody(app, "not json at all")
        WinnableFirst.warm(app)
        assertEquals(0, WinnableFirst.percentInMemory())
        assertNothingStoredOrSent()
    }

    @Test fun dailyIsTodaysLevelAndLeavesNoTrace() {
        assertEquals("Medium", WinnableFirst.dailyDifficulty(app, 20_400, "sudoku"))
        assertEquals("Medium", WinnableFirst.dailyDifficulty(app, 20_400, "sudoku"))
        assertEquals(DailyPuzzleSchedule.DIFFICULTY, WinnableFirst.dailyDifficulty(app, 20_401, "trail"))
        assertTrue(WinnableFirst.solveProps(app, 20_400).isEmpty())
        assertNothingStoredOrSent()
    }

    @Test fun winsAreNotRecordedAndNoWorkIsScheduled() {
        WinnableFirst.markWon(app, "sudoku")
        WinnableFirst.markWon(app, "riddles")
        assertNothingStoredOrSent()
    }

    @Test fun newRowIsTheSameListInstance() {
        val row = registry
        assertSame(row, WinnableFirst.newGamesRow(app, row))
        assertNothingStoredOrSent()
    }

    @Test fun forYouPicksAreTheLegacyListAndNoSource() {
        val r = WinnableFirst.forYouPicks(app, legacy, registry)
        assertSame(legacy, r.picks)
        assertNull(r.measuredSource)
        assertNothingStoredOrSent()
    }

    @Test fun everyReportingEntryPointIsSilent() {
        WinnableFirst.once(app, "arm_on", "app")
        WinnableFirst.noteArm(app)
        WinnableFirst.noteNewRowLead(app, true, "riddles")
        WinnableFirst.noteNewRowLead(app, false, "riddles")
        WinnableFirst.noteSuggestion(app, true, "riddles")
        WinnableFirst.noteSuggestion(app, false, "riddles")
        WinnableFirst.suggestionTap(true, "riddles")
        WinnableFirst.suggestionTap(false, "riddles")
        assertNothingStoredOrSent()
    }

    @Test fun afterARolloutIsPulledBackToZeroItIsOffAgain() {
        WinnableFirst.applyFlagsBody(app, fileSays(100))
        assertEquals(100, WinnableFirst.percentInMemory())
        WinnableFirst.applyFlagsBody(app, fileSays(0))
        assertEquals(0, WinnableFirst.percentInMemory())
        assertEquals(0, WinnableFirst.percent(app))
        sent.clear(); backgroundJobs = 0
        assertEquals("Medium", WinnableFirst.dailyDifficulty(app, 20_402, "sudoku"))
        assertSame(registry, WinnableFirst.newGamesRow(app, registry))
        assertSame(legacy, WinnableFirst.forYouPicks(app, legacy, registry).picks)
        WinnableFirst.markWon(app, "sudoku")
        assertTrue(sent.isEmpty())
        assertEquals(0, backgroundJobs)
    }

    @Test fun theWinnableCodeHasNoNetworkAccessOfItsOwn() {
        val src = File("src/main/java/com/kreativekoala/riddleverse/WinnableFirst.kt").readText()
        for (needle in listOf("okhttp", "HttpClientProvider", "newCall", "HttpURLConnection", "java.net.")) {
            assertFalse("WinnableFirst.kt mentions $needle", src.lines().filterNot { it.trim().startsWith("*") || it.trim().startsWith("//") }.any { needle in it })
        }
    }

    @Test fun theRemoteValueRidesOnTheFetchTheSupporterFlagAlreadyMakes() {
        val supporter = File("src/main/java/com/kreativekoala/riddleverse/Supporter.kt").readText()
        assertTrue(supporter.contains("WinnableFirst.applyFlagsBody(c, body)"))
        val retention = File("src/main/java/com/kreativekoala/riddleverse/Retention.kt").readText()
        assertFalse(retention.contains("refreshRemote"))
    }

    // ---- flag on: the same calls act, so the checks above are not vacuous ----

    private fun turnOn(percent: Int = 100) {
        WinnableFirst.applyFlagsBody(app, fileSays(percent))
        assertEquals(percent, WinnableFirst.percentInMemory())
    }

    @Test fun onDailyIsEasyForAGameNeverWonAndIsPinnedAndReported() {
        turnOn()
        assertEquals("Easy", WinnableFirst.dailyDifficulty(app, 20_400, "sudoku"))
        assertEquals("Easy", WinnableFirst.dailyDifficulty(app, 20_400, "sudoku"))
        assertEquals(listOf("sudoku" to "daily_easy"), sent)
        assertEquals("20400:Easy", winnablePrefs().getString(DailyDifficulty.PIN_KEY, null))
        assertEquals(mapOf("difficulty" to "easy"), WinnableFirst.solveProps(app, 20_400))
        assertTrue(WinnableFirst.solveProps(app, 20_401).isEmpty())
    }

    @Test fun onBeforeTheInstallIdExistsNothingIsPinnedOrSent() {
        turnOn()
        WinnableFirst.installId = { null }
        assertEquals("Medium", WinnableFirst.dailyDifficulty(app, 20_400, "sudoku"))
        WinnableFirst.noteArm(app)
        assertTrue(sent.isEmpty())
        assertNull(winnablePrefs().getString(DailyDifficulty.PIN_KEY, null))
    }

    @Test fun onWinsAreRecordedOffTheCallingThread() {
        turnOn()
        WinnableFirst.markWon(app, "sudoku")
        assertEquals(1, backgroundJobs)
        assertTrue("sudoku" in winnablePrefs().getStringSet("won_types", emptySet())!!)
        WinnableFirst.markWon(app, StarterPuzzle.TELEMETRY_TYPE)
        WinnableFirst.markWon(app, PuzzleEventsClient.APP_PUZZLE_TYPE)
        assertEquals(1, backgroundJobs)
    }

    @Test fun onAWonGameGetsTheNormalDaily() {
        turnOn()
        WinnableFirst.markWon(app, "sudoku")
        assertEquals("Medium", WinnableFirst.dailyDifficulty(app, 20_403, "sudoku"))
        assertEquals(listOf("sudoku" to "daily_medium"), sent)
    }

    @Test fun onTheNewRowIsShortenedAndTheGroupIsReportedOnce() {
        turnOn()
        val row = WinnableFirst.newGamesRow(app, registry)
        assertNotSame(registry, row)
        assertEquals("riddles", row.first().type)
        assertTrue(row.none { FirstSessionStats.isBlocked(it.type) })
        WinnableFirst.newGamesRow(app, registry)
        assertEquals(listOf("app" to "arm_on", "riddles" to "newrow_on"), sent)
    }

    @Test fun onForYouComesFromTheMeasuredList() {
        turnOn()
        val r = WinnableFirst.forYouPicks(app, legacy, registry)
        assertEquals(true, r.measuredSource)
        assertNotSame(legacy, r.picks)
        assertTrue(r.picks.none { FirstSessionStats.isBlocked(it.game.type) })
        assertEquals(1, sent.count { it.second == "sug_measured" })
        WinnableFirst.suggestionTap(true, "riddles")
        assertTrue(("riddles" to "sug_tap_measured") in sent)
    }

    @Test fun partialRolloutMeasuresTheComparisonGroupToo() {
        turnOn(1)
        var off = 0
        for (i in 0 until 200) {
            WinnableFirst.installId = { "install-$i" }
            if (!WinnableFirst.isOn(app)) off++
        }
        assertTrue("almost everyone is outside a 1 percent group", off > 180)
        WinnableFirst.installId = { (0 until 1000).map { "x$it" }.first { !WinnableArm.inArm(it, 1) } }
        assertSame(legacy, WinnableFirst.forYouPicks(app, legacy, registry).picks)
        assertEquals(1, sent.count { it.second == "sug_legacy" })
    }
}
