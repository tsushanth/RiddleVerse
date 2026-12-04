package com.kreativekoala.riddleverse

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Arrays

/**
 * The grid_logic_solvable switch in [GridPuzzleFactory]: off is exactly what the original generators give (checked against the
 * generators themselves and against digests taken from main), on gives boards that deduction alone can finish.
 */
class GridLogicFactoryTest {
    private val seeds = longArrayOf(1, 2, 3, 7, 42, 2026)
    private val tiers = listOf("easy", "medium", "hard")

    /** The board main builds: the original generator, no flag involved. Written out here so it cannot follow the factory. */
    private fun original(g: GridGame, d: String, seed: Long): GridSpec = when (g) {
        GridGame.SUDOKU -> SudokuGenerator.generate(d, seed).let { GridSpec(g, it.size, d, it.puzzle, it.solution, boxRows = it.boxRows, boxCols = it.boxCols) }
        GridGame.BINAIRO -> BinairoGenerator.generate(d, seed).let { GridSpec(g, it.size, d, it.puzzle, it.solution) }
        GridGame.CAGE_MATH -> KenKenGenerator.generate(d, seed).let { GridSpec(g, it.size, d, IntArray(it.size * it.size), it.solution, cages = it.cages, cageOf = it.cageOf) }
        GridGame.SIGN_GRID -> FutoshikiGenerator.generate(d, seed).let { GridSpec(g, it.size, d, it.givens, it.solution, hRel = it.hRel, vRel = it.vRel) }
    }

    /** The board the logic generators give for the same seed. */
    private fun logic(g: GridGame, d: String, seed: Long): GridSpec = when (g) {
        GridGame.SUDOKU -> LogicGridGenerators.sudoku(d, seed).let { GridSpec(g, it.size, d, it.puzzle, it.solution, boxRows = it.boxRows, boxCols = it.boxCols) }
        GridGame.BINAIRO -> LogicGridGenerators.binary(d, seed).let { GridSpec(g, it.size, d, it.puzzle, it.solution) }
        GridGame.CAGE_MATH -> LogicGridGenerators.cageMath(d, seed).let { GridSpec(g, it.size, d, IntArray(it.size * it.size), it.solution, cages = it.cages, cageOf = it.cageOf) }
        GridGame.SIGN_GRID -> LogicGridGenerators.signGrid(d, seed).let { GridSpec(g, it.size, d, it.givens, it.solution, hRel = it.hRel, vRel = it.vRel) }
    }

    private fun cagesText(s: GridSpec) = s.cages.joinToString(";") { c -> "${c.cells.joinToString(",")}${c.op}${c.target}" }

    private fun assertSame(label: String, a: GridSpec, b: GridSpec) {
        assertEquals(label, a.n, b.n)
        assertArrayEquals("$label given", a.given, b.given)
        assertArrayEquals("$label solution", a.solution, b.solution)
        assertArrayEquals("$label cageOf", a.cageOf, b.cageOf)
        assertEquals("$label cages", cagesText(a), cagesText(b))
        assertArrayEquals("$label hRel", a.hRel, b.hRel)
        assertArrayEquals("$label vRel", a.vRel, b.vRel)
    }

    private fun same(a: GridSpec, b: GridSpec) = runCatching { assertSame("", a, b) }.isSuccess

    /** Every cell's value the player can fill is reached by the deduction rules alone. */
    private fun byLogic(s: GridSpec): Boolean = when (s.game) {
        GridGame.SUDOKU -> GridLogicSolver.sudokuSolve(s.n, s.boxRows, s.boxCols, s.given)
        GridGame.BINAIRO -> GridLogicSolver.binairoSolve(s.n, s.given)
        GridGame.CAGE_MATH -> GridLogicSolver.cageMathSolve(s.n, s.cages)
        GridGame.SIGN_GRID -> GridLogicSolver.signGridSolve(s.n, s.given, s.hRel, s.vRel)
    }?.contentEquals(s.solution) == true

    /** A tier where the flag changes boards often enough to find one in a small sample, and that is quick to build. */
    private fun busyTier(g: GridGame) = when (g) {
        GridGame.SUDOKU -> "hard"; GridGame.BINAIRO -> "medium"; GridGame.CAGE_MATH -> "hard"; GridGame.SIGN_GRID -> "medium"
    }

    /** How many seeds to look through for a board the flag changes: Cage Math needs a guess on only about one board in twenty. */
    private fun sample(g: GridGame) = if (g == GridGame.CAGE_MATH) 400L else 60L

    // ---- flag off ----

    @Test fun offIsExactlyTheOriginalGeneratorForEveryGameTierAndSeed() {
        for (g in GridGame.values()) for (d in tiers) for (s in seeds) {
            assertSame("$g/$d/$s", original(g, d, s), GridPuzzleFactory.build(g, d, s))
            assertSame("$g/$d/$s explicit", original(g, d, s), GridPuzzleFactory.build(g, d, s, humanSolvable = false))
        }
    }

    @Test fun offBoardsAreTheOnesMainBuilds() {
        // Digests of the boards main builds (generators untouched), so a change to the default path shows here even if the
        // original generators and the factory were changed together.
        val pinned = mapOf(
        "SUDOKU/easy/1" to -1254226154,
        "SUDOKU/easy/7" to -1181839412,
        "SUDOKU/easy/42" to -623653804,
        "SUDOKU/medium/1" to 686587258,
        "SUDOKU/medium/7" to -2029219906,
        "SUDOKU/medium/42" to 641653071,
        "SUDOKU/hard/1" to -1424898739,
        "SUDOKU/hard/7" to 2005127106,
        "SUDOKU/hard/42" to 186054244,
        "BINAIRO/easy/1" to -740412306,
        "BINAIRO/easy/7" to -1018470990,
        "BINAIRO/easy/42" to 1355703536,
        "BINAIRO/medium/1" to 829226443,
        "BINAIRO/medium/7" to -1871728555,
        "BINAIRO/medium/42" to -746408357,
        "BINAIRO/hard/1" to 1868728496,
        "BINAIRO/hard/7" to 1102559678,
        "BINAIRO/hard/42" to -1179390216,
        "CAGE_MATH/easy/1" to 981530898,
        "CAGE_MATH/easy/7" to 211163738,
        "CAGE_MATH/easy/42" to -173912717,
        "CAGE_MATH/medium/1" to 1021771374,
        "CAGE_MATH/medium/7" to -1394959975,
        "CAGE_MATH/medium/42" to 1083112722,
        "CAGE_MATH/hard/1" to -654943818,
        "CAGE_MATH/hard/7" to 1375346868,
        "CAGE_MATH/hard/42" to 2081710709,
        "SIGN_GRID/easy/1" to -629914516,
        "SIGN_GRID/easy/7" to -464190893,
        "SIGN_GRID/easy/42" to -1505529864,
        "SIGN_GRID/medium/1" to -1258001197,
        "SIGN_GRID/medium/7" to -1467578767,
        "SIGN_GRID/medium/42" to 794229583,
        "SIGN_GRID/hard/1" to -953343308,
        "SIGN_GRID/hard/7" to -1828556387,
        "SIGN_GRID/hard/42" to 2006760565
        )
        var checked = 0
        for (g in GridGame.values()) for (d in tiers) for (s in longArrayOf(1, 7, 42)) {
            assertEquals("$g/$d/$s", pinned["${g.name}/$d/$s"], digest(GridPuzzleFactory.build(g, d, s)))
            checked++
        }
        assertEquals(36, checked)
        assertEquals(36, pinned.size)
    }

    private fun digest(s: GridSpec): Int {
        var h = 17
        for (a in listOf(s.given, s.solution, s.cageOf, s.hRel, s.vRel)) h = h * 31 + Arrays.hashCode(a)
        return h
    }

    // ---- the switch does something, for every game ----

    @Test fun theFlagChangesSomeBoardOfEveryGame() {
        for (g in GridGame.values()) {
            val d = busyTier(g)
            val changed = (1L..sample(g)).count { !same(original(g, d, it), GridPuzzleFactory.build(g, d, it, humanSolvable = true)) }
            assertTrue("$g/$d: the flag changed $changed of ${sample(g)} boards", changed >= 1)
        }
    }

    @Test fun onIsTheLogicGeneratorForEveryGame() {
        for (g in GridGame.values()) for (d in listOf(busyTier(g), "easy")) for (s in 1L..40L) {
            assertSame("$g/$d/$s", logic(g, d, s), GridPuzzleFactory.build(g, d, s, humanSolvable = true))
        }
    }

    @Test fun onBoardsAreFinishedByDeductionAloneAndOffBoardsOftenAreNot() {
        for (g in GridGame.values()) {
            val d = busyTier(g)
            var needGuess = 0
            for (s in 1L..sample(g)) {
                assertTrue("$g/$d/$s on", byLogic(GridPuzzleFactory.build(g, d, s, humanSolvable = true)))
                if (!byLogic(GridPuzzleFactory.build(g, d, s))) needGuess++
            }
            assertTrue("$g/$d: $needGuess of ${sample(g)} plain boards need a guess", needGuess >= 1)
        }
    }

    @Test fun onKeepsTheSolutionAndOnlyAddsClues() {
        for (g in GridGame.values()) for (d in tiers) for (s in seeds) {
            val plain = GridPuzzleFactory.build(g, d, s)
            val on = GridPuzzleFactory.build(g, d, s, humanSolvable = true)
            assertEquals("$g/$d/$s size", plain.n, on.n)
            assertArrayEquals("$g/$d/$s solution", plain.solution, on.solution)
            for (i in plain.given.indices) if (plain.given[i] != 0) assertEquals(plain.given[i], on.given[i])
            assertTrue("$g/$d/$s never fewer clues", on.given.count { it != 0 } >= plain.given.count { it != 0 })
            assertArrayEquals("$g/$d/$s signs", plain.hRel, on.hRel)
            assertArrayEquals("$g/$d/$s signs", plain.vRel, on.vRel)
        }
    }

    @Test fun onBoardsPlayToAWin() {
        for (g in GridGame.values()) for (d in tiers) {
            val spec = GridPuzzleFactory.build(g, d, 5L, humanSolvable = true)
            val state = GridPlayState(spec)
            for (i in 0 until state.cells) if (!state.isGiven(i)) { state.select(i); state.enter(spec.solution[i]) }
            assertEquals("$g/$d", GridStatus.WON, state.status)
            assertEquals("$g/$d no mistakes", 0, state.mistakes)
        }
    }
}
