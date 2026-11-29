package com.kreativekoala.riddleverse

/**
 * One-time how-to-play help for the first Trail board (flag trail_first_run_hint, off by default). New installs leave Trail in
 * seconds; the board gives no sign that the line is drawn by dragging. The help shows a ghost finger drawing the first leg of
 * the real solution, from dot 1 to dot 2, and a one-line instruction. It ends at the first move the player draws.
 * Pure logic, so it is unit tested.
 */
object TrailFirstRun {
    const val INSTRUCTION = "Drag your finger from dot 1 along the glow"
    /** The ghost finger shows at most this many cells: enough to show the gesture, not the answer. */
    const val GHOST_CELLS = 6
    const val TAP_HELP = "Drag from dot 1, do not tap: slide along the squares to draw the line"

    /** Cells of the solution from dot 1 to dot 2, both included. */
    fun firstLeg(p: TrailPuzzle): IntArray {
        val end = p.solution.indexOf(p.waypoints[1])
        return p.solution.copyOfRange(0, end + 1)
    }

    /** What the ghost finger walks: the start of [firstLeg], at most [GHOST_CELLS] cells. */
    fun ghostPath(p: TrailPuzzle): IntArray = firstLeg(p).let { it.copyOfRange(0, minOf(it.size, GHOST_CELLS)) }

    /** Point at fraction [t] (0..1) of the walk along [cells], in cell units (the centre of cell 0 is 0.5, 0.5). */
    fun pointAt(cells: IntArray, n: Int, t: Float): Pair<Float, Float> {
        fun centre(c: Int) = (c % n + 0.5f) to (c / n + 0.5f)
        if (cells.size == 1) return centre(cells[0])
        val x = t.coerceIn(0f, 1f) * (cells.size - 1)
        val i = x.toInt().coerceAtMost(cells.size - 2)
        val f = x - i
        val a = centre(cells[i]); val b = centre(cells[i + 1])
        return (a.first + (b.first - a.first) * f) to (a.second + (b.second - a.second) * f)
    }

    fun shouldShow(flagOn: Boolean, alreadyDone: Boolean): Boolean = flagOn && !alreadyDone

    /** The player has drawn a move. */
    fun isDone(lineLength: Int): Boolean = lineLength >= 2

    /** Shown after a tap that did not move the line, while the help is on. */
    fun tapHelp(hintOn: Boolean, moved: Boolean): String = if (hintOn && !moved) TAP_HELP else ""
}
