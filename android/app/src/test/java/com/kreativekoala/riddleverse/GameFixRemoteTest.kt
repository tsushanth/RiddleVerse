package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The remote switch for the game-fix flags: parsing, the per-install group, and what gets written. Pure logic, no Android. */
class GameFixRemoteTest {
    private val rt = GameFixFlags.Flag.RESULT_TELEMETRY
    private val grid = GameFixFlags.Flag.GRID_LOGIC_SOLVABLE

    private fun body(vararg kv: Pair<String, Any>) =
        "{" + (listOf("\"supporter_offer\": false") + kv.map { "\"${it.first}\": ${it.second}" } + listOf("\"in_app_update\": false")).joinToString(", ") + "}"

    // ---- the file ----

    @Test fun keysAreTheFlagKeyPlusPercent() {
        assertEquals("result_telemetry_percent", GameFixRemote.percentKey(rt))
        assertEquals("grid_logic_solvable_percent", GameFixRemote.percentKey(grid))
        assertEquals("word_hive_gentle_goal_percent", GameFixRemote.percentKey(GameFixFlags.Flag.WORD_HIVE_GENTLE_GOAL))
        assertEquals("linkup_gentle_start_percent", GameFixRemote.percentKey(GameFixFlags.Flag.LINKUP_GENTLE_START))
        assertEquals("trail_first_run_hint_percent", GameFixRemote.percentKey(GameFixFlags.Flag.TRAIL_FIRST_RUN_HINT))
        assertEquals("remote_result_telemetry", GameFixRemote.remoteKey(rt))
    }

    @Test fun percentIsReadAndClamped() {
        assertEquals(25, GameFixRemote.parsePercent(body("result_telemetry_percent" to 25), rt))
        assertEquals(0, GameFixRemote.parsePercent(body("result_telemetry_percent" to 0), rt))
        assertEquals(100, GameFixRemote.parsePercent(body("result_telemetry_percent" to 250), rt))
        assertEquals(0, GameFixRemote.parsePercent(body("result_telemetry_percent" to -5), rt))
        assertEquals(12, GameFixRemote.parsePercent(body("result_telemetry_percent" to 12.9), rt))
        assertEquals(7, GameFixRemote.parsePercent("{\n  \"result_telemetry_percent\" :\n 7\n}", rt))
    }

    @Test fun missingOrUnusableMeansNoValue() {
        assertNull(GameFixRemote.parsePercent(null, rt))
        assertNull(GameFixRemote.parsePercent("", rt))
        assertNull(GameFixRemote.parsePercent("not json", rt))
        assertNull(GameFixRemote.parsePercent(body("supporter_offer2" to 1), rt))
        assertNull(GameFixRemote.parsePercent(body("result_telemetry_percent" to "\"50\""), rt))
        assertNull(GameFixRemote.parsePercent(body("result_telemetry_percent" to true), rt))
        assertNull(GameFixRemote.parsePercent(body("result_telemetry" to 50), rt))              // the flag key alone is not the percent
        assertNull(GameFixRemote.parsePercent(body("x_result_telemetry_percent" to 50), rt))    // exact key only
    }

    @Test fun eachFlagReadsItsOwnKey() {
        val b = body("result_telemetry_percent" to 10, "grid_logic_solvable_percent" to 60)
        assertEquals(10, GameFixRemote.parsePercent(b, rt))
        assertEquals(60, GameFixRemote.parsePercent(b, grid))
        assertNull(GameFixRemote.parsePercent(b, GameFixFlags.Flag.TRAIL_FIRST_RUN_HINT))
    }

    @Test fun theShippedFileHasEveryFlagAtZero() {
        val file = File("../../web/frontend/public/app-flags.json").readText()
        for (f in GameFixFlags.Flag.values()) assertEquals(f.name, 0, GameFixRemote.parsePercent(file, f))
    }

    // ---- the group of an install ----

    @Test fun bucketIsStableAndPinned() {
        // Pinned so the SQL in docs/metrics.md (which recomputes the group on the server) cannot drift from the app.
        assertEquals(32, GameFixRemote.bucket("install-1", rt))
        assertEquals(23, GameFixRemote.bucket("install-2", rt))
        assertEquals(30, GameFixRemote.bucket("install-1", grid))
        assertEquals(5, GameFixRemote.bucket("install-1", GameFixFlags.Flag.LINKUP_GENTLE_START))
        assertEquals(99, GameFixRemote.bucket("3f2b8c1e-aaaa-bbbb-cccc-0123456789ab", GameFixFlags.Flag.TRAIL_FIRST_RUN_HINT))
        assertEquals(GameFixRemote.bucket("install-1", rt), GameFixRemote.bucket("install-1", rt))
    }

    @Test fun bucketsAreSpreadEvenly() {
        val ids = (0 until 4000).map { "id-$it" }
        val under10 = ids.count { GameFixRemote.bucket(it, rt) < 10 }
        assertTrue("share under 10: $under10 of 4000", under10 in 300..500)
        assertTrue(ids.all { GameFixRemote.bucket(it, rt) in 0..99 })
    }

    @Test fun flagsGroupInstallsIndependently() {
        val ids = (0 until 2000).map { "id-$it" }
        val both = ids.count { GameFixRemote.bucket(it, rt) < 50 && GameFixRemote.bucket(it, grid) < 50 }
        assertTrue("overlap $both should be near a quarter", both in 400..600)
    }

    @Test fun raisingThePercentOnlyAddsInstalls() {
        val ids = (0 until 1000).map { "id-$it" }
        for (p in listOf(1, 10, 50, 99)) {
            val low = ids.filter { GameFixRemote.bucket(it, rt) < p }.toSet()
            val high = ids.filter { GameFixRemote.bucket(it, rt) < p + 1 }.toSet()
            assertTrue(high.containsAll(low))
        }
    }

    // ---- what gets written ----

    private fun plan(b: String?, id: String?, stored: Set<String> = emptySet()) = GameFixRemote.plan(b, id) { it in stored }
    private val everyKey = GameFixFlags.Flag.values().map { GameFixRemote.remoteKey(it) }.toSet()

    @Test fun fileWithNoValuesOrZerosWritesNothing() {
        assertTrue(plan(body(), "install-1").isEmpty())
        assertTrue(plan("{}", "install-1").isEmpty())
        assertTrue(plan("not json", "install-1").isEmpty())
        val zeros = body(*GameFixFlags.Flag.values().map { GameFixRemote.percentKey(it) to (0 as Any) }.toTypedArray())
        assertTrue(plan(zeros, "install-1").isEmpty())
        assertTrue(plan(zeros, null).isEmpty())
    }

    @Test fun aFailedFetchChangesNothingEvenWithValuesStored() {
        assertTrue(plan(null, "install-1", everyKey).isEmpty())
    }

    @Test fun anInstallInsideTheShareGetsTheSwitchOnceAndOnlyThatFlag() {
        // bucket("install-1", rt) is 32: in at 33 and up, out at 32 and below
        val inside = plan(body("result_telemetry_percent" to 33), "install-1")
        assertEquals(listOf<GameFixRemote.Change>(GameFixRemote.Change.Set("remote_result_telemetry")), inside)
        assertTrue(plan(body("result_telemetry_percent" to 33), "install-1", setOf("remote_result_telemetry")).isEmpty())
        assertTrue(plan(body("result_telemetry_percent" to 32), "install-1").isEmpty())
    }

    @Test fun anInstallOutsideTheShareWritesNothing() {
        assertTrue(plan(body("result_telemetry_percent" to 10), "install-1").isEmpty())
    }

    @Test fun loweringThePercentOrRemovingTheKeyTurnsTheSwitchOff() {
        val stored = setOf("remote_result_telemetry")
        assertEquals(listOf<GameFixRemote.Change>(GameFixRemote.Change.Clear("remote_result_telemetry")), plan(body("result_telemetry_percent" to 10), "install-1", stored))
        assertEquals(listOf<GameFixRemote.Change>(GameFixRemote.Change.Clear("remote_result_telemetry")), plan(body("result_telemetry_percent" to 0), "install-1", stored))
        assertEquals(listOf<GameFixRemote.Change>(GameFixRemote.Change.Clear("remote_result_telemetry")), plan(body(), "install-1", stored))
        assertEquals(listOf<GameFixRemote.Change>(GameFixRemote.Change.Clear("remote_result_telemetry")), plan(body(), null, stored))
        assertEquals(listOf<GameFixRemote.Change>(GameFixRemote.Change.Clear("remote_result_telemetry")), plan(body("result_telemetry_percent" to 0), null, stored))
    }

    @Test fun hundredIsEveryoneEvenBeforeTheInstallIdExists() {
        val all = GameFixFlags.Flag.values().map { GameFixRemote.percentKey(it) to (100 as Any) }.toTypedArray()
        assertEquals(everyKey, plan(body(*all), null).map { it.key }.toSet())
        assertTrue(plan(body(*all), null).all { it is GameFixRemote.Change.Set })
    }

    @Test fun withoutAnInstallIdAPartialShareIsLeftAlone() {
        assertTrue(plan(body("result_telemetry_percent" to 50), null).isEmpty())
        assertTrue(plan(body("result_telemetry_percent" to 50), null, setOf("remote_result_telemetry")).isEmpty())
    }

    @Test fun twoFlagsAreDecidedSeparately() {
        // install-1: result_telemetry 32, grid_logic_solvable 30
        val p = plan(body("result_telemetry_percent" to 31, "grid_logic_solvable_percent" to 31), "install-1")
        assertEquals(listOf<GameFixRemote.Change>(GameFixRemote.Change.Set("remote_grid_logic_solvable")), p)
    }

    @Test fun theStoreReadsTheRemoteKeyNextToThePlainOne() {
        val src = File("src/main/java/com/kreativekoala/riddleverse/GameFixFlagsStore.kt").readText()
        assertTrue(src.contains("REMOTE_PREFIX + key"))
        assertFalse(src.contains("OkHttp") || src.contains("HttpClient"))
    }

    @Test fun theInstallIdIsReadFromWhereTheEventsClientKeepsIt() {
        val ev = File("src/main/java/com/kreativekoala/riddleverse/PuzzleEvents.kt").readText()
        assertTrue(ev.contains("PREFS = \"puzzle_events\""))
        assertTrue(ev.contains("getString(\"install_id\""))
        val me = File("src/main/java/com/kreativekoala/riddleverse/GameFixRemote.kt").readText()
        assertTrue(me.contains("EVENTS_PREFS = \"puzzle_events\"") && me.contains("INSTALL_ID_KEY = \"install_id\""))
    }

    @Test fun theRemoteSwitchHasNoNetworkCodeOfItsOwn() {
        val me = File("src/main/java/com/kreativekoala/riddleverse/GameFixRemote.kt").readText()
        for (bad in listOf("okhttp", "HttpURLConnection", "Thread(", "Executors", "newCall(")) assertFalse(bad, me.contains(bad))
    }

    @Test fun theDownloadThatAlreadyExistsHandsOverItsBody() {
        val sup = File("src/main/java/com/kreativekoala/riddleverse/Supporter.kt").readText()
        assertEquals(1, Regex("GameFixRemote\\.applyFlagsBody\\(c, body\\)").findAll(sup).count())
        val fetch = sup.indexOf("newCall(Request.Builder().url(FLAG_URL)")
        val hook = sup.indexOf("GameFixRemote.applyFlagsBody(c, body)")
        val stamp = sup.indexOf("putLong(K_FLAG_AT")
        assertTrue("hook after the one fetch and before the timestamp", fetch in 0 until hook && hook < stamp)
        assertEquals("no second request for the file in Supporter", 1, Regex("newCall\\(").findAll(sup.substring(sup.indexOf("fun refresh"))).count())
    }
}
