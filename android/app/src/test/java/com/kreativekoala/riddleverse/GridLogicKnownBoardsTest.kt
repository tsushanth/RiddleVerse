package com.kreativekoala.riddleverse

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Fixed boards with a known result, so the deduction rules themselves are pinned. The generator tests cannot do this: the generator
 * adds clues until whatever solver it is given succeeds, so a weakened or wrong rule still passes them. Every board here was found
 * by comparing the solver with copies that had one rule removed or shifted by one; each needs the rule it is named for. A result of
 * null means the rules get stuck (or the clues contradict): the solver must say so rather than guess.
 */
class GridLogicKnownBoardsTest {

    @Test fun binary6X6PairsGapsAndCounts() {
        assertArrayEquals("binary 6x6: pairs, gaps and counts", intArrayOf(1,2,2,1,1,2,2,2,1,1,2,1,1,1,2,2,1,2,2,1,2,1,2,1,1,2,1,2,2,1,2,1,1,2,1,2), GridLogicSolver.binairoSolve(6, intArrayOf(0,2,2,0,1,0,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,1,1,0,0,0,2,0,0,0,0,0,0,0)))
    }

    @Test fun binary4X4AFullCountFillsTheLine() {
        assertArrayEquals("binary 4x4: a full count fills the line", intArrayOf(2,1,1,2,1,2,1,2,2,1,2,1,1,2,2,1), GridLogicSolver.binairoSolve(4, intArrayOf(2,0,0,2,0,0,0,2,0,1,0,0,0,0,0,0)))
    }

    @Test fun signGrid4X4ADigitThatFitsOneCell() {
        assertArrayEquals("sign grid 4x4 (a digit that fits one cell)", intArrayOf(3,2,4,1,2,3,1,4,1,4,3,2,4,1,2,3), GridLogicSolver.signGridSolve(4, intArrayOf(0,0,0,0,0,0,1,0,0,4,0,0,0,0,0,0), intArrayOf(0,0,0,0,0,0,0,0,0,0,0,1), intArrayOf(-1,0,0,0,0,0,0,0,0,0,0,0)))
    }

    @Test fun signGrid4X4NakedSingles() {
        assertArrayEquals("sign grid 4x4 (naked singles)", intArrayOf(2,4,1,3,1,3,2,4,3,2,4,1,4,1,3,2), GridLogicSolver.signGridSolve(4, intArrayOf(0,0,0,0,0,0,2,4,0,0,0,0,0,1,0,0), intArrayOf(0,0,0,0,0,0,0,0,0,0,0,0), intArrayOf(0,0,0,0,0,0,0,0,0,0,-1,0)))
    }

    @Test fun signGrid4X4LowerBoundOfASign() {
        assertArrayEquals("sign grid 4x4 (lower bound of a sign)", intArrayOf(1,3,2,4,3,4,1,2,4,2,3,1,2,1,4,3), GridLogicSolver.signGridSolve(4, intArrayOf(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3), intArrayOf(0,-1,1,0,0,0,0,0,0,0,0,0), intArrayOf(0,0,-1,0,0,0,0,0,0,0,0,0)))
    }

    @Test fun signGrid5X5UpperBoundOfASign() {
        assertArrayEquals("sign grid 5x5 (upper bound of a sign)", intArrayOf(1,3,4,5,2,3,5,2,4,1,4,2,3,1,5,5,4,1,2,3,2,1,5,3,4), GridLogicSolver.signGridSolve(5, intArrayOf(1,0,0,0,0,0,0,0,0,0,0,0,0,0,5,0,0,0,0,0,0,0,0,0,4), intArrayOf(0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,0), intArrayOf(0,0,0,0,0,0,0,0,0,0,0,0,-1,0,0,0,0,0,1,0)))
    }

    @Test fun signGrid5X5SignsNeverCutARealCandidate() {
        assertArrayEquals("sign grid 5x5 (signs never cut a real candidate)", intArrayOf(2,3,5,1,4,1,4,2,3,5,4,2,3,5,1,3,5,1,4,2,5,1,4,2,3), GridLogicSolver.signGridSolve(5, intArrayOf(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,2,0,0,0,0,0), intArrayOf(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0), intArrayOf(0,0,0,0,0,0,0,1,0,0,-1,0,0,-1,0,1,0,0,0,0)))
    }

    @Test fun sudoku6X6HiddenSingle() {
        assertArrayEquals("sudoku 6x6 (hidden single)", intArrayOf(5,4,6,3,2,1,2,3,1,6,5,4,4,5,2,1,6,3,1,6,3,5,4,2,6,1,4,2,3,5,3,2,5,4,1,6), GridLogicSolver.sudokuSolve(6, 2, 3, intArrayOf(5,0,0,0,0,1,2,0,0,0,0,0,0,0,2,0,6,0,0,0,3,5,0,0,0,1,0,0,3,0,0,0,0,4,0,0)))
    }

    @Test fun sudoku4X4NakedSingleBoxes() {
        assertArrayEquals("sudoku 4x4 (naked single, boxes)", intArrayOf(3,4,2,1,1,2,3,4,4,3,1,2,2,1,4,3), GridLogicSolver.sudokuSolve(4, 2, 2, intArrayOf(0,0,0,1,0,2,0,0,0,3,0,0,0,0,0,3)))
    }

    @Test fun sudoku6X6NakedSingleBoxes() {
        assertArrayEquals("sudoku 6x6 (naked single, boxes)", intArrayOf(2,4,5,3,1,6,1,6,3,2,4,5,3,2,1,5,6,4,4,5,6,1,3,2,6,3,2,4,5,1,5,1,4,6,2,3), GridLogicSolver.sudokuSolve(6, 2, 3, intArrayOf(0,0,0,3,0,0,0,6,0,0,0,0,3,2,0,0,0,0,0,0,0,1,0,0,6,0,0,0,5,0,0,1,4,0,2,0)))
    }

    @Test fun aBoardTheRulesCannotFinishIsRefusedNotHalfFilled() {
        assertNull("stuck sudoku", GridLogicSolver.sudokuSolve(6, 2, 3, intArrayOf(3,0,0,0,0,4,0,0,0,0,0,2,5,0,0,0,6,0,0,0,6,0,0,0,0,5,0,0,0,0,0,6,3,0,1,0)))
    }

    @Test fun cageMath4X4CagesAndSingles() {
        val cages = listOf(KenKenCage(intArrayOf(0,4,5), '*', 4), KenKenCage(intArrayOf(1,2,3), '+', 8), KenKenCage(intArrayOf(6,7), '-', 1), KenKenCage(intArrayOf(8,9,12), '+', 8), KenKenCage(intArrayOf(10,13,14), '+', 6), KenKenCage(intArrayOf(11,15), '+', 6))
        assertArrayEquals("cage math 4x4 (cages and singles)", intArrayOf(2,4,3,1,1,2,4,3,3,1,2,4,4,3,1,2), GridLogicSolver.cageMathSolve(4, cages))
    }

    @Test fun cageMath4X4CageArrangements() {
        val cages = listOf(KenKenCage(intArrayOf(0,1,5), '*', 48), KenKenCage(intArrayOf(2,3,7,11), '*', 16), KenKenCage(intArrayOf(4,8,12), '+', 6), KenKenCage(intArrayOf(6,9,10), '+', 5), KenKenCage(intArrayOf(13,14,15), '+', 9))
        assertArrayEquals("cage math 4x4 (cage arrangements)", intArrayOf(4,3,2,1,3,4,1,2,2,1,3,4,1,2,4,3), GridLogicSolver.cageMathSolve(4, cages))
    }

    @Test fun cageMath5X5CellsOfACageShareRowsAndColumns() {
        val cages = listOf(KenKenCage(intArrayOf(0,1), '/', 3), KenKenCage(intArrayOf(2,3,4), '+', 11), KenKenCage(intArrayOf(5,10,11), '+', 10), KenKenCage(intArrayOf(6,7,12), '+', 7), KenKenCage(intArrayOf(8,13,18), '*', 12), KenKenCage(intArrayOf(9), '=', 5), KenKenCage(intArrayOf(14,19), '/', 2), KenKenCage(intArrayOf(15,16,20), '*', 30), KenKenCage(intArrayOf(17,21,22), '+', 9), KenKenCage(intArrayOf(23,24), '-', 2))
        assertArrayEquals("cage math 5x5 (cells of a cage share rows and columns)", intArrayOf(3,1,5,2,4,1,2,3,4,5,4,5,2,3,1,5,3,4,1,2,2,4,1,5,3), GridLogicSolver.cageMathSolve(5, cages))
    }

    @Test fun cageMath5X5CageArrangements() {
        val cages = listOf(KenKenCage(intArrayOf(0,1,5), '*', 6), KenKenCage(intArrayOf(2,6,7,12), '*', 200), KenKenCage(intArrayOf(3,4,8,13), '+', 11), KenKenCage(intArrayOf(9,14), '+', 7), KenKenCage(intArrayOf(10,11,16), '*', 8), KenKenCage(intArrayOf(15,20), '+', 8), KenKenCage(intArrayOf(17,18,23), '+', 12), KenKenCage(intArrayOf(19,24), '*', 2), KenKenCage(intArrayOf(21,22), '+', 5))
        assertArrayEquals("cage math 5x5 (cage arrangements)", intArrayOf(2,3,4,1,5,1,5,2,3,4,4,1,5,2,3,5,2,3,4,1,3,4,1,5,2), GridLogicSolver.cageMathSolve(5, cages))
    }

    @Test fun aFullGridThatBreaksTheBinaryRulesIsRefused() {
        // all sixteen cells filled, no three in a row, equal counts, but rows 1 and 3 are the same and so are rows 2 and 4
        val g = intArrayOf(1, 1, 2, 2, 2, 2, 1, 1, 1, 1, 2, 2, 2, 2, 1, 1)
        assertNull(GridLogicSolver.binairoSolve(4, g))
    }

    @Test fun aFullGridThatBreaksTheSudokuRulesIsRefused() {
        assertNull(GridLogicSolver.sudokuSolve(4, 2, 2, IntArray(16) { 1 }))
    }

    @Test fun binary6x6LastPairOfALine() {
        assertArrayEquals("binary6x6LastPairOfALine", intArrayOf(2,1,1,2,2,1,1,1,2,2,1,2,1,2,1,1,2,2,2,2,1,2,1,1,2,1,2,1,2,1,1,2,2,1,1,2), GridLogicSolver.binairoSolve(6, intArrayOf(0,0,0,0,0,0,0,0,0,0,0,0,1,0,1,1,0,0,0,0,0,0,1,1,0,0,2,0,0,1,0,2,2,0,0,0)))
    }

    @Test fun binary6x6PairAtTheStartOfALine() {
        assertArrayEquals("binary6x6PairAtTheStartOfALine", intArrayOf(2,1,1,2,1,2,2,2,1,2,1,1,1,2,2,1,2,1,1,1,2,2,1,2,2,2,1,1,2,1,1,1,2,1,2,2), GridLogicSolver.binairoSolve(6, intArrayOf(0,0,1,0,0,0,0,2,0,2,0,0,1,0,0,0,2,1,0,0,0,2,0,0,2,2,0,0,0,0,0,0,0,0,0,0)))
    }
}
