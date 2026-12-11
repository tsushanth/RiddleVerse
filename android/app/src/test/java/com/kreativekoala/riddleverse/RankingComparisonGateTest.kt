package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * "Better than X of N players" and percentile numbers must not be shown from the seeded Firestore stats. The gate
 * is off by default and, even when switched on, needs at least 25 real players.
 */
class RankingComparisonGateTest {

    @Test fun offByDefault() {
        assertFalse(RankingComparisonGate.COMPARISON_ENABLED)
        assertEquals(25, RankingComparisonGate.MIN_REAL_PLAYERS)
    }

    @Test fun neverShownWhileTheSwitchIsOff() {
        // fake stats: a freshly seeded document (1 "player"), a few, exactly the minimum, and a large population
        for (players in listOf(null, 0, 1, 2, 24, 25, 26, 5_000)) {
            assertFalse("players=$players", RankingComparisonGate.canShow(players))
            assertFalse("players=$players", RankingComparisonGate.canShow(players, enabled = false))
        }
    }

    @Test fun switchedOnStillNeedsTheMinimumRealPlayers() {
        assertFalse(RankingComparisonGate.canShow(null, enabled = true))
        assertFalse(RankingComparisonGate.canShow(0, enabled = true))
        assertFalse(RankingComparisonGate.canShow(1, enabled = true))   // what the seeded default document says
        assertFalse(RankingComparisonGate.canShow(24, enabled = true))
        assertTrue(RankingComparisonGate.canShow(25, enabled = true))
        assertTrue(RankingComparisonGate.canShow(10_000, enabled = true))
    }

    @Test fun bothPublicRankingEntryPointsGoThroughTheGate() {
        val src = File("src/main/java/com/kreativekoala/riddleverse/CompetitiveRankingManager.kt").readText()
        val submit = src.substringAfter("suspend fun submitScoreAndGetImprovement(").substringBefore("suspend fun getCompetitiveInsight(")
        val insight = src.substringAfter("suspend fun getCompetitiveInsight(").substringBefore("private suspend fun getUserRanking(")
        val hideUnlessAllowed = Regex("""if \(!RankingComparisonGate\.canShow\([^)]*\)\) return@read null""")
        val submitGate = hideUnlessAllowed.find(submit)
        val insightGate = hideUnlessAllowed.find(insight)
        assertTrue("submitScoreAndGetImprovement must return null unless the gate allows a ranking",
            submitGate != null && submitGate.range.first < submit.indexOf("RankingImprovement("))
        assertTrue("getCompetitiveInsight must return null unless the gate allows an insight",
            insightGate != null && insightGate.range.first < insight.indexOf("CompetitiveInsight("))
    }
}
