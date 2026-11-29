package com.kreativekoala.riddleverse

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The grid games: can every board be finished by deduction, with no guessing? Uses independent brute-force counters
 * (written here, sharing no code with the generators) to prove each board has exactly one solution.
 */
class GridLogicSolverTest {

    private val tiers = listOf("easy", "medium", "hard")
    private val seeds = 1L..30L

    // ---------------------------------------------------------------- the solver itself

    @Test fun sudokuSolverFinishesASimpleBoardAndRefusesAnEmptyOne() {
        val solved = intArrayOf(1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1)
        val board = solved.copyOf().also { it[0] = 0; it[5] = 0; it[10] = 0; it[15] = 0 }
        assertArrayEquals(solved, GridLogicSolver.sudokuSolve(4, 2, 2, board))
        assertNull(GridLogicSolver.sudokuSolve(4, 2, 2, IntArray(16)))
    }

    @Test fun sudokuSolverRejectsContradictoryClues() {
        val bad = IntArray(16).also { it[0] = 1; it[1] = 1 }
        assertNull(GridLogicSolver.sudokuSolve(4, 2, 2, bad))
    }

    @Test fun signGridSolverUsesTheSigns() {
        // 3x3, no digits given: only the signs pin the square 1 2 3 / 2 3 1 / 3 1 2 down.
        val h = intArrayOf(1, 1, 1, -1, -1, 1)          // row 0: 1<2<3, row 1: 2<3>1, row 2: 3>1<2
        val v = intArrayOf(1, 1, -1, 1, -1, 1)          // columns: 1<2<3, 2<3>1, 3>1<2
        assertArrayEquals(intArrayOf(1, 2, 3, 2, 3, 1, 3, 1, 2), GridLogicSolver.signGridSolve(3, IntArray(9), h, v))
        assertNull(GridLogicSolver.signGridSolve(3, IntArray(9), IntArray(6), IntArray(6)))
    }

    @Test fun binarySolverFollowsTheNoThreeInARowRule() {
        // 4x4: 0 0 . . forces 1 1 in the first row; the rest follows from the counts and the same rule
        val g = intArrayOf(1, 1, 0, 0,  0, 0, 0, 0,  0, 0, 0, 0,  0, 0, 0, 0)
        assertNull(GridLogicSolver.binairoSolve(4, g))   // far too few clues: refuse rather than guess
        val full = BinairoGenerator.generate(4, 16, 3L)
        assertArrayEquals(full.solution, GridLogicSolver.binairoSolve(4, full.puzzle))
    }

    // ---------------------------------------------------------------- the generators: unique + same solution + by logic

    @Test fun logicSudokuIsUniqueAndSolvedByDeduction() {
        for (d in tiers) for (s in seeds) {
            val p = LogicGridGenerators.sudoku(d, s)
            assertEquals("$d/$s unique", 1, bruteSudoku(p.size, p.boxRows, p.boxCols, p.puzzle))
            assertArrayEquals("$d/$s", p.solution, GridLogicSolver.sudokuSolve(p.size, p.boxRows, p.boxCols, p.puzzle))
            for (i in p.puzzle.indices) if (p.puzzle[i] != 0) assertEquals(p.solution[i], p.puzzle[i])
        }
    }

    @Test fun logicSignGridIsUniqueAndSolvedByDeduction() {
        for (d in tiers.take(3)) for (s in seeds) {
            val p = LogicGridGenerators.signGrid(d, s)
            assertEquals("$d/$s unique", 1, bruteSignGrid(p))
            assertArrayEquals("$d/$s", p.solution, GridLogicSolver.signGridSolve(p.size, p.givens, p.hRel, p.vRel))
            assertTrue("$d/$s rules hold for the solution", FutoshikiGenerator.isSolved(p, p.solution))
        }
    }

    @Test fun logicCageMathIsUniqueAndSolvedByDeduction() {
        for (d in tiers) for (s in seeds) {
            val p = LogicGridGenerators.cageMath(d, s)
            assertEquals("$d/$s unique", 1, bruteCage(p))
            assertArrayEquals("$d/$s", p.solution, GridLogicSolver.cageMathSolve(p.size, p.cages))
            assertEquals((0 until p.size * p.size).toList(), p.cages.flatMap { it.cells.toList() }.sorted())
            for (c in p.cages) assertTrue(KenKenGenerator.cageSatisfied(c, c.cells.map { p.solution[it] }))
        }
    }

    @Test fun logicBinaryIsUniqueAndSolvedByDeduction() {
        for (d in tiers) for (s in seeds) {
            val p = LogicGridGenerators.binary(d, s)
            assertEquals("$d/$s unique", 1, bruteBinary(p.size, p.puzzle))
            assertArrayEquals("$d/$s", p.solution, GridLogicSolver.binairoSolve(p.size, p.puzzle))
            for (i in p.puzzle.indices) if (p.puzzle[i] != 0) assertEquals(p.solution[i], p.puzzle[i])
        }
    }

    @Test fun logicGeneratorsAreDeterministic() {
        assertArrayEquals(LogicGridGenerators.signGrid("hard", 9).givens, LogicGridGenerators.signGrid("hard", 9).givens)
        assertArrayEquals(LogicGridGenerators.binary("medium", 9).puzzle, LogicGridGenerators.binary("medium", 9).puzzle)
        assertArrayEquals(LogicGridGenerators.sudoku("hard", 9).puzzle, LogicGridGenerators.sudoku("hard", 9).puzzle)
    }

    @Test fun logicBoardsKeepTheirTierSize() {
        assertEquals(listOf(4, 6, 9), tiers.map { LogicGridGenerators.sudoku(it, 4).size })
        assertEquals(listOf(4, 5, 6), tiers.map { LogicGridGenerators.signGrid(it, 4).size })
        assertEquals(listOf(4, 5, 6), tiers.map { LogicGridGenerators.cageMath(it, 4).size })
        assertEquals(listOf(6, 8, 10), tiers.map { LogicGridGenerators.binary(it, 4).size })
    }

    // ---------------------------------------------------------------- how often today's boards need a guess (characterisation)

    @Test fun todaysBinaryAndSignGridBoardsOftenNeedAGuess() {
        // Today's generators keep any board with one solution. These counts are why the flagged generators exist.
        val binMedium = seeds.count { !GridLogicSolver.binairoByLogic(BinairoGenerator.generate("medium", it)) }
        val binHard = seeds.count { !GridLogicSolver.binairoByLogic(BinairoGenerator.generate("hard", it)) }
        val signHard = seeds.count { !GridLogicSolver.signGridByLogic(FutoshikiGenerator.generate("hard", it)) }
        println("needs a guess today (of ${seeds.count()}): binary medium=$binMedium binary hard=$binHard sign grid hard=$signHard")
        assertTrue("binary medium: $binMedium", binMedium >= seeds.count() / 2)
        assertTrue("binary hard: $binHard", binHard >= seeds.count() / 2)
        assertTrue("sign grid hard: $signHard", signHard >= seeds.count() / 4)
    }

    @Test fun logicGeneratorsNeedNoGuessAnywhere() {
        for (d in tiers) for (s in seeds) {
            assertTrue("sudoku $d/$s", GridLogicSolver.sudokuByLogic(LogicGridGenerators.sudoku(d, s)))
            assertTrue("sign $d/$s", GridLogicSolver.signGridByLogic(LogicGridGenerators.signGrid(d, s)))
            assertTrue("cage $d/$s", GridLogicSolver.cageMathByLogic(LogicGridGenerators.cageMath(d, s)))
            assertTrue("binary $d/$s", GridLogicSolver.binairoByLogic(LogicGridGenerators.binary(d, s)))
        }
    }

    // ================================================================ independent brute-force counters (up to 2)

    private fun bruteSudoku(n: Int, br: Int, bc: Int, puzzle: IntArray): Int {
        val g = puzzle.copyOf(); var count = 0
        fun ok(i: Int, d: Int): Boolean {
            val r = i / n; val c = i % n
            for (k in 0 until n) { if (g[r * n + k] == d || g[k * n + c] == d) return false }
            val r0 = r / br * br; val c0 = c / bc * bc
            for (a in 0 until br) for (b in 0 until bc) if (g[(r0 + a) * n + c0 + b] == d) return false
            return true
        }
        fun go(i: Int) {
            if (count >= 2) return
            if (i == n * n) { count++; return }
            if (g[i] != 0) { val d = g[i]; g[i] = 0; val fine = ok(i, d); g[i] = d; if (fine) go(i + 1); return }
            for (d in 1..n) if (ok(i, d)) { g[i] = d; go(i + 1); g[i] = 0 }
        }
        go(0); return count
    }

    private fun bruteSignGrid(p: FutoshikiPuzzle): Int {
        val n = p.size; val g = IntArray(n * n); var count = 0
        fun go(i: Int) {
            if (count >= 2) return
            if (i == n * n) { count++; return }
            val r = i / n; val c = i % n
            for (d in 1..n) {
                if (p.givens[i] != 0 && p.givens[i] != d) continue
                var ok = true
                for (k in 0 until c) if (g[r * n + k] == d) ok = false
                for (k in 0 until r) if (g[k * n + c] == d) ok = false
                if (ok && c > 0) { val rel = p.hRel[r * (n - 1) + c - 1]; val l = g[i - 1]; if ((rel == 1 && l >= d) || (rel == -1 && l <= d)) ok = false }
                if (ok && r > 0) { val rel = p.vRel[(r - 1) * n + c]; val u = g[i - n]; if ((rel == 1 && u >= d) || (rel == -1 && u <= d)) ok = false }
                if (!ok) continue
                g[i] = d; go(i + 1); g[i] = 0
            }
        }
        go(0); return count
    }

    private fun bruteCage(p: KenKenPuzzle): Int {
        val n = p.size; val g = IntArray(n * n); var count = 0
        fun cageOk(i: Int): Boolean {
            val cage = p.cages[p.cageOf[i]]
            if (cage.cells.any { it > i }) return true      // not complete yet
            val v = cage.cells.map { g[it] }
            return when (cage.op) {
                '=' -> v[0] == cage.target
                '+' -> v.sum() == cage.target
                '*' -> v.fold(1) { a, b -> a * b } == cage.target
                '-' -> Math.abs(v[0] - v[1]) == cage.target
                else -> v.max() % v.min() == 0 && v.max() / v.min() == cage.target
            }
        }
        fun go(i: Int) {
            if (count >= 2) return
            if (i == n * n) { count++; return }
            val r = i / n; val c = i % n
            for (d in 1..n) {
                var ok = true
                for (k in 0 until c) if (g[r * n + k] == d) ok = false
                for (k in 0 until r) if (g[k * n + c] == d) ok = false
                if (!ok) continue
                g[i] = d
                if (cageOk(i)) go(i + 1)
                g[i] = 0
            }
        }
        go(0); return count
    }

    private fun bruteBinary(n: Int, puzzle: IntArray): Int {
        val g = puzzle.copyOf(); var count = 0
        fun lineOk(get: (Int) -> Int, upTo: Int): Boolean {
            var ones = 0; var twos = 0
            for (k in 0..upTo) { val v = get(k); if (v == 1) ones++ else if (v == 2) twos++ }
            if (ones > n / 2 || twos > n / 2) return false
            for (k in 2..upTo) { val v = get(k); if (v != 0 && v == get(k - 1) && v == get(k - 2)) return false }
            return true
        }
        fun go(i: Int) {
            if (count >= 2) return
            if (i == n * n) {
                for (a in 0 until n) for (b in a + 1 until n) {
                    if ((0 until n).all { g[a * n + it] == g[b * n + it] }) return
                    if ((0 until n).all { g[it * n + a] == g[it * n + b] }) return
                }
                count++; return
            }
            val r = i / n; val c = i % n
            val fixed = puzzle[i]
            for (v in 1..2) {
                if (fixed != 0 && fixed != v) continue
                g[i] = v
                if (lineOk({ g[r * n + it] }, c) && lineOk({ g[it * n + c] }, r)) go(i + 1)
                g[i] = fixed
            }
        }
        go(0); return count
    }
}
