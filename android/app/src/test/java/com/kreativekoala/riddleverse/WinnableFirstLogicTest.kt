package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WinnableFirstLogicTest {
    private fun g(type: String, filter: String = "Logic", isNew: Boolean = false) =
        GameRef(type, type.replaceFirstChar { it.uppercase() }, filter, isNew)

    /** The New row as Home builds it today: registry order is Riddles, Linkup, (wave games), Trail, Crowns, and the row shows the later games newest first. */
    private val newRowToday: List<GameRef> = DiscoveryCatalog.newGames(
        (DiscoveryCatalog.NEW_WAVE + listOf("riddles", "linkup", "trail", "crowns") + DiscoveryCatalog.LEGACY_TYPES).map { g(it) }
    )

    // ---- the measured table ----

    @Test fun gamesThatAreNeverFinishedAreBlocked() {
        for (t in listOf("signgrid", "wordhive", "linkup", "pixellogic", "binarygrid", "conduit", "crateshift", "tubetint", "numbersequence")) {
            assertTrue("$t should be blocked", FirstSessionStats.isBlocked(t))
        }
    }

    @Test fun trailAndSudokuAreBlockedByTheirFirstPuzzleResults() {
        // Trail 0 of 33 first puzzles, Sudoku 0 of 9: both were what new installs met first.
        assertTrue(FirstSessionStats.isBlocked("trail"))
        assertTrue(FirstSessionStats.isBlocked("sudoku"))
    }

    @Test fun finishersAreNotBlockedAndCanLead() {
        for (t in listOf("anagram", "wordguess", "wordladder", "riddles")) {
            assertFalse("$t should not be blocked", FirstSessionStats.isBlocked(t))
            assertTrue("$t should be leadable", FirstSessionStats.canLead(t))
        }
    }

    @Test fun thinSamplesNeverLeadAndAreNeverBlocked() {
        // Synonyms: 3 players. Unknown game: no data.
        assertFalse(FirstSessionStats.canLead("synonyms"))
        assertFalse(FirstSessionStats.isBlocked("synonyms"))
        assertFalse(FirstSessionStats.canLead("brandnewgame"))
        assertFalse(FirstSessionStats.isBlocked("brandnewgame"))
    }

    @Test fun smoothedRateOrdersByEvidenceNotLuck() {
        // 1 of 1 must not beat 16 of 25.
        assertTrue(FirstSessionStats.smoothedRate(GameFinishStat(25, 16, 8)) > FirstSessionStats.smoothedRate(GameFinishStat(1, 1, 1)))
        assertEquals((16 + 1.2) / (25 + 4.0), FirstSessionStats.smoothedRate(GameFinishStat(25, 16, 8)), 1e-9)
    }

    // ---- staged exposure ----

    @Test fun zeroPercentIsOffForEveryone() {
        for (i in 0 until 500) assertFalse(WinnableArm.inArm("install-$i", 0))
    }

    @Test fun hundredPercentIsOnForEveryone() {
        for (i in 0 until 500) assertTrue(WinnableArm.inArm("install-$i", 100))
    }

    @Test fun bucketIsStableAndInRange() {
        val a = WinnableArm.bucket("0b1c7d52-0e3e-4d4e-9d3e-3f6a2f6f1a10")
        assertEquals(a, WinnableArm.bucket("0b1c7d52-0e3e-4d4e-9d3e-3f6a2f6f1a10"))
        for (i in 0 until 2000) assertTrue(WinnableArm.bucket("x$i") in 0..99)
    }

    @Test fun exposureTracksThePercentWithinTolerance() {
        val n = 20_000
        for (pct in listOf(10, 25, 50)) {
            val on = (0 until n).count { WinnableArm.inArm(java.util.UUID.nameUUIDFromBytes("i$it".toByteArray()).toString(), pct) }
            assertEquals("pct=$pct", pct * n / 100.0, on.toDouble(), n * 0.02)
        }
    }

    @Test fun raisingThePercentOnlyAddsInstalls() {
        val ids = (0 until 3000).map { "id-$it" }
        val at10 = ids.filter { WinnableArm.inArm(it, 10) }.toSet()
        val at30 = ids.filter { WinnableArm.inArm(it, 30) }.toSet()
        assertTrue(at30.containsAll(at10))
    }

    @Test fun percentIsClamped() {
        assertEquals(0, WinnableArm.clampPercent(-5))
        assertEquals(100, WinnableArm.clampPercent(250))
        assertEquals(40, WinnableArm.clampPercent(40))
    }

    // ---- daily difficulty ----

    @Test fun dailyIsMediumWhenTheFlagIsOff() {
        assertEquals("Medium", DailyDifficulty.pick(armOn = false, hasWonGame = false))
        assertEquals("Medium", DailyDifficulty.pick(armOn = false, hasWonGame = true))
    }

    @Test fun dailyIsEasyForAGameNeverWonAndEscalatesAfterAWin() {
        assertEquals("Easy", DailyDifficulty.pick(armOn = true, hasWonGame = false))
        assertEquals("Medium", DailyDifficulty.pick(armOn = true, hasWonGame = true))
    }

    @Test fun dailyNeverGoesAboveMedium() {
        assertNotEquals("Hard", DailyDifficulty.pick(armOn = true, hasWonGame = true))
        assertEquals("Medium", DailyPuzzleSchedule.DIFFICULTY)
    }

    @Test fun dailyDifficultyIsPinnedForTheDay() {
        val store = HashMap<String, String>()
        val get = { k: String -> store[k] }
        val put = { k: String, v: String -> store[k] = v }
        val first = DailyDifficulty.pinned(day = 20_400, armOn = true, hasWonGame = false, get = get, put = put)
        assertEquals("Easy", first.difficulty); assertTrue(first.newlyServed)
        // The player wins another game of the same type, then reopens the daily: same board as before.
        val again = DailyDifficulty.pinned(day = 20_400, armOn = true, hasWonGame = true, get = get, put = put)
        assertEquals("Easy", again.difficulty); assertFalse(again.newlyServed)
        // Next day is decided afresh.
        val next = DailyDifficulty.pinned(day = 20_401, armOn = true, hasWonGame = true, get = get, put = put)
        assertEquals("Medium", next.difficulty); assertTrue(next.newlyServed)
    }

    @Test fun pinStoresOneValueSoItNeverGrows() {
        val store = HashMap<String, String>()
        val get = { k: String -> store[k] }
        val put = { k: String, v: String -> store[k] = v }
        for (day in 20_400L..20_430L) DailyDifficulty.pinned(day, armOn = true, hasWonGame = false, get = get, put = put)
        assertEquals(1, store.size)
        assertEquals("20430:Easy", store[DailyDifficulty.PIN_KEY])
    }

    @Test fun pinnedLevelOnlyAnswersForItsOwnDay() {
        assertEquals("Easy", DailyDifficulty.pinnedLevel("7:Easy", 7))
        assertEquals("Medium", DailyDifficulty.pinnedLevel("7:Medium", 7))
        assertNull(DailyDifficulty.pinnedLevel("7:Easy", 8))
        assertNull(DailyDifficulty.pinnedLevel("7:Hard", 7))
        assertNull(DailyDifficulty.pinnedLevel("garbage", 7))
        assertNull(DailyDifficulty.pinnedLevel("7:Easy:x", 7))
        assertNull(DailyDifficulty.pinnedLevel(null, 7))
    }

    @Test fun pinnedValueIgnoresGarbageInTheStore() {
        val store = hashMapOf(DailyDifficulty.PIN_KEY to "5:Impossible")
        val r = DailyDifficulty.pinned(5, armOn = true, hasWonGame = false, get = { store[it] }, put = { k, v -> store[k] = v })
        assertEquals("Easy", r.difficulty)
    }

    // ---- New row ----

    @Test fun newRowTodayLeadsWithGamesThatAreNotFinished() {
        // Documents the problem on a fixed list (the real catalog grows and must not break this test): the row as Home builds it
        // today led with Crowns, Trail, Linkup, Riddles, then Word Hive, Sudoku, Tube Tint, Pixel Logic ...
        val today = listOf("crowns", "trail", "linkup", "riddles", "wordhive", "sudoku", "tubetint", "pixellogic").map { g(it) }
        assertTrue(today.take(6).count { FirstSessionStats.isBlocked(it.type) } >= 3)
        assertFalse(FirstSessionPlan.newRow(today, early = true, armOn = true).any { FirstSessionStats.isBlocked(it.type) })
        assertEquals("riddles", FirstSessionPlan.newRow(today, early = true, armOn = true).first().type)
    }

    @Test fun firstSessionNewRowIsShortAndNeverContainsABlockedGame() {
        val row = FirstSessionPlan.newRow(newRowToday, early = true, armOn = true)
        assertTrue(row.size in 1..FirstSessionPlan.NEW_ROW_MAX)
        assertTrue(row.none { FirstSessionStats.isBlocked(it.type) })
    }

    @Test fun firstSessionNewRowLeadsWithAMeasuredFinisher() {
        val row = FirstSessionPlan.newRow(newRowToday, early = true, armOn = true)
        assertTrue(FirstSessionStats.canLead(row.first().type))
        // best measured finisher first
        assertEquals("riddles", row.first().type)
    }

    @Test fun firstSessionNewRowKeepsMeasuredBeforeUnmeasured() {
        val row = FirstSessionPlan.newRow(newRowToday, early = true, armOn = true).map { it.type }
        val firstUnmeasured = row.indexOfFirst { !FirstSessionStats.canLead(it) }
        if (firstUnmeasured >= 0) assertTrue(row.drop(firstUnmeasured).none { FirstSessionStats.canLead(it) })
    }

    @Test fun rowIsUntouchedWhenFlagIsOffOrPlayerIsNotNew() {
        assertEquals(newRowToday, FirstSessionPlan.newRow(newRowToday, early = true, armOn = false))
        assertEquals(newRowToday, FirstSessionPlan.newRow(newRowToday, early = false, armOn = true))
    }

    @Test fun everyGameStaysReachableByTheFullRow() {
        // The shortened row is a view; the registry list handed in is not modified and the unshortened ordering keeps all games.
        val full = FirstSessionPlan.orderNewRow(newRowToday, dropBlocked = false)
        assertEquals(newRowToday.map { it.type }.toSet(), full.map { it.type }.toSet())
        assertEquals(newRowToday.size, full.size)
    }

    @Test fun blockedGamesAreLastWhenKept() {
        val full = FirstSessionPlan.orderNewRow(newRowToday, dropBlocked = false).map { it.type }
        val firstBlocked = full.indexOfFirst { FirstSessionStats.isBlocked(it) }
        assertTrue(firstBlocked > 0)
        assertTrue(full.drop(firstBlocked).all { FirstSessionStats.isBlocked(it) })
    }

    @Test fun smallRegistryStillWorks() {
        assertTrue(FirstSessionPlan.newRow(emptyList(), early = true, armOn = true).isEmpty())
        val only = listOf(g("wordhive"))
        // Everything blocked: nothing is better than a game that cannot be finished, so the row hides.
        assertTrue(FirstSessionPlan.newRow(only, early = true, armOn = true).isEmpty())
    }

    // ---- first-session suggestion ----

    private val registry = listOf(
        g("wordprefix", "English"), g("anagram", "English"), g("colormatching", "Focus"), g("numbersequence"), g("trail"), g("sudoku"),
        g("wordguess", "English"), g("wordladder", "English"), g("riddles", "English"), g("math", "Math"), g("memorysquares", "Memory"),
        g("signgrid"), g("synonyms", "English")
    )

    @Test fun suggestionNeverLeadsWithTrailSudokuOrABlockedGame() {
        val s = FirstSessionPlan.suggestions(registry, wonTypes = emptySet(), limit = 8)
        assertTrue(s.isNotEmpty())
        assertTrue(s.none { FirstSessionStats.isBlocked(it.game.type) })
        assertTrue(s.none { it.game.type == "trail" || it.game.type == "sudoku" })
    }

    @Test fun suggestionLeadsWithAMeasuredFinisherAndKeepsTheTriageRule() {
        val s = FirstSessionPlan.suggestions(registry, wonTypes = emptySet(), limit = 8)
        assertTrue(FirstSessionStats.canLead(s.first().game.type))
        assertTrue(s.none { ForYouRanking.isTriaged(it.game) })
        assertTrue(s.all { it.reason == ForYouReason.QUICK_START })
    }

    @Test fun suggestionPutsGamesNotYetWonFirst() {
        val noWins = FirstSessionPlan.suggestions(registry, emptySet(), 8).map { it.game.type }
        val won = FirstSessionPlan.suggestions(registry, setOf(noWins.first()), 8).map { it.game.type }
        assertNotEquals(noWins.first(), won.first())
        assertTrue(won.contains(noWins.first())) // still reachable, just later
    }

    @Test fun suggestionRespectsLimitAndIgnoresMissingTypes() {
        assertEquals(2, FirstSessionPlan.suggestions(registry, emptySet(), 2).size)
        assertTrue(FirstSessionPlan.suggestions(emptyList(), emptySet(), 8).isEmpty())
    }

    @Test fun earlyPlayerRule() {
        assertTrue(FirstSessionPlan.isEarlyPlayer(0))
        assertTrue(FirstSessionPlan.isEarlyPlayer(FirstSessionPlan.EARLY_WINS - 1))
        assertFalse(FirstSessionPlan.isEarlyPlayer(FirstSessionPlan.EARLY_WINS))
    }

    // ---- remote percent (the static app-flags.json the supporter flag already uses) ----

    @Test fun remotePercentParsesANumber() {
        assertEquals(25, WinnableRemote.parsePercent("""{"supporter_offer": false, "winnable_first_percent": 25}"""))
        assertEquals(0, WinnableRemote.parsePercent("""{"winnable_first_percent":0}"""))
        assertEquals(12, WinnableRemote.parsePercent("""{"winnable_first_percent": 12.7}"""))
    }

    @Test fun remotePercentIsClamped() {
        assertEquals(100, WinnableRemote.parsePercent("""{"winnable_first_percent": 250}"""))
        assertEquals(0, WinnableRemote.parsePercent("""{"winnable_first_percent": -3}"""))
    }

    @Test fun remotePercentIgnoresAnythingUnexpected() {
        assertNull(WinnableRemote.parsePercent(null))
        assertNull(WinnableRemote.parsePercent(""))
        assertNull(WinnableRemote.parsePercent("not json"))
        assertNull(WinnableRemote.parsePercent("""{"supporter_offer": true}"""))
        assertNull(WinnableRemote.parsePercent("""{"winnable_first_percent": "25"}"""))
        assertNull(WinnableRemote.parsePercent("""{"winnable_first_percent": true}"""))
        assertNull(WinnableRemote.parsePercent("""{"winnable_first_percent": null}"""))
    }

    @Test fun effectivePercentPrefersTheCachedRemoteValueThenTheBuildDefault() {
        assertEquals(0, WinnableRemote.effective(remote = null, buildDefault = 0))
        assertEquals(30, WinnableRemote.effective(remote = null, buildDefault = 30))
        assertEquals(0, WinnableRemote.effective(remote = 0, buildDefault = 30)) // the file can switch it off
        assertEquals(50, WinnableRemote.effective(remote = 50, buildDefault = 0))
        assertEquals(100, WinnableRemote.effective(remote = 400, buildDefault = 0))
    }

    // ---- event labels ----

    // ---- what to keep of the fetched file ----

    private fun body(p: Int?) = if (p == null) """{"supporter_offer": false}""" else """{"supporter_offer": false, "winnable_first_percent": $p}"""

    @Test fun fileSayingTheBuildDefaultStoresNothing() {
        assertEquals(CacheUpdate.None, WinnableRemote.cacheUpdate(body(0), cached = null, buildDefault = 0))
        assertEquals(CacheUpdate.None, WinnableRemote.cacheUpdate(body(null), cached = null, buildDefault = 0))
    }

    @Test fun fileWithAnotherValueIsStoredOnceAndNotRewritten() {
        assertEquals(CacheUpdate.Put(25), WinnableRemote.cacheUpdate(body(25), cached = null, buildDefault = 0))
        assertEquals(CacheUpdate.Put(50), WinnableRemote.cacheUpdate(body(50), cached = 25, buildDefault = 0))
        assertEquals(CacheUpdate.None, WinnableRemote.cacheUpdate(body(25), cached = 25, buildDefault = 0))
    }

    @Test fun fileBackToTheDefaultOrWithoutTheKeyClearsTheStoredValue() {
        assertEquals(CacheUpdate.Clear, WinnableRemote.cacheUpdate(body(0), cached = 25, buildDefault = 0))
        assertEquals(CacheUpdate.Clear, WinnableRemote.cacheUpdate(body(null), cached = 25, buildDefault = 0))
    }

    @Test fun failedFetchKeepsTheStoredValue() {
        assertEquals(CacheUpdate.None, WinnableRemote.cacheUpdate(null, cached = 25, buildDefault = 0))
    }

    @Test fun fileCanSwitchOffABuildThatDefaultsOn() {
        // build default 10, file says 0: 0 must be kept, because dropping it would bring the default of 10 back
        assertEquals(CacheUpdate.Put(0), WinnableRemote.cacheUpdate(body(0), cached = null, buildDefault = 10))
        assertEquals(CacheUpdate.Clear, WinnableRemote.cacheUpdate(body(10), cached = 0, buildDefault = 10))
    }

    @Test fun effectiveAfterTheUpdateIsAlwaysTheFilesValue() {
        for (build in listOf(0, 10)) for (file in listOf(null, 0, 10, 40)) for (cached in listOf(null, 0, 10, 40)) {
            val after = when (val u = WinnableRemote.cacheUpdate(body(file), cached, build)) {
                CacheUpdate.None -> cached
                CacheUpdate.Clear -> null
                is CacheUpdate.Put -> u.percent
            }
            assertEquals("build=$build file=$file cached=$cached", file ?: build, WinnableRemote.effective(after, build))
        }
    }

    @Test fun labelsFitTheServerRule() {
        val re = Regex("^[a-z0-9_]{1,24}$")
        val all = listOf(WinnableLabels.ARM_ON, WinnableLabels.ARM_OFF, WinnableLabels.NEW_ROW_ON, WinnableLabels.NEW_ROW_OFF,
            WinnableLabels.SUGGEST_MEASURED, WinnableLabels.SUGGEST_LEGACY, WinnableLabels.SUGGEST_TAP_MEASURED,
            WinnableLabels.SUGGEST_TAP_LEGACY, WinnableLabels.dailyServed("Easy"), WinnableLabels.dailyServed("Medium"))
        assertTrue(all.all { re.matches(it) })
        assertEquals(all.size, all.toSet().size)
    }
}
