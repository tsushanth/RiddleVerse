package com.kreativekoala.riddleverse

import kotlin.random.Random

/**
 * Grid puzzles that never need a guess. The normal generators keep a puzzle as soon as it has exactly one solution, which
 * says nothing about how a person gets there: many such puzzles can only be finished by trying a digit and seeing whether
 * it breaks later, and a wrong digit costs a life. These generators start from the normal puzzle and, if the deduction
 * rules in [GridLogicSolver] get stuck, give clues back (digits, signs-with-digits, cages split into single cells) until
 * they do not. The result always has the same unique solution as the puzzle it started from.
 *
 * Used only when the grid_logic_solvable flag is on.
 */
object LogicGridGenerators {

    fun sudoku(difficulty: String, seed: Long): SudokuPuzzle {
        val p = SudokuGenerator.generate(difficulty, seed)
        if (GridLogicSolver.sudokuByLogic(p)) return p
        val puzzle = p.puzzle.copyOf()
        for (cell in hidden(puzzle, Random(seed xor SALT))) {
            puzzle[cell] = p.solution[cell]
            if (GridLogicSolver.sudokuByLogic(p.size, p.boxRows, p.boxCols, puzzle)) break
        }
        return SudokuPuzzle(p.size, p.boxRows, p.boxCols, puzzle, p.solution)
    }

    fun signGrid(difficulty: String, seed: Long): FutoshikiPuzzle {
        val p = FutoshikiGenerator.generate(difficulty, seed)
        if (GridLogicSolver.signGridByLogic(p)) return p
        val givens = p.givens.copyOf()
        for (cell in hidden(givens, Random(seed xor SALT))) {
            givens[cell] = p.solution[cell]
            if (GridLogicSolver.signGridByLogic(p.size, givens, p.hRel, p.vRel)) break
        }
        return FutoshikiPuzzle(p.size, givens, p.hRel, p.vRel, p.solution)
    }

    fun cageMath(difficulty: String, seed: Long): KenKenPuzzle {
        val p = KenKenGenerator.generate(difficulty, seed)
        if (GridLogicSolver.cageMathByLogic(p)) return p
        // Split the largest cages into single cells (their value is then given away) until deduction is enough.
        var cages = p.cages
        val rnd = Random(seed xor SALT)
        while (!GridLogicSolver.cageMathByLogic(p.size, cages)) {
            val multi = cages.filter { it.cells.size > 1 }
            if (multi.isEmpty()) break   // all single cells: always solvable
            val biggest = multi.maxOf { it.cells.size }
            val victim = multi.filter { it.cells.size == biggest }.let { it[rnd.nextInt(it.size)] }
            cages = (cages.filter { it !== victim } + victim.cells.map { KenKenCage(intArrayOf(it), '=', p.solution[it]) })
                .sortedBy { it.cells.min() }
        }
        return KenKenPuzzle(p.size, cages, p.solution)
    }

    fun binary(difficulty: String, seed: Long): BinairoPuzzle {
        val p = BinairoGenerator.generate(difficulty, seed)
        if (GridLogicSolver.binairoByLogic(p)) return p
        val puzzle = p.puzzle.copyOf()
        for (cell in hidden(puzzle, Random(seed xor SALT))) {
            puzzle[cell] = p.solution[cell]
            if (GridLogicSolver.binairoByLogic(p.size, puzzle)) break
        }
        return BinairoPuzzle(p.size, puzzle, p.solution)
    }

    /** Empty cells, in a seeded random order. */
    private fun hidden(cells: IntArray, rnd: Random): List<Int> = cells.indices.filter { cells[it] == 0 }.shuffled(rnd)

    private const val SALT = 0x5DEECE66DL
}
