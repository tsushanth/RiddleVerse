package com.kreativekoala.riddleverse

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * The worked example in the Crowns tutorial: a 4x4 board with exactly one solution under the game's own rules
 * ([CrownsState]): one crown per row, column and region, no two crowns touching (diagonals included).
 * Region 0 (orange) lies entirely in the top row, which is the first deduction the tutorial walks through.
 * CrownsTutorialTest checks the board is uniquely solvable and the touching example really conflicts.
 */
object CrownsTutorialExample {
    const val N = 4

    /** Row-major region ids: 0 orange, 1 sky blue, 2 green, 3 blue. */
    val regions = intArrayOf(
        0, 0, 1, 1,
        2, 2, 2, 1,
        3, 2, 2, 1,
        3, 3, 2, 2,
    )

    /** solution[row] = column of the crown in that row. */
    val solution = intArrayOf(1, 3, 0, 2)

    val puzzle = CrownsPuzzle(N, regions, solution, band = 1, trials = 0)

    /** Two diagonal neighbours, both crowns: a rule break the game outlines in red. */
    val touchingCells = intArrayOf(0 * N + 1, 1 * N + 2)

    fun stateWith(vararg crowns: Int): CrownsState = CrownsState(puzzle).also { s ->
        for (i in crowns) { s.tap(i); s.tap(i) } // two taps: X, then crown
    }

    fun solvedState(): CrownsState = stateWith(*IntArray(N) { r -> r * N + solution[r] })

    /** The board size players start on (CrownsEngine new-player boards) for the score example. */
    const val SCORE_EXAMPLE_N = 5
    val scoreExample get() = (SCORE_EXAMPLE_N * CrownsState.POINTS_PER_ROW).coerceAtLeast(10)
}

private val regionFill = listOf(Color(0xFFF2B05A), Color(0xFF8CCBEF), Color(0xFF6FCBA5), Color(0xFF6F9FDB))
private val crownsColors = listOf(Color(0xFF7F5AF0), Color(0xFFB07A00))

internal fun crownsTutorial(): StepTutorial {
    val ex = CrownsTutorialExample
    return StepTutorial(
        type = CrownsGame.TYPE,
        emoji = "👑",
        titleRes = R.string.cat_crowns_title,
        colors = crownsColors,
        steps = listOf(
            StepTutorialStep(R.string.tut_crowns_s1_title, R.string.tut_crowns_s1_body, listOf(ex.N)) {
                MiniBoard(CrownsState(ex.puzzle), 40.dp)
            },
            StepTutorialStep(R.string.tut_crowns_s2_title, R.string.tut_crowns_s2_body) {
                MiniBoard(ex.stateWith(*ex.touchingCells), 40.dp)
            },
            StepTutorialStep(R.string.tut_crowns_s3_title, R.string.tut_crowns_s3_body) {
                Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    TapExample(1, stringResource(R.string.tut_crowns_tap_1))
                    TapExample(2, stringResource(R.string.tut_crowns_tap_2))
                    TapExample(0, stringResource(R.string.tut_crowns_tap_3))
                }
            },
            StepTutorialStep(R.string.tut_crowns_s4_title, R.string.tut_crowns_s4_body) {
                MiniBoard(ex.solvedState(), 40.dp)
            },
            StepTutorialStep(
                R.string.tut_crowns_s5_title, R.string.tut_crowns_s5_body,
                listOf(CrownsState.POINTS_PER_ROW, CrownsState.HINT_COST, ex.SCORE_EXAMPLE_N, ex.scoreExample)
            ),
        )
    )
}

@Composable
private fun CellMark(value: Int, conflict: Boolean, size: Dp) {
    when (value) {
        1 -> Text("✕", fontSize = (size.value * 0.45f).sp, color = Color(0xFF3A3A3A))
        2 -> Canvas(Modifier.size(size)) { drawCrown(this.size.width, if (conflict) Color(0xFFC62828) else Color(0xFF231B4A)) }
    }
}

@Composable
private fun MiniBoard(state: CrownsState, cell: Dp) {
    val n = state.n
    val conflicts = state.conflicts()
    LeftToRightBoard {
        Column {
            for (r in 0 until n) Row {
                for (c in 0 until n) {
                    val i = r * n + c
                    val g = state.puzzle.regions
                    // Thick lines where the colour area changes, as on the game board.
                    val top = r == 0 || g[i - n] != g[i]
                    val bottom = r == n - 1 || g[i + n] != g[i]
                    val left = c == 0 || g[i - 1] != g[i]
                    val right = c == n - 1 || g[i + 1] != g[i]
                    Box(
                        Modifier.size(cell).background(regionFill[g[i] % regionFill.size])
                            .drawBehind {
                                val s = size.width
                                val ink = Color(0xFF231B4A); val faint = Color(0x44231B4A)
                                val thick = 3.dp.toPx(); val thin = 0.5.dp.toPx()
                                drawLine(if (top) ink else faint, Offset(0f, 0f), Offset(s, 0f), if (top) thick else thin)
                                drawLine(if (bottom) ink else faint, Offset(0f, s), Offset(s, s), if (bottom) thick else thin)
                                drawLine(if (left) ink else faint, Offset(0f, 0f), Offset(0f, s), if (left) thick else thin)
                                drawLine(if (right) ink else faint, Offset(s, 0f), Offset(s, s), if (right) thick else thin)
                            }
                            .then(if (conflicts[i]) Modifier.border(3.dp, Color(0xFFC62828)) else Modifier),
                        contentAlignment = Alignment.Center
                    ) { CellMark(state.cells[i], conflicts[i], cell) }
                }
            }
        }
    }
}

@Composable
private fun TapExample(value: Int, label: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            Modifier.size(44.dp).background(regionFill[2], RoundedCornerShape(6.dp)).border(1.dp, Color(0x55231B4A), RoundedCornerShape(6.dp)),
            contentAlignment = Alignment.Center
        ) { CellMark(value, false, 44.dp) }
        Spacer(Modifier.height(4.dp))
        Text(label, fontSize = 12.sp, color = Color(0xFF333333))
    }
}
