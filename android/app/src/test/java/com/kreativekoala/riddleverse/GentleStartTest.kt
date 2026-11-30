package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Word Hive goal and Linkup opening for players who have not finished one yet (flags word_hive_gentle_goal, linkup_gentle_start). */
class GentleStartTest {
    private val lists get() = WordPuzzleTestSupport.lists
    private val rank: Map<String, Int> by lazy { lists.common.withIndex().associate { it.value to it.index } }

    // ---------------------------------------------------------------- Word Hive

    @Test fun hiveGoalIsUnchangedWhenTheFlagIsOff() {
        assertEquals(4, WordHiveRules.targetRankIndex("easy"))
        assertEquals(5, WordHiveRules.targetRankIndex("medium"))
        assertEquals(6, WordHiveRules.targetRankIndex("hard"))
        assertEquals(WordHiveRules.targetRankIndex("medium"), WordHiveRules.targetRankIndex("medium", gentle = false))
    }

    @Test fun gentleHiveGoalIsLowerForMediumAndHardAndNeverHigher() {
        assertEquals("Solid", WordHiveRules.ranks[WordHiveRules.targetRankIndex("easy", gentle = true)].first)
        assertEquals("Solid", WordHiveRules.ranks[WordHiveRules.targetRankIndex("medium", gentle = true)].first)
        assertEquals("Sharp", WordHiveRules.ranks[WordHiveRules.targetRankIndex("hard", gentle = true)].first)
        for (d in listOf("easy", "medium", "hard", "Medium", "unknown")) {
            assertTrue(d, WordHiveRules.targetRankIndex(d, gentle = true) <= WordHiveRules.targetRankIndex(d))
        }
    }

    /** Fewest words a player has to find, if they find the most common words first (a floor: real players are slower). */
    private fun wordsNeeded(p: WordHivePuzzle, rankIdx: Int): Int {
        val pct = WordHiveRules.ranks[rankIdx].second
        var score = 0
        var found = 0
        for (w in p.words.sortedBy { rank[it] ?: Int.MAX_VALUE }) {
            score += WordHiveRules.wordScore(w, p.letterSet); found++
            if (WordHiveRules.rankIndex(score, p.maxScore) >= rankIdx) break
        }
        assertTrue("goal reachable", WordHiveRules.rankIndex(p.words.sumOf { WordHiveRules.wordScore(it, p.letterSet) }, p.maxScore) >= rankIdx)
        return found.also { assertTrue(pct >= 0) }
    }

    private fun median(xs: List<Int>) = xs.sorted()[xs.size / 2]

    @Test fun gentleGoalNeedsClearlyFewerWordsThanTheCurrentOneOnTheRealWordList() {
        for ((difficulty, maxMedianGentle) in listOf("medium" to 10, "hard" to 22)) {
            val puzzles = (1L..40L).mapNotNull { WordHiveGenerator.generate(lists, difficulty, it) }
            assertEquals(40, puzzles.size)
            val current = median(puzzles.map { wordsNeeded(it, WordHiveRules.targetRankIndex(difficulty)) })
            val gentle = median(puzzles.map { wordsNeeded(it, WordHiveRules.targetRankIndex(difficulty, gentle = true)) })
            println("word hive $difficulty: words to find, median current=$current gentle=$gentle")
            assertTrue("$difficulty gentle median $gentle", gentle <= maxMedianGentle)
            assertTrue("$difficulty current median $current should exceed gentle $gentle", current > gentle + 3)
        }
    }

    // ---------------------------------------------------------------- Linkup

    private val puzzle = LinkupPuzzle(
        "t",
        listOf(
            LinkupGroup(1, "Fruit", listOf("APPLE", "PEAR", "PLUM", "FIG")),
            LinkupGroup(2, "Colours", listOf("RED", "BLUE", "PINK", "TEAL")),
            LinkupGroup(3, "Words before FLY", listOf("BUTTER", "DRAGON", "FIRE", "HORSE")),
            LinkupGroup(4, "Hide an animal", listOf("BOWL", "SCOWL", "STEEL", "GRAPE")),
        )
    )

    @Test fun normalOpeningIsAnEmptyBoard() {
        assertEquals(LinkupState(), LinkupRules.openingState(puzzle, gentle = false))
    }

    @Test fun gentleOpeningSolvesTheEasiestGroupAndNothingElse() {
        val s = LinkupRules.openingState(puzzle, gentle = true)
        assertEquals(listOf(0), s.solved)
        assertEquals(0, s.mistakes); assertEquals(0, s.hints)
        assertFalse(LinkupRules.isOver(s))
        assertEquals(12, LinkupRules.available(puzzle, s).size)
        assertFalse("FIG" in LinkupRules.available(puzzle, s))
    }

    @Test fun gentleOpeningPicksTheLowestTierWhateverTheOrder() {
        val shuffled = LinkupPuzzle("t2", puzzle.groups.reversed())
        val s = LinkupRules.openingState(shuffled, gentle = true)
        assertEquals(1, shuffled.groups[s.solved.single()].tier)
    }

    @Test fun aGentleOpeningStillPlaysToAWin() {
        var s = LinkupRules.openingState(puzzle, gentle = true)
        for (g in listOf(1, 2, 3)) {
            for (w in puzzle.groups[g].words) s = LinkupRules.toggle(puzzle, s, w)
            val (next, result) = LinkupRules.submit(puzzle, s)
            assertEquals(LinkupResult.SOLVED, result)
            s = next
        }
        assertTrue(LinkupRules.isWon(s))
        assertEquals(LinkupRules.profile("easy").baseScore, LinkupRules.score(s, LinkupRules.profile("easy")))
    }

    @Test fun onlyPlayersWithoutAWinGetTheGentleOpening() {
        assertTrue(LinkupRules.useGentleOpening(flagOn = true, gamesWon = 0))
        assertFalse(LinkupRules.useGentleOpening(flagOn = true, gamesWon = 1))
        assertFalse(LinkupRules.useGentleOpening(flagOn = false, gamesWon = 0))
    }

    @Test fun everyPuzzleInTheBankHasAnEasiestGroupToOpenWith() {
        val text = java.io.File("src/main/assets/linkup/puzzles.json").takeIf { it.exists() }
            ?: java.io.File("app/src/main/assets/linkup/puzzles.json").takeIf { it.exists() }
            ?: java.io.File("android/app/src/main/assets/linkup/puzzles.json")
        val bank = LinkupBank.parse(text.readText())
        assertEquals(152, bank.puzzles.size)
        for (p in bank.puzzles) {
            val s = LinkupRules.openingState(p, gentle = true)
            assertEquals(p.id, 1, p.groups[s.solved.single()].tier)
            assertEquals(p.id, 12, LinkupRules.available(p, s).size)
        }
    }

    // ---------------------------------------------------------------- Linkup tile text

    @Test fun aTileThatFitsKeepsTheSizeItAlwaysHad() {
        assertEquals(15f, LinkupTileText.sp(5, 1f), 0f)
        assertEquals(15f, LinkupTileText.sp(6, 1f), 0f)
        assertEquals(13f, LinkupTileText.sp(7, 1f), 0f)
        assertEquals(13f, LinkupTileText.sp(8, 1f), 0f)
        assertEquals(11f, LinkupTileText.sp(9, 1f), 0f)
        assertEquals(11f, LinkupTileText.sp(14, 1f), 0f)
        for (len in 1..20) assertFalse("len $len", LinkupTileText.wraps(len, 1f))
    }

    @Test fun textNeverGetsSmallerThanTenSp() {
        for (len in 1..20) {
            var shrink = 1f
            repeat(60) { shrink = LinkupTileText.nextShrink(len, shrink, overflowed = true) }
            assertTrue("len $len size ${LinkupTileText.sp(len, shrink)}", LinkupTileText.sp(len, shrink) >= 10f)
            assertTrue("len $len wraps at the floor", LinkupTileText.wraps(len, shrink))
        }
    }

    @Test fun anOverflowingWordShrinksStepByStepUntilItWraps() {
        assertEquals(0.92f, LinkupTileText.nextShrink(12, 1f, overflowed = true), 0.0001f)
        assertEquals(1f, LinkupTileText.nextShrink(12, 1f, overflowed = false), 0f)     // fits: unchanged
        val sizes = generateSequence(1f) { LinkupTileText.nextShrink(12, it, true).takeIf { n -> n != it } }.map { LinkupTileText.sp(12, it) }.toList()
        assertEquals(11f, sizes.first(), 0f)
        assertTrue(sizes.zipWithNext().all { (a, b) -> b <= a })
        assertEquals(10f, sizes.last(), 0f)
    }

    @Test fun wrappingStartsWhereTheSizeReachesTheFloor() {
        assertFalse(LinkupTileText.wraps(12, 0.95f))   // 10.45 sp: still shrinking
        assertTrue(LinkupTileText.wraps(12, 0.9f))     // 9.9 sp would be below the floor: wraps at 10 sp
        assertEquals(10f, LinkupTileText.sp(12, 0.9f), 0f)
        assertEquals(0.9f, LinkupTileText.nextShrink(12, 0.9f, overflowed = true), 0f)  // no further shrinking
    }
}
