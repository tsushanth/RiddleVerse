package com.kreativekoala.riddleverse

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The grid_logic_solvable switch in [GridPuzzleFactory]: off keeps today's boards exactly, on gives boards solvable by deduction. */
class GridLogicFactoryTest {
    private val seeds = longArrayOf(1, 2, 3, 7, 42, 2026)

    @Test fun offIsTheCurrentBoardForEveryGameTierAndSeed() {
        for (g in GridGame.values()) for (d in listOf("easy", "medium", "hard")) for (s in seeds) {
            val plain = GridPuzzleFactory.build(g, d, s)
            val off = GridPuzzleFactory.build(g, d, s, humanSolvable = false)
            assertArrayEquals("$g/$d/$s given", plain.given, off.given)
            assertArrayEquals("$g/$d/$s solution", plain.solution, off.solution)
        }
    }

    @Test fun onKeepsTheSolutionAndOnlyAddsClues() {
        for (g in GridGame.values()) for (d in listOf("easy", "medium", "hard")) for (s in seeds) {
            val plain = GridPuzzleFactory.build(g, d, s)
            val on = GridPuzzleFactory.build(g, d, s, humanSolvable = true)
            assertEquals("$g/$d/$s size", plain.n, on.n)
            assertArrayEquals("$g/$d/$s solution", plain.solution, on.solution)
            for (i in plain.given.indices) if (plain.given[i] != 0) assertEquals(plain.given[i], on.given[i])
            assertTrue("$g/$d/$s never fewer clues", on.given.count { it != 0 } >= plain.given.count { it != 0 })
        }
    }

    @Test fun onBoardsPlayToAWin() {
        for (g in GridGame.values()) for (d in listOf("easy", "medium", "hard")) {
            val spec = GridPuzzleFactory.build(g, d, 5L, humanSolvable = true)
            val state = GridPlayState(spec)
            for (i in 0 until state.cells) if (!state.isGiven(i)) { state.select(i); state.enter(spec.solution[i]) }
            assertEquals("$g/$d", GridStatus.WON, state.status)
            assertEquals("$g/$d no mistakes", 0, state.mistakes)
        }
    }
}
