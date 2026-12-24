package com.kreativekoala.riddleverse

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Step tutorials, batch 5: the next six games by Android starts (puzzle_events) that still had a one-card tutorial:
 * Symbol Swipe, Crate Shift, Binary Grid, Safe Sweep, Memory Match (memoryprevioussingle), Piece Pack.
 *
 * Every number comes from the game's own code; Batch5TutorialTest checks them.
 */
object Batch5Tutorials {
    const val SYMBOL_SWIPE = "symbolswipe"
    const val MEMORY_MATCH = "memoryprevioussingle"

    /** Symbol Swipe: the levels chosen on the start screen (Easy, Medium, Hard) and the first right swipe. */
    object Swipe {
        private val dm get() = DifficultyManager()
        fun level(name: String) = dm.selectStartLevel("symbolSwipe", name)
        val levels get() = listOf("Easy", "Medium", "Hard").map { level(it) }
        val streaks = listOf(3, 5, 10, 15)
        /** The screen's own score for a right swipe: complexity symbols/10, the swipe's time = time per symbol. */
        fun rightSwipe(levelName: String, streak: Int, answered: Int): Int {
            val lv = level(levelName)
            val cfg = generateAdaptiveSymbolSwipeConfig(lv)
            return calculateUnifiedAdaptiveScore(true, (cfg.timePerSymbol * 1000).toLong(), lv, cfg.symbolCount / 10, streak,
                answered, lv.timeLimit, "symbolSwipe") * symbolSwipeMultiplier(streak)
        }
        val firstEasy get() = rightSwipe("Easy", 1, 1)
    }

    /** Crate Shift: one crate, one ring, four moves (push right, step down, step right, push up); the walls leave no other way. */
    object Crates {
        const val W = 6
        const val H = 5
        val WALLS = BooleanArray(W * H) { val r = it / W; val c = it % W; r == 0 || c == 0 || r == H - 1 || c == W - 1 }
            .also { it[1 * W + 1] = true; it[1 * W + 2] = true; it[3 * W + 1] = true } // only one way to the ring
        val GOALS = BooleanArray(W * H).also { it[1 * W + 3] = true }
        val BOXES = BooleanArray(W * H).also { it[2 * W + 2] = true }
        const val PLAYER = 2 * W + 1
        /** Directions 0 up, 1 right, 2 down, 3 left (CrateShiftEngine.DR/DC). */
        val MOVES = intArrayOf(1, 2, 1, 0)
        val par get() = CrateShiftEngine.solveFrom(W, H, WALLS, GOALS, BOXES, PLAYER)!!.size
        val level get() = CrateLevel(W, H, WALLS, GOALS, BOXES, PLAYER, par, 2)
        fun after(n: Int): CrateShiftState = CrateShiftState(level).also { s -> MOVES.take(n).forEach { s.move(it) } }
        fun scoreAfter(moves: Int): Int = CrateShiftState(level).also { it.restore("${1 * W + 2};$moves;2;${1 * W + 3}") }.score()
        fun starsAfter(moves: Int): Int = CrateShiftState(level).also { it.restore("${1 * W + 2};$moves;2;${1 * W + 3}") }.stars()
        /** Crates in an Easy level (CrateShiftEngine's config); the test checks generated levels. Medium and Hard are not
         *  quoted: their generator mostly falls back to a one-crate board today. */
        const val EASY_CRATES = 2
        const val PER_STAR = 20
        const val BASE = 40
    }

    /** Binary Grid: a 6x6 Easy grid with 20 clues and one solution; row 2 holds a pair of 1s. Values: 1 = "0", 2 = "1". */
    object Binary {
        const val N = 6
        val SOLUTION = intArrayOf(2, 1, 2, 2, 1, 1, 1, 2, 2, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 2, 1, 2, 1, 2, 1, 1, 2, 1, 1, 2, 2)
        val PUZZLE = intArrayOf(2, 1, 2, 0, 1, 0, 0, 2, 2, 0, 2, 1, 0, 0, 1, 2, 1, 2, 0, 2, 0, 0, 1, 2, 2, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0)
        const val PAIR_ROW = 1
        /** The squares either side of the pair of 1s in row 2 (columns 1 and 4 counted from 1). */
        val SURE = listOf(PAIR_ROW * N + 0, PAIR_ROW * N + 3)
        fun spec(difficulty: String) = GridSpec(GridGame.BINAIRO, N, difficulty, PUZZLE, SOLUTION)
        fun score(difficulty: String = "easy", seconds: Int = 1, mistakes: Int = 0, hints: Int = 0): Int =
            GridPlayState(spec(difficulty)).also { it.elapsedSeconds = seconds; it.mistakes = mistakes; it.hintsUsed = hints }.score()
        private const val SLOW = 100_000
        val sizes get() = listOf("easy", "medium", "hard").map { BinairoGenerator.configFor(it)[0] }
        val bases get() = listOf("easy", "medium", "hard").map { score(it, seconds = SLOW) }
        const val PAR_EASY = 90
        val parBonus get() = score(seconds = PAR_EASY) - score(seconds = SLOW)
        val doubleParBonus get() = score(seconds = PAR_EASY * 2) - score(seconds = SLOW)
        val mistakeCost get() = score() - score(mistakes = 1)
        val hintCost get() = score() - score(hints = 1)
        const val SOLVED_IN = 150
        val example get() = score(seconds = SOLVED_IN, hints = 1)
    }

    /** Safe Sweep: a 3x4 board with two mines in the right column; the first tap is bottom left. */
    object Sweep {
        const val ROWS = 3
        const val COLS = 4
        val MINES = setOf(3, 7)
        const val FIRST_TAP = 8
        /** The 2 whose two hidden neighbours are both mines, and the 1 that then opens the last square. */
        const val TWO = 2
        const val ONE = 10
        const val LAST_SAFE = 11
        fun opened() = SafeSweepGame.withMines(ROWS, COLS, MINES).tap(FIRST_TAP)
        fun flagged() = MINES.fold(opened()) { g, m -> g.toggleFlag(m) }
        val tiers = listOf(1, 2, 3) // ClassicPuzzles.tierOf("easy" / "medium" / "hard")
        val configs get() = tiers.map { SafeSweepRules.configFor(it) }
        val base get() = SafeSweepRules.winScore(SafeSweepConfig(1, 1, 0, ""))
        val perMine get() = SafeSweepRules.winScore(SafeSweepConfig(1, 1, 1, "")) - base
    }

    /** Memory Match: the game's first level (memorySingle falls back to the shared Easy level) with 3 hearts. */
    object Memory {
        const val HEARTS = 3 // MemoryPreviousSingleScreenWrapper passes hearts = 3
        val level get() = DifficultyManager().getCurrentDifficulty("memorySingle")
        val config get() = SimplifiedAdaptiveMemoryGenerator.levelConfig(level.index)!!
        val symbols get() = config.sequenceLength
        val answers get() = symbols - 1
        val seconds get() = SimplifiedAdaptiveMemoryGenerator.timeBudgetSeconds(symbols, config.simpleConfig.delayMs)
        val points get() = calculateSimpleScore(config.simpleConfig)
        val toPass get() = (0..answers).first { it * points >= memorySinglePassScore(answers, config.simpleConfig) }
        /** ★ = value 0, ☆ = value 1 on the game's card. */
        val EXAMPLE = listOf(0, 0, 1)
    }

    /** Piece Pack: the bottom row is full but for a two-square gap; the pair clears it. */
    object Pieces {
        const val PAIR = 1 // PiecePackEngine.SHAPES[1] = "pair-h"
        const val ROW = 7
        const val COL = 6
        fun board() = IntArray(PiecePackEngine.N * PiecePackEngine.N).also { b -> for (c in 0 until COL) b[ROW * PiecePackEngine.N + c] = 1 }
        private fun encode(placed: Int, lines: Int, score: Int, hand: String, board: IntArray) =
            "0;$placed;$lines;$score;$hand;" + board.joinToString("") { ('a' + it).toString() }
        fun beforeClear() = PiecePackState(1L, "easy").also { it.restore(encode(0, 0, 0, "$PAIR,-1,-1", board())) }
        val clearScore get() = beforeClear().also { it.tryPlace(0, ROW, COL) }.score
        val configs get() = listOf("easy", "medium", "hard").map { PiecePackEngine.configFor(it) }
        val lineBonus get() = (1..3).map { it * it * 10 }
        const val BASE = 50
        const val PER_LEFT = 3
        const val EXAMPLE_POINTS = 120
        const val EXAMPLE_LEFT = 12
        fun finalScore(points: Int, left: Int): Int {
            val budget = PiecePackEngine.configFor("easy").pieceBudget
            val target = PiecePackEngine.configFor("easy").targetLines
            return PiecePackState(1L, "easy").also {
                it.restore(encode(budget - left, target, points, "-1,-1,-1", IntArray(PiecePackEngine.N * PiecePackEngine.N)))
            }.finalScore()
        }
        val example get() = finalScore(EXAMPLE_POINTS, EXAMPLE_LEFT)
    }
}

private val b5Ink = Color(0xFF231B4A)

// ---------------------------------------------------------------------------------------------- Symbol Swipe

internal fun symbolSwipeTutorial(): StepTutorial {
    val s = Batch5Tutorials.Swipe
    val lv = s.levels
    val cfg = lv.map { generateAdaptiveSymbolSwipeConfig(it) }
    return StepTutorial(
        type = Batch5Tutorials.SYMBOL_SWIPE, emoji = "👆", titleRes = R.string.cat_symbolswipe_title,
        colors = listOf(Color(0xFFFF512F), Color(0xFFC2185B)),
        steps = listOf(
            StepTutorialStep(R.string.tut_ss_s1_title, R.string.tut_ss_s1_body) { SwipeField(current = "★", toLeft = true) },
            StepTutorialStep(
                R.string.tut_ss_s2_title, R.string.tut_ss_s2_body,
                (0..2).flatMap { listOf(cfg[it].symbolCount, cfg[it].totalTime, lv[it].livesAllowed) }
            ) { SwipeField(current = "●", toLeft = false) },
            StepTutorialStep(R.string.tut_ss_s3_title, R.string.tut_ss_s3_body) { Text("❤️".repeat(lv[0].livesAllowed), fontSize = 24.sp) },
            StepTutorialStep(R.string.tut_ss_s4_title, R.string.tut_ss_s4_body, s.streaks + listOf(s.firstEasy)),
        )
    )
}

@Composable
private fun SwipeField(current: String, toLeft: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Text("★", fontSize = 30.sp, color = Color(0xFF66BB6A)) // i18n-ok
        Text(if (toLeft) "⬅" else " ", fontSize = 24.sp, color = Color.White) // i18n-ok
        Box(Modifier.size(64.dp).background(Color.White, CircleShape), contentAlignment = Alignment.Center) {
            Text(current, fontSize = 34.sp, color = if (current == "★") Color(0xFF66BB6A) else Color(0xFF42A5F5)) // i18n-ok
        }
        Text(if (toLeft) " " else "➡", fontSize = 24.sp, color = Color.White) // i18n-ok
        Text("●", fontSize = 30.sp, color = Color(0xFF42A5F5)) // i18n-ok
    }
}

// ---------------------------------------------------------------------------------------------- Crate Shift

internal fun crateShiftTutorial(): StepTutorial {
    val c = Batch5Tutorials.Crates
    val par = c.par
    return StepTutorial(
        type = SpatialPuzzles.CRATE_SHIFT, emoji = "📦", titleRes = R.string.cat_crateshift_title,
        colors = listOf(Color(0xFF8E2DE2), Color(0xFF4A00E0)),
        steps = listOf(
            StepTutorialStep(R.string.tut_cs_s1_title, R.string.tut_cs_s1_body, listOf(c.EASY_CRATES)) { CrateBoard(c.after(0)) },
            StepTutorialStep(R.string.tut_cs_s2_title, R.string.tut_cs_s2_body, listOf(par)) { CrateBoard(c.after(2)) },
            StepTutorialStep(R.string.tut_cs_s3_title, R.string.tut_cs_s3_body) { CrateBoard(c.after(4)) },
            StepTutorialStep(
                R.string.tut_cs_s4_title, R.string.tut_cs_s4_body,
                listOf(c.starsAfter(par), c.starsAfter(par + par * 3 / 4), c.starsAfter(par * 2), c.PER_STAR, c.BASE, par, c.scoreAfter(par))
            ),
        )
    )
}

@Composable
private fun CrateBoard(s: CrateShiftState) {
    val c = Batch5Tutorials.Crates
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        for (r in 0 until c.H) Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            for (col in 0 until c.W) {
                val i = r * c.W + col
                val bg = if (c.WALLS[i]) Color(0xFF3E2A6E) else Color.White.copy(alpha = 0.9f)
                Box(Modifier.size(30.dp).background(bg, RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                    when {
                        s.boxes[i] -> Text("📦", fontSize = 18.sp) // i18n-ok
                        s.player == i -> Text("🙂", fontSize = 18.sp) // i18n-ok
                        c.GOALS[i] -> Box(Modifier.size(16.dp).border(3.dp, Color(0xFF4CAF50), CircleShape))
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Binary Grid

internal fun binaryGridTutorial(): StepTutorial {
    val b = Batch5Tutorials.Binary
    return StepTutorial(
        type = GridGame.BINAIRO.key, emoji = GridGame.BINAIRO.emoji, titleRes = R.string.cat_binarygrid_title,
        colors = listOf(Color(0xFF232526), Color(0xFF536976)),
        steps = listOf(
            StepTutorialStep(R.string.tut_bg_s1_title, R.string.tut_bg_s1_body, b.sizes) { BinaryBoard(b.PUZZLE, emptyList()) },
            StepTutorialStep(R.string.tut_bg_s2_title, R.string.tut_bg_s2_body) {
                BinaryBoard(b.PUZZLE.copyOf().also { g -> b.SURE.forEach { g[it] = b.SOLUTION[it] } }, b.SURE)
            },
            StepTutorialStep(R.string.tut_bg_s3_title, R.string.tut_bg_s3_body, listOf(GridPlayState.MAX_LIVES, GridPlayState.MAX_HINTS)) {
                BinaryBoard(b.SOLUTION, emptyList())
            },
            StepTutorialStep(
                R.string.tut_bg_s4_title, R.string.tut_bg_s4_body,
                b.bases + listOf(b.PAR_EASY, b.parBonus, b.doubleParBonus, b.mistakeCost, b.hintCost, b.SOLVED_IN, b.example)
            ),
        )
    )
}

@Composable
private fun BinaryBoard(values: IntArray, highlight: List<Int>) {
    val b = Batch5Tutorials.Binary
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        for (r in 0 until b.N) Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            for (c in 0 until b.N) {
                val i = r * b.N + c
                val bg = if (i in highlight) Color(0xFFFFD54F) else Color.White
                Box(Modifier.size(30.dp).background(bg, RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                    if (values[i] != 0) Text("${values[i] - 1}", fontSize = 16.sp, color = b5Ink,
                        fontWeight = if (b.PUZZLE[i] != 0) FontWeight.Bold else FontWeight.Normal)
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Safe Sweep

internal fun safeSweepTutorial(): StepTutorial {
    val w = Batch5Tutorials.Sweep
    val cfg = w.configs
    return StepTutorial(
        type = ClassicPuzzles.SAFE_SWEEP, emoji = "💣", titleRes = R.string.cat_safesweep_title,
        colors = listOf(Color(0xFF16222A), Color(0xFF3A6073)),
        steps = listOf(
            StepTutorialStep(R.string.tut_sw_s1_title, R.string.tut_sw_s1_body, cfg.flatMap { listOf(it.rows, it.cols, it.mines) }) {
                SweepBoard(w.opened(), mark = -1)
            },
            StepTutorialStep(R.string.tut_sw_s2_title, R.string.tut_sw_s2_body) { SweepBoard(w.flagged(), mark = w.TWO) },
            StepTutorialStep(R.string.tut_sw_s3_title, R.string.tut_sw_s3_body) { SweepBoard(w.flagged().tap(w.ONE), mark = w.ONE) },
            StepTutorialStep(R.string.tut_sw_s4_title, R.string.tut_sw_s4_body,
                listOf(w.base, w.perMine) + cfg.map { SafeSweepRules.winScore(it) }),
        )
    )
}

@Composable
private fun SweepBoard(g: SafeSweepGame, mark: Int) {
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        for (r in 0 until g.rows) Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            for (c in 0 until g.cols) {
                val i = r * g.cols + c
                val bg = when {
                    i == mark -> Color(0xFFFFD54F)
                    g.isRevealed(i) -> Color.White
                    else -> Color(0xFF90A4AE)
                }
                Box(Modifier.size(36.dp).background(bg, RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                    when {
                        g.isFlagged(i) -> Text("🚩", fontSize = 18.sp) // i18n-ok
                        g.isRevealed(i) && g.adjacentMines(i) > 0 -> Text("${g.adjacentMines(i)}", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = b5Ink)
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Memory Match

internal fun memoryMatchTutorial(): StepTutorial {
    val m = Batch5Tutorials.Memory
    return StepTutorial(
        type = Batch5Tutorials.MEMORY_MATCH, emoji = "🧠", titleRes = R.string.cat_memoryprevioussingle_title,
        colors = listOf(Color(0xFF231B4A), Color(0xFF3730A3)),
        steps = listOf(
            StepTutorialStep(R.string.tut_mm_s1_title, R.string.tut_mm_s1_body) { StarRow(m.EXAMPLE.take(1)) },
            StepTutorialStep(R.string.tut_mm_s2_title, R.string.tut_mm_s2_body) { StarRow(m.EXAMPLE) },
            StepTutorialStep(R.string.tut_mm_s3_title, R.string.tut_mm_s3_body, listOf(m.symbols, m.answers, m.seconds, m.HEARTS)) {
                Text("❤️".repeat(m.HEARTS), fontSize = 24.sp)
            },
            StepTutorialStep(R.string.tut_mm_s4_title, R.string.tut_mm_s4_body, listOf(m.points, m.toPass, m.answers)),
        )
    )
}

@Composable
private fun StarRow(values: List<Int>) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        values.forEach { v ->
            Box(Modifier.size(64.dp).background(Color.White, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                Text(if (v == 0) "★" else "☆", fontSize = 40.sp, color = b5Ink) // i18n-ok
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Piece Pack

internal fun piecePackTutorial(): StepTutorial {
    val p = Batch5Tutorials.Pieces
    val cfg = p.configs
    return StepTutorial(
        type = SpatialPuzzles.PIECE_PACK, emoji = "🧱", titleRes = R.string.cat_piecepack_title,
        colors = listOf(Color(0xFFFF8008), Color(0xFFC77700)),
        steps = listOf(
            StepTutorialStep(R.string.tut_pp_s1_title, R.string.tut_pp_s1_body,
                listOf(PiecePackEngine.N) + cfg.flatMap { listOf(it.targetLines, it.pieceBudget) }) { PieceBoard(p.board(), pair = false) },
            StepTutorialStep(R.string.tut_pp_s2_title, R.string.tut_pp_s2_body) { PieceBoard(p.board(), pair = true) },
            StepTutorialStep(R.string.tut_pp_s3_title, R.string.tut_pp_s3_body, listOf(p.beforeClear().hand.size)) {
                PieceBoard(IntArray(PiecePackEngine.N * PiecePackEngine.N), pair = false)
            },
            StepTutorialStep(
                R.string.tut_pp_s4_title, R.string.tut_pp_s4_body,
                p.lineBonus + listOf(p.BASE, p.PER_LEFT, p.EXAMPLE_POINTS, p.EXAMPLE_LEFT, p.example)
            ),
        )
    )
}

@Composable
private fun PieceBoard(board: IntArray, pair: Boolean) {
    val p = Batch5Tutorials.Pieces
    val n = PiecePackEngine.N
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        for (r in 0 until n) Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            for (c in 0 until n) {
                val i = r * n + c
                val bg = when {
                    board[i] != 0 -> Color(0xFF5C6BC0)
                    pair && r == p.ROW && c >= p.COL -> Color(0xFFFFD54F)
                    else -> Color.White.copy(alpha = 0.85f)
                }
                Box(Modifier.size(20.dp).background(bg, RoundedCornerShape(3.dp)))
            }
        }
    }
}
