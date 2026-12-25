package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Home "Trending" row must never show a play count that was not measured. There is no measured per-game count
 * source in the app, so the row shows no counts at all; a count appears only if a real one is supplied and is big
 * enough to mean something.
 */
class TrendingCountsTest {

    @Test fun defaultListHasNoCounts() {
        val list = TrendingCounts.build()
        assertEquals(TrendingCounts.EDITORIAL_ORDER, list.map { it.puzzleType })
        assertTrue(list.all { it.recentStarts == null })
        assertTrue(list.all { TrendingCounts.displayable(it.recentStarts) == null })
    }

    @Test fun noInventedNumberSurvivesInTheSource() {
        // The old constants were 300, 593, 450, 380, 320, 285 and growth rates 0.20f ... 0.10f.
        val src = File("src/main/java/com/kreativekoala/riddleverse/ForYouTab.kt").readText()
        val body = src.substringAfter("suspend fun getGlobalTrending()").substringBefore("suspend fun getPersonalizedRecommendations")
        assertTrue("getGlobalTrending must take the list from TrendingCounts", body.contains("TrendingCounts.build()"))
        assertFalse("getGlobalTrending must not build entries with counts", body.contains("TrendingPuzzle("))
        assertFalse(Regex("""\b(300|593|450|380|320|285)\b""").containsMatchIn(body))
    }

    @Test fun smallRealCountsAreNotShown() {
        assertNull(TrendingCounts.displayable(null))
        assertNull(TrendingCounts.displayable(0))
        assertNull(TrendingCounts.displayable(TrendingCounts.MIN_DISPLAY_COUNT - 1))
        assertEquals(TrendingCounts.MIN_DISPLAY_COUNT, TrendingCounts.displayable(TrendingCounts.MIN_DISPLAY_COUNT))
        assertEquals(500, TrendingCounts.displayable(500))
    }

    @Test fun realCountsBelowThresholdAreDropped() {
        val list = TrendingCounts.build(mapOf("math" to 24, "anagram" to 3))
        assertTrue(list.all { it.recentStarts == null })
        assertEquals(TrendingCounts.EDITORIAL_ORDER, list.map { it.puzzleType })
    }

    @Test fun realCountsAboveThresholdRankByCountAndRestFollowWithoutCount() {
        val list = TrendingCounts.build(mapOf("math" to 61, "anagram" to 111, "realorai" to 6, "colormatching" to 16))
        assertEquals(listOf("anagram", "math"), list.take(2).map { it.puzzleType })
        assertEquals(listOf(111, 61), list.take(2).map { it.recentStarts })
        assertEquals(listOf(1, 2), list.take(2).map { it.rank })
        // the others keep editorial order, carry no count, and their ranks continue after the counted ones
        assertEquals(listOf("realorai", "memorysquares", "colormatching", "triangledotmemory"), list.drop(2).map { it.puzzleType })
        assertTrue(list.drop(2).all { it.recentStarts == null })
        assertEquals(listOf(3, 4, 5, 6), list.drop(2).map { it.rank })
    }

    @Test fun countsForGamesNotInTheRowAreIgnored() {
        val list = TrendingCounts.build(mapOf("sudoku" to 900))
        assertEquals(6, list.size)
        assertTrue(list.all { it.recentStarts == null })
    }
}
