package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.robolectric.annotation.Config
import java.io.File

/**
 * The flag on the real grid screen (Robolectric, real SharedPreferences): the screen reads the flag itself and builds the board
 * the factory gives for it. Counted by the cells the screen marks "given". Flag off stores nothing.
 */
class GridLogicFlagScreenTest : LayoutMatrixBase() {
    private lateinit var app: Application
    private fun flagsFile() = File(File(app.applicationInfo.dataDir, "shared_prefs"), PrefsFlagStore.FILE + ".xml")

    @Before fun setUpApp() {
        app = ApplicationProvider.getApplicationContext()
        flagsFile().delete()
    }

    private fun switchOn() { app.getSharedPreferences(PrefsFlagStore.FILE, Context.MODE_PRIVATE).edit().putBoolean("remote_grid_logic_solvable", true).commit() }

    private fun givensOnScreen(game: GridGame, difficulty: String, seed: Long): Int {
        render { GridPuzzleScreen(game, difficulty, seed, "1/1", { _, _ -> }, {}) }
        compose.waitUntil(30_000) { compose.onAllNodesWithContentDescription("Row 1, column 1,", substring = true).fetchSemanticsNodes().isNotEmpty() }
        compose.waitForIdle()
        return compose.onAllNodes(hasContentDescription(", given", substring = true)).fetchSemanticsNodes().size
    }

    private fun cluesOf(game: GridGame, difficulty: String, seed: Long, on: Boolean) =
        GridPuzzleFactory.build(game, difficulty, seed, humanSolvable = on).let { s -> if (game == GridGame.CAGE_MATH) s.cages.count { it.cells.size == 1 } else s.given.count { it != 0 } }

    /** A seed where the flag adds clues, so the screen can tell the two boards apart. */
    private fun seedWhereItMatters(game: GridGame, difficulty: String) =
        (1L..200L).first { cluesOf(game, difficulty, it, true) != cluesOf(game, difficulty, it, false) }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun flagOffTheScreenBuildsTodaysBinaryBoardAndStoresNothing() {
        val seed = seedWhereItMatters(GridGame.BINAIRO, "medium")
        assertEquals(cluesOf(GridGame.BINAIRO, "medium", seed, false), givensOnScreen(GridGame.BINAIRO, "medium", seed))
        assertFalse(flagsFile().exists())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun flagOnTheScreenBuildsTheLogicBinaryBoard() {
        switchOn()
        val seed = seedWhereItMatters(GridGame.BINAIRO, "medium")
        assertEquals(cluesOf(GridGame.BINAIRO, "medium", seed, true), givensOnScreen(GridGame.BINAIRO, "medium", seed))
        assertTrue(cluesOf(GridGame.BINAIRO, "medium", seed, true) > cluesOf(GridGame.BINAIRO, "medium", seed, false))
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun flagOffTheScreenBuildsTodaysSudokuBoard() {
        val seed = seedWhereItMatters(GridGame.SUDOKU, "hard")
        assertEquals(cluesOf(GridGame.SUDOKU, "hard", seed, false), givensOnScreen(GridGame.SUDOKU, "hard", seed))
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun flagOnTheScreenBuildsTheLogicSudokuBoard() {
        switchOn()
        val seed = seedWhereItMatters(GridGame.SUDOKU, "hard")
        assertEquals(cluesOf(GridGame.SUDOKU, "hard", seed, true), givensOnScreen(GridGame.SUDOKU, "hard", seed))
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun theOtherFlagsDoNotChangeTheBoard() {
        app.getSharedPreferences(PrefsFlagStore.FILE, Context.MODE_PRIVATE).edit()
            .putBoolean("remote_result_telemetry", true).putBoolean("remote_trail_first_run_hint", true).commit()
        val seed = seedWhereItMatters(GridGame.BINAIRO, "medium")
        assertEquals(cluesOf(GridGame.BINAIRO, "medium", seed, false), givensOnScreen(GridGame.BINAIRO, "medium", seed))
    }
}
