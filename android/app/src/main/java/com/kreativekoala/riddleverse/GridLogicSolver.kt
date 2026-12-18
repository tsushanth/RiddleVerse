package com.kreativekoala.riddleverse

/**
 * Deduction-only solvers for the four grid games. A puzzle is "solvable by logic" when a player can finish it
 * without ever guessing a digit: only the rules below are used, repeated until nothing changes.
 *
 *  - Latin games (Sudoku, Sign Grid, Cage Math): a cell with one candidate left is placed; a digit that fits one
 *    cell of a row, column (or Sudoku box) is placed; Sign Grid trims candidates across each sign; Cage Math trims
 *    candidates to the values that appear in some arrangement of the cage that hits its target.
 *  - Binary Grid: no three in a row, a full count of one symbol fills the rest of the line, and a line that is one
 *    cell short of two equal pairs follows from the same two rules (no look-ahead or guessing).
 *
 * Pure Kotlin, no Android, so it is covered by JVM unit tests. It is deliberately simple: it measures whether a
 * puzzle needs trial and error, it is not a rating of how hard the deduction is.
 */
object GridLogicSolver {

    // ---------------------------------------------------------------- shared candidate grid

    /** Candidate bitmasks per cell (bit d = digit d possible) plus placed values. */
    private class Cands(val n: Int, given: IntArray) {
        val mask = IntArray(n * n) { if (given[it] != 0) 1 shl given[it] else ((1 shl (n + 1)) - 2) }
        fun value(i: Int): Int = if (Integer.bitCount(mask[i]) == 1) Integer.numberOfTrailingZeros(mask[i]) else 0
        fun solved(): Boolean = mask.indices.all { Integer.bitCount(mask[it]) == 1 }
        fun values(): IntArray = IntArray(mask.size) { value(it) }
        fun broken(): Boolean = mask.any { it == 0 }
    }

    /** Units (rows, columns, optional boxes) as lists of cell indices. */
    private fun latinUnits(n: Int, boxRows: Int = 0, boxCols: Int = 0): List<IntArray> {
        val out = ArrayList<IntArray>()
        for (r in 0 until n) out.add(IntArray(n) { r * n + it })
        for (c in 0 until n) out.add(IntArray(n) { it * n + c })
        if (boxRows > 0) {
            for (br in 0 until n / boxRows) for (bc in 0 until n / boxCols) {
                out.add(IntArray(n) { (br * boxRows + it / boxCols) * n + bc * boxCols + it % boxCols })
            }
        }
        return out
    }

    /** One pass of naked and hidden singles over [units]. Returns true if anything changed. */
    private fun singles(c: Cands, units: List<IntArray>): Boolean {
        var changed = false
        for (u in units) {
            // naked single: a placed digit leaves every other cell of the unit
            for (i in u) {
                if (Integer.bitCount(c.mask[i]) != 1) continue
                val bit = c.mask[i]
                for (j in u) if (j != i && (c.mask[j] and bit) != 0) { c.mask[j] = c.mask[j] and bit.inv(); changed = true }
            }
            // hidden single: a digit that fits exactly one cell of the unit goes there
            for (d in 1..c.n) {
                val bit = 1 shl d
                var only = -1
                var count = 0
                for (i in u) if ((c.mask[i] and bit) != 0) { count++; only = i }
                if (count == 1 && c.mask[only] != bit) { c.mask[only] = bit; changed = true }
            }
        }
        return changed
    }

    // ---------------------------------------------------------------- Sudoku

    fun sudokuByLogic(p: SudokuPuzzle): Boolean = sudokuByLogic(p.size, p.boxRows, p.boxCols, p.puzzle)

    fun sudokuByLogic(n: Int, boxRows: Int, boxCols: Int, puzzle: IntArray): Boolean = sudokuSolve(n, boxRows, boxCols, puzzle) != null

    /** The grid reached by deduction alone, or null when the rules below get stuck (or the clues contradict). */
    fun sudokuSolve(n: Int, boxRows: Int, boxCols: Int, puzzle: IntArray): IntArray? {
        val c = Cands(n, puzzle)
        val units = latinUnits(n, boxRows, boxCols)
        while (singles(c, units)) { if (c.broken()) return null }
        return if (c.solved() && !c.broken()) c.values() else null
    }

    // ---------------------------------------------------------------- Sign Grid (Futoshiki)

    fun signGridByLogic(p: FutoshikiPuzzle): Boolean = signGridByLogic(p.size, p.givens, p.hRel, p.vRel)

    fun signGridByLogic(n: Int, givens: IntArray, hRel: IntArray, vRel: IntArray): Boolean = signGridSolve(n, givens, hRel, vRel) != null

    fun signGridSolve(n: Int, givens: IntArray, hRel: IntArray, vRel: IntArray): IntArray? {
        val c = Cands(n, givens)
        val units = latinUnits(n)
        var progress = true
        while (progress) {
            progress = singles(c, units)
            if (c.broken()) return null
            // a < b : drop from a every digit >= the largest candidate of b, and from b every digit <= the smallest of a
            fun lessThan(a: Int, b: Int): Boolean {
                var ch = false
                val maxB = 31 - Integer.numberOfLeadingZeros(c.mask[b])
                val minA = Integer.numberOfTrailingZeros(c.mask[a])
                val keepA = c.mask[a] and ((1 shl maxB) - 1)
                val keepB = c.mask[b] and (((1 shl (c.n + 1)) - 1) xor ((1 shl (minA + 1)) - 1))
                if (keepA != c.mask[a]) { c.mask[a] = keepA; ch = true }
                if (keepB != c.mask[b]) { c.mask[b] = keepB; ch = true }
                return ch
            }
            for (r in 0 until n) for (col in 0 until n - 1) {
                val rel = hRel[r * (n - 1) + col]
                if (rel == 0) continue
                val a = r * n + col
                val b = a + 1
                if (c.broken()) return null
                if (if (rel == 1) lessThan(a, b) else lessThan(b, a)) progress = true
            }
            for (r in 0 until n - 1) for (col in 0 until n) {
                val rel = vRel[r * n + col]
                if (rel == 0) continue
                val a = r * n + col
                val b = a + n
                if (c.broken()) return null
                if (if (rel == 1) lessThan(a, b) else lessThan(b, a)) progress = true
            }
        }
        return if (c.solved() && !c.broken()) c.values() else null
    }

    // ---------------------------------------------------------------- Cage Math (KenKen)

    fun cageMathByLogic(p: KenKenPuzzle): Boolean = cageMathByLogic(p.size, p.cages)

    fun cageMathByLogic(n: Int, cages: List<KenKenCage>): Boolean = cageMathSolve(n, cages) != null

    fun cageMathSolve(n: Int, cages: List<KenKenCage>): IntArray? {
        val c = Cands(n, IntArray(n * n))
        val units = latinUnits(n)
        var progress = true
        while (progress) {
            progress = singles(c, units)
            if (c.broken()) return null
            for (cage in cages) {
                if (trimCage(c, cage)) progress = true
                if (c.broken()) return null
            }
        }
        return if (c.solved() && !c.broken()) c.values() else null
    }

    /** Keeps, per cell of [cage], only digits that occur in some arrangement that hits the target and respects rows/columns. */
    private fun trimCage(c: Cands, cage: KenKenCage): Boolean {
        val cells = cage.cells
        val k = cells.size
        val support = IntArray(k)
        val pick = IntArray(k)
        fun rec(pos: Int) {
            if (pos == k) {
                if (KenKenGenerator.cageSatisfied(cage, pick.toList())) for (i in 0 until k) support[i] = support[i] or (1 shl pick[i])
                return
            }
            var m = c.mask[cells[pos]]
            while (m != 0) {
                val d = Integer.numberOfTrailingZeros(m)
                m = m and (m - 1)
                var clash = false
                for (q in 0 until pos) {
                    val sameRow = cells[q] / c.n == cells[pos] / c.n
                    val sameCol = cells[q] % c.n == cells[pos] % c.n
                    if ((sameRow || sameCol) && pick[q] == d) { clash = true; break }
                }
                if (clash) continue
                pick[pos] = d
                rec(pos + 1)
            }
        }
        rec(0)
        var changed = false
        for (i in 0 until k) {
            val keep = c.mask[cells[i]] and support[i]
            if (keep != c.mask[cells[i]]) { c.mask[cells[i]] = keep; changed = true }
        }
        return changed
    }

    // ---------------------------------------------------------------- Binary Grid (Binairo)

    /** Values: 0 empty, 1 = symbol "0", 2 = symbol "1" (as in [BinairoPuzzle]). */
    fun binairoByLogic(p: BinairoPuzzle): Boolean = binairoByLogic(p.size, p.puzzle)

    fun binairoByLogic(n: Int, puzzle: IntArray): Boolean = binairoSolve(n, puzzle) != null

    fun binairoSolve(n: Int, puzzle: IntArray): IntArray? {
        val g = puzzle.copyOf()
        fun line(isRow: Boolean, k: Int) = IntArray(n) { if (isRow) k * n + it else it * n + k }
        val lines = (0 until n).map { line(true, it) } + (0 until n).map { line(false, it) }
        var changed = true
        while (changed) {
            changed = false
            for (l in lines) {
                // no three in a row: a pair forces its neighbours, a gap between two equal cells forces the middle
                for (i in 0 until n - 1) {
                    val a = g[l[i]]
                    if (a != 0 && a == g[l[i + 1]]) {
                        val other = 3 - a
                        if (i > 0 && g[l[i - 1]] == 0) { g[l[i - 1]] = other; changed = true }
                        if (i + 2 < n && g[l[i + 2]] == 0) { g[l[i + 2]] = other; changed = true }
                    }
                }
                for (i in 0 until n - 2) {
                    val a = g[l[i]]
                    if (a != 0 && a == g[l[i + 2]] && g[l[i + 1]] == 0) { g[l[i + 1]] = 3 - a; changed = true }
                }
                // a symbol that already fills half the line: everything else is the other symbol
                for (sym in 1..2) {
                    if (l.count { g[it] == sym } == n / 2) {
                        for (i in l) if (g[i] == 0) { g[i] = 3 - sym; changed = true }
                    }
                }
            }
        }
        return if (g.all { it != 0 } && BinairoGenerator.isSolved(g, n)) g else null
    }
}
