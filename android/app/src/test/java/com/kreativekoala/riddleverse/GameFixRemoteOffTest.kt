package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import androidx.test.core.app.ApplicationProvider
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
 * The remote switch on a real SharedPreferences. With the file saying 0 or nothing, a failed fetch, or an install outside the
 * share, nothing is stored (the game_fix_flags file is not even created) and every flag reads off, as on main. The "on" tests
 * show the same calls do act once a percent is raised, so the off checks are not vacuous.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class GameFixRemoteOffTest {
    private lateinit var app: Application
    private val rt = GameFixFlags.Flag.RESULT_TELEMETRY
    private val grid = GameFixFlags.Flag.GRID_LOGIC_SOLVABLE

    private fun flagsPrefs() = app.getSharedPreferences(PrefsFlagStore.FILE, Context.MODE_PRIVATE)
    private fun flagsFile() = File(File(app.applicationInfo.dataDir, "shared_prefs"), PrefsFlagStore.FILE + ".xml")
    private fun setInstallId(id: String?) {
        val e = app.getSharedPreferences("puzzle_events", Context.MODE_PRIVATE).edit()
        if (id == null) e.remove("install_id") else e.putString("install_id", id)
        e.commit()
    }
    private fun file(vararg kv: Pair<String, Int>) =
        "{\"supporter_offer\": false," + kv.joinToString("") { " \"${it.first}\": ${it.second}," } + " \"in_app_update\": false}"
    private fun allOn(p: Int) = file(*GameFixFlags.Flag.values().map { GameFixRemote.percentKey(it) to p }.toTypedArray())

    private fun assertEverythingOffAndNothingStored() {
        for (f in GameFixFlags.Flag.values()) assertFalse(f.name, PrefsFlagStore.isOn(app, f))
        assertTrue("prefs: ${flagsPrefs().all}", flagsPrefs().all.isEmpty())
        assertFalse("flags file was created", flagsFile().exists())
    }

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        File(File(app.applicationInfo.dataDir, "shared_prefs"), PrefsFlagStore.FILE + ".xml").delete()
        setInstallId("install-1")
    }

    // ---- off ----

    @Test fun nothingHasBeenSwitchedOnInAFreshInstall() = assertEverythingOffAndNothingStored()

    @Test fun fileWithNoGameFixKeysStoresNothing() {
        GameFixRemote.applyFlagsBody(app, "{\"supporter_offer\": false, \"in_app_update\": false}")
        GameFixRemote.applyFlagsBody(app, "{}")
        GameFixRemote.applyFlagsBody(app, "not json at all")
        assertEverythingOffAndNothingStored()
    }

    @Test fun fileWithEveryPercentAtZeroStoresNothing() {
        GameFixRemote.applyFlagsBody(app, allOn(0))
        assertEverythingOffAndNothingStored()
    }

    @Test fun aFailedFetchStoresNothingAndKeepsWhatWasStored() {
        GameFixRemote.applyFlagsBody(app, null)
        assertEverythingOffAndNothingStored()
        GameFixRemote.applyFlagsBody(app, file("result_telemetry_percent" to 100))
        GameFixRemote.applyFlagsBody(app, null)
        assertTrue(PrefsFlagStore.isOn(app, rt))
    }

    @Test fun anInstallOutsideTheShareStoresNothing() {
        // install-1 is in bucket 32 for result_telemetry
        GameFixRemote.applyFlagsBody(app, file("result_telemetry_percent" to 10))
        assertEverythingOffAndNothingStored()
    }

    @Test fun beforeTheInstallIdExistsAPartialShareStoresNothingAndTheIdIsNotCreated() {
        setInstallId(null)
        GameFixRemote.applyFlagsBody(app, allOn(50))
        assertEverythingOffAndNothingStored()
        assertEquals(null, app.getSharedPreferences("puzzle_events", Context.MODE_PRIVATE).getString("install_id", null))
    }

    @Test fun applyingTheSameOffFileAgainStillStoresNothing() {
        repeat(3) { GameFixRemote.applyFlagsBody(app, allOn(0)) }
        assertEverythingOffAndNothingStored()
    }

    // ---- on ----

    @Test fun aShareThatIncludesTheInstallSwitchesOnOnlyThatFlag() {
        GameFixRemote.applyFlagsBody(app, file("result_telemetry_percent" to 33, "grid_logic_solvable_percent" to 10))
        assertTrue(PrefsFlagStore.isOn(app, rt))
        assertFalse(PrefsFlagStore.isOn(app, grid))
        assertEquals(mapOf("remote_result_telemetry" to true), flagsPrefs().all)
    }

    @Test fun everyoneAtHundredSwitchesEverythingOn() {
        GameFixRemote.applyFlagsBody(app, allOn(100))
        for (f in GameFixFlags.Flag.values()) assertTrue(f.name, PrefsFlagStore.isOn(app, f))
    }

    @Test fun loweringThePercentSwitchesItBackOffAndLeavesAnEmptyFile() {
        GameFixRemote.applyFlagsBody(app, allOn(100))
        GameFixRemote.applyFlagsBody(app, allOn(0))
        for (f in GameFixFlags.Flag.values()) assertFalse(f.name, PrefsFlagStore.isOn(app, f))
        assertTrue(flagsPrefs().all.isEmpty())
    }

    @Test fun aValueSetByHandIsNeverTouchedByTheRemoteSwitch() {
        flagsPrefs().edit().putBoolean(rt.key, true).commit()
        GameFixRemote.applyFlagsBody(app, allOn(0))
        assertTrue(PrefsFlagStore.isOn(app, rt))
        assertEquals(mapOf(rt.key to true), flagsPrefs().all)
        GameFixRemote.applyFlagsBody(app, allOn(100))
        GameFixRemote.applyFlagsBody(app, allOn(0))
        assertEquals(mapOf(rt.key to true), flagsPrefs().all)
    }

    @Test fun theSameInstallLandsInTheSamePlaceEveryTime() {
        repeat(3) { GameFixRemote.applyFlagsBody(app, file("result_telemetry_percent" to 33)) }
        assertTrue(PrefsFlagStore.isOn(app, rt))
        setInstallId("install-2") // bucket 23: also inside 33
        GameFixRemote.applyFlagsBody(app, file("result_telemetry_percent" to 23))
        assertFalse("an id in bucket 23 is outside a 23 percent share", PrefsFlagStore.isOn(app, rt))
    }
}
