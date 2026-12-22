package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test
import org.robolectric.annotation.Config
import java.io.File

/**
 * The two flags on the real screens (Robolectric, real SharedPreferences). Flag off: Linkup opens with all sixteen tiles, Word Hive
 * shows today's goal rank, and nothing is stored. Flag on: the same screens open with twelve tiles and the lower goal, and only for
 * a player without a Linkup win. The on tests prove the off checks are not vacuous.
 */
class GentleStartOffTest : LayoutMatrixBase() {
    private lateinit var app: Application

    private val linkupJson = LinkupPuzzle("test", (1..4).map { tier -> LinkupGroup(tier, "Group $tier", (1..4).map { "W$tier$it" }) })
        .toJson(1L, "Medium").toString()

    private fun hiveJson(difficulty: String) =
        WordHiveGenerator.generate(WordPuzzleTestSupport.lists, difficulty.lowercase(), 3L)!!.toJson(3L, difficulty).toString()

    private fun flagsFile() = File(File(app.applicationInfo.dataDir, "shared_prefs"), PrefsFlagStore.FILE + ".xml")
    private fun switchOn(vararg flags: GameFixFlags.Flag) {
        val e = app.getSharedPreferences(PrefsFlagStore.FILE, Context.MODE_PRIVATE).edit()
        flags.forEach { e.putBoolean(GameFixRemote.REMOTE_PREFIX + it.key, true) }
        e.commit()
    }

    @Before fun setUpApp() {
        app = ApplicationProvider.getApplicationContext()
        File(File(app.applicationInfo.dataDir, "shared_prefs"), PrefsFlagStore.FILE + ".xml").delete()
    }

    private fun linkupTiles(): Int {
        render { LinkupScreen(linkupJson, "1/1", {}, { _, _ -> }) }
        compose.waitForIdle()
        return compose.onAllNodes(hasContentDescription(", not selected", substring = true)).fetchSemanticsNodes().size
    }

    private fun hiveGoal(difficulty: String, expected: String) {
        render { WordHiveScreen(hiveJson(difficulty), "1/1", {}, { _, _ -> }) }
        compose.waitForIdle()
        compose.onNodeWithText("Goal: reach $expected", substring = true).assertExists()
    }

    // ---- flags off ----

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun linkupOpensWithAllSixteenTilesAndStoresNothing() {
        assertEquals(16, linkupTiles())
        assertFalse("flag file was created", flagsFile().exists())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun hiveMediumGoalIsSharp() {
        hiveGoal("Medium", "Sharp")
        assertFalse("flag file was created", flagsFile().exists())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun hiveHardGoalIsGreat() = hiveGoal("Hard", "Great")

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun theOtherFlagsDoNotChangeThem() {
        switchOn(GameFixFlags.Flag.RESULT_TELEMETRY, GameFixFlags.Flag.GRID_LOGIC_SOLVABLE, GameFixFlags.Flag.TRAIL_FIRST_RUN_HINT, GameFixFlags.Flag.WORD_HIVE_GENTLE_GOAL)
        assertEquals(16, linkupTiles())
    }

    // ---- flags on ----

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun linkupGentleOpensWithTwelveTilesForAPlayerWithoutAWin() {
        switchOn(GameFixFlags.Flag.LINKUP_GENTLE_START)
        assertEquals(12, linkupTiles())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun linkupGentleOpeningIsNotForAPlayerWhoHasWon() {
        switchOn(GameFixFlags.Flag.LINKUP_GENTLE_START)
        WordPuzzleStats(PrefsKeyValueStore(app)).record("linkup", true)
        assertEquals(16, linkupTiles())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun hiveGentleGoalIsLower() {
        switchOn(GameFixFlags.Flag.WORD_HIVE_GENTLE_GOAL)
        hiveGoal("Medium", "Solid")
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun hiveGentleHardGoalIsSharp() {
        switchOn(GameFixFlags.Flag.WORD_HIVE_GENTLE_GOAL)
        hiveGoal("Hard", "Sharp")
    }
}
