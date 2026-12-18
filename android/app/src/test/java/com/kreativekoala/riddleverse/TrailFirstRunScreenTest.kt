package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import android.view.accessibility.AccessibilityManager
import androidx.compose.ui.test.onAllNodesWithText
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File

/**
 * The Trail board on the real screen (Robolectric, real SharedPreferences). Flag off: no instruction, and neither the flag file
 * nor the "trail_first_run" file is created. Flag on with touch: the instruction shows. Flag on with TalkBack (touch exploration):
 * it does not, because those players tap the squares instead of dragging.
 */
class TrailFirstRunScreenTest : LayoutMatrixBase() {
    private lateinit var app: Application
    private fun prefsFile(name: String) = File(File(app.applicationInfo.dataDir, "shared_prefs"), "$name.xml")

    @Before fun setUpApp() {
        app = ApplicationProvider.getApplicationContext()
        prefsFile(PrefsFlagStore.FILE).delete(); prefsFile("trail_first_run").delete()
    }

    private fun switchOn() {
        app.getSharedPreferences(PrefsFlagStore.FILE, Context.MODE_PRIVATE).edit().putBoolean("remote_trail_first_run_hint", true).commit()
    }

    private fun screenReader(on: Boolean) {
        shadowOf(app.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager).setTouchExplorationEnabled(on)
    }

    private fun showBoard(): Boolean {
        compose.mainClock.autoAdvance = false
        render { TrailScreen(SpatialArgs(seed = 11L, difficulty = "easy", level = "1/1", onFinished = { _, _ -> }, onBack = {})) }
        val deadline = System.currentTimeMillis() + 20_000
        while (System.currentTimeMillis() < deadline) {
            compose.mainClock.advanceTimeBy(100)
            if (compose.onAllNodesWithText("next", substring = true).fetchSemanticsNodes().isNotEmpty()) break
            Thread.sleep(50)
        }
        compose.mainClock.advanceTimeBy(200)
        return compose.onAllNodesWithText("next", substring = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun instructionShown() =
        compose.onAllNodesWithText(TrailFirstRun.INSTRUCTION, substring = true).fetchSemanticsNodes().isNotEmpty()

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun flagOffShowsNoInstructionAndStoresNothing() {
        assertTrue("board did not appear", showBoard())
        assertFalse(instructionShown())
        assertFalse(prefsFile(PrefsFlagStore.FILE).exists())
        assertFalse(prefsFile("trail_first_run").exists())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun flagOnWithTouchShowsTheInstruction() {
        switchOn()
        assertTrue("board did not appear", showBoard())
        assertTrue(instructionShown())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun flagOnWithTalkBackShowsNoDragInstruction() {
        switchOn()
        screenReader(true)
        assertTrue("board did not appear", showBoard())
        assertFalse(instructionShown())
        assertFalse("the done mark is not read or written", prefsFile("trail_first_run").exists())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun flagOnButAlreadyShownOnceShowsNothing() {
        switchOn()
        app.getSharedPreferences("trail_first_run", Context.MODE_PRIVATE).edit().putBoolean("done", true).commit()
        assertTrue("board did not appear", showBoard())
        assertFalse(instructionShown())
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun theOtherFlagsDoNotShowIt() {
        app.getSharedPreferences(PrefsFlagStore.FILE, Context.MODE_PRIVATE).edit()
            .putBoolean("remote_result_telemetry", true).putBoolean("remote_grid_logic_solvable", true).commit()
        assertTrue("board did not appear", showBoard())
        assertEquals(false, instructionShown())
    }

    // ---- parts Robolectric cannot observe (the gesture exclusion, what is computed, what is read) ----

    @Test fun theBoardUsesTheScreenReaderAwareHelpersAndReadsNothingWithTheFlagOff() {
        val src = File("src/main/java/com/kreativekoala/riddleverse/TrailScreen.kt").readText()
        assertTrue(src.contains("TrailFirstRun.shouldShow(helpFlag, screenReader) {"))
        assertTrue(src.contains("val edgeGuard = TrailFirstRun.edgeGuard(helpFlag, screenReader)"))
        assertTrue(src.contains(".then(if (edgeGuard) Modifier.systemGestureExclusion() else Modifier)"))
        assertTrue(src.contains("if (helpActive) TrailFirstRun.ghostPath(p) else IntArray(0)"))
        // the done mark is only fetched inside the lazy lambda and when it is written
        assertEquals(2, Regex("getSharedPreferences\\(\"trail_first_run\"").findAll(src).count())
    }
}
