package com.kreativekoala.riddleverse

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Step tutorials, batch 4: the next six games by Android starts (puzzle_events) that still had a one-card tutorial:
 * Tube Tint, Number Sequence, Sign Grid, Conduit, Dual Card, Real or AI.
 *
 * Every number comes from the game's own code (TubeTintEngine/State, DifficultyManager, the adaptive configs and
 * calculateUnifiedAdaptiveScore, GridPlayState, ConduitEngine/State, RealOrAiScoring); Batch4TutorialTest checks them.
 */
object Batch4Tutorials {
    const val NUMBER_SEQUENCE = "numbersequence"
    const val DUAL_CARD = "dualcard"
    const val REAL_OR_AI = "realorai"

    /** Tube Tint: three tubes and an empty one (bottom to top); solved in three pours. */
    object Tube {
        const val RED = 0
        const val BLUE = 1
        val START: List<IntArray> = listOf(intArrayOf(RED, BLUE, BLUE), intArrayOf(BLUE, BLUE, RED), intArrayOf(RED, RED), intArrayOf())
        /** (from, to): red onto red, then the two blues onto blue in one pour, then the last red. */
        val POURS = listOf(1 to 2, 0 to 1, 0 to 2)
        fun state(): TubeTintState = TubeTintState(TubeTintPuzzle(2, START, TubeTintEngine.CAPACITY))
        fun after(n: Int): List<List<Int>> = state().also { s -> POURS.take(n).forEach { (a, b) -> s.pour(a, b) } }.tubes
        val easyColors get() = TubeTintEngine.configFor("easy").first
        val colors get() = listOf("easy", "medium", "hard").map { TubeTintEngine.configFor(it).first }
        val empties get() = TubeTintEngine.configFor("easy").second
        /** TubeTintState.score for an Easy board (5 colours) after [moves] moves. */
        fun easyScore(moves: Int, hints: Int = 0, extraTube: Boolean = false): Int {
            val tubes = List(easyColors) { c -> IntArray(TubeTintEngine.CAPACITY) { c } } + listOf(intArrayOf(), intArrayOf())
            val s = TubeTintState(TubeTintPuzzle(easyColors, tubes, TubeTintEngine.CAPACITY))
            // restore() sets the move count exactly as a saved game would.
            s.restore("$moves;${if (extraTube) 1 else 0};$hints;" + tubes.joinToString("/") { it.joinToString(",") })
            return s.score()
        }
        const val PER_COLOR = 8
        const val BASE = 40
        const val MOVES_PER_COLOR = 3
        const val EXAMPLE_MOVES = 21
        val helpCost get() = easyScore(0) - easyScore(0, hints = 1)
    }

    /** Number Sequence: one round of the game's first level. */
    object Numbers {
        val SHOWN = listOf(12, 3, 19, 8, 15)
        val level get() = DifficultyManager().selectStartLevel("numberSequence", "Easy")
        val config get() = generateAdaptiveNumberSequenceConfig(level)
        const val TAP_SECONDS = 1
        val firstTap get() = level.let {
            calculateUnifiedAdaptiveScore(true, TAP_SECONDS * 1000L, it, config.numberCount, 0, 1, it.timeLimit, "numberSequence")
        }
    }

    /** Sign Grid: a 4x4 grid with three signs and two digits, and one solution. */
    object Sign {
        const val N = 4
        val SOLUTION = intArrayOf(1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3)
        val GIVENS = IntArray(16).also { it[6] = 4; it[13] = 1 }
        /** 1 = the left square is smaller ("<"): the three signs in the top row. */
        val H_REL = IntArray(N * (N - 1)).also { it[0] = 1; it[1] = 1; it[2] = 1 }
        val V_REL = IntArray((N - 1) * N)
        val puzzle get() = FutoshikiPuzzle(N, GIVENS, H_REL, V_REL, SOLUTION)
        fun spec(difficulty: String) = GridSpec(GridGame.SIGN_GRID, N, difficulty, GIVENS, SOLUTION, hRel = H_REL, vRel = V_REL)
        fun score(difficulty: String = "easy", seconds: Int = 1, mistakes: Int = 0, hints: Int = 0): Int =
            GridPlayState(spec(difficulty)).also { it.elapsedSeconds = seconds; it.mistakes = mistakes; it.hintsUsed = hints }.score()
        private const val SLOW = 100_000
        val sizes get() = listOf("easy", "medium", "hard").map { FutoshikiGenerator.sizeFor(it) }
        val bases get() = listOf("easy", "medium", "hard").map { score(it, seconds = SLOW) }
        /** GridPlayState.score's Sign Grid par on Easy. */
        const val PAR_EASY = 90
        val parBonus get() = score(seconds = PAR_EASY) - score(seconds = SLOW)
        val doubleParBonus get() = score(seconds = PAR_EASY * 2) - score(seconds = SLOW)
        val mistakeCost get() = score() - score(mistakes = 1)
        val hintCost get() = score() - score(hints = 1)
        const val SOLVED_IN = 60
        val example get() = score(seconds = SOLVED_IN)
    }

    /** Conduit: a 3x3 board, source in the middle, four lamps; four taps from solved. */
    object Pipes {
        const val N = 3
        const val SOURCE = 4
        val SOLUTION = intArrayOf(4, 6, 8, 3, 15, 12, 2, 9, 1)
        /** Tile 0 (lamp) is 1 tap away, tile 1 (elbow above the source) 1 tap, tile 7 (elbow below) 2 taps. */
        val START = intArrayOf(2, 3, 8, 3, 15, 12, 2, 6, 1)
        const val ABOVE = 1
        const val BELOW = 7
        val puzzle get() = ConduitPuzzle(N, SOURCE, SOLUTION, START)
        fun taps(i: Int) = ConduitEngine.tapsToReach(START[i], SOLUTION[i])
        val sizes get() = listOf("easy", "medium", "hard").map { ConduitEngine.sizeFor(it) }
        fun scoreAfter(moves: Int, hints: Int = 0): Int =
            ConduitState(puzzle).also { it.restore("$moves;$hints;" + SOLUTION.joinToString(",")) }.score()
        fun starsAfter(moves: Int): Int = ConduitState(puzzle).also { it.restore("$moves;0;" + SOLUTION.joinToString(",")) }.stars()
        const val PER_STAR = 20
        const val BASE = 40
        val hintCost get() = scoreAfter(puzzle.par) - scoreAfter(puzzle.par, hints = 1)
    }

    /** Dual Card: the first two rounds (top card, then bottom card). */
    object Cards {
        val TOP = AdaptiveCardData('E', 4, isLetterFirst = true, textColor = Color.Black)
        val BOTTOM = AdaptiveCardData('B', 7, isLetterFirst = false, textColor = Color.Black)
        fun text(c: AdaptiveCardData) = if (c.isLetterFirst) "${c.letter}${c.digit}" else "${c.digit}${c.letter}"
        val level get() = DifficultyManager().selectStartLevel("dualCardTask", "Easy")
        val config get() = generateAdaptiveDualCardConfig(level)
        const val ANSWER_SECONDS = 1
        val firstAnswer get() = level.let {
            calculateUnifiedAdaptiveScore(true, ANSWER_SECONDS * 1000L, it, config.complexityLevel, 1, 1, it.timeLimit, "dualCardTask")
        }
    }

    /** Real or AI: a real Easy pair from the puzzle pool (Golden Gate Bridge, 90 s). */
    object RealAi {
        const val SUBJECT = "Golden Gate Bridge"
        const val SECONDS = 90
        const val FAST = 15
        const val ANSWER_SECONDS = 12
        val bases get() = listOf("easy", "medium", "hard").map { RealOrAiScoring.base(it) }
        val fastBonusEasy get() = RealOrAiScoring.score("easy", true, FAST * 1000L, false) - RealOrAiScoring.base("easy")
        val reasonBonusEasy get() = RealOrAiScoring.score("easy", true, 100_000L, true) - RealOrAiScoring.score("easy", true, 100_000L, false)
        val example get() = RealOrAiScoring.score("easy", true, ANSWER_SECONDS * 1000L, false)
    }
}

private val b4Ink = Color(0xFF231B4A)

/** Tiles drawn in a step's illustration sit on the white step card, so they need a colour of their own (never white). */
internal val tutorialTile = Color(0xFFE4DCF7)
internal val tutorialTileStrong = Color(0xFFC5B5EE)
private val tubeColors = listOf(Color(0xFFE53935), Color(0xFF1E88E5))

// ---------------------------------------------------------------------------------------------- Tube Tint

internal fun tubeTintTutorial(): StepTutorial {
    val t = Batch4Tutorials.Tube
    return StepTutorial(
        type = SpatialPuzzles.TUBE_TINT, emoji = "🧪", titleRes = R.string.cat_tubetint_title,
        colors = listOf(Color(0xFF11998E), Color(0xFF0B6B63)),
        steps = listOf(
            StepTutorialStep(R.string.tut_tt_s1_title, R.string.tut_tt_s1_body, listOf(TubeTintEngine.CAPACITY) + t.colors + listOf(t.empties)) {
                Tubes(t.after(0))
            },
            StepTutorialStep(R.string.tut_tt_s2_title, R.string.tut_tt_s2_body) { Tubes(t.after(2)) },
            StepTutorialStep(R.string.tut_tt_s3_title, R.string.tut_tt_s3_body, listOf(t.helpCost)) { Tubes(t.after(3)) },
            StepTutorialStep(
                R.string.tut_tt_s4_title, R.string.tut_tt_s4_body,
                listOf(t.easyScore(0), t.BASE, t.PER_COLOR, t.easyColors * t.MOVES_PER_COLOR, t.MOVES_PER_COLOR, t.EXAMPLE_MOVES, t.easyScore(t.EXAMPLE_MOVES))
            ),
        )
    )
}

@Composable
private fun Tubes(tubes: List<List<Int>>) {
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Bottom) {
        tubes.forEach { tube ->
            Column(
                Modifier.width(34.dp).height(26.dp * 4 + 8.dp)
                    .border(2.dp, b4Ink, RoundedCornerShape(bottomStart = 14.dp, bottomEnd = 14.dp))
                    .padding(4.dp),
                verticalArrangement = Arrangement.Bottom
            ) {
                tube.reversed().forEach { c ->
                    Box(Modifier.fillMaxWidth().height(24.dp).padding(vertical = 1.dp).background(tubeColors[c], RoundedCornerShape(4.dp)))
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Number Sequence

internal fun numberSequenceTutorial(): StepTutorial {
    val n = Batch4Tutorials.Numbers
    val lv = n.level
    val cfg = n.config
    return StepTutorial(
        type = Batch4Tutorials.NUMBER_SEQUENCE, emoji = "🔢", titleRes = R.string.cat_numbersequence_title,
        colors = listOf(Color(0xFF56AB2F), Color(0xFF3C7D1F)),
        steps = listOf(
            StepTutorialStep(R.string.tut_ns_s1_title, R.string.tut_ns_s1_body, listOf(n.SHOWN.sorted().joinToString(", "))) { NumberBubbles(n.SHOWN, tapped = 0) },
            StepTutorialStep(
                R.string.tut_ns_s2_title, R.string.tut_ns_s2_body,
                listOf(cfg.numberCount, cfg.numberRange.first, cfg.numberRange.last, lv.timeLimit, cfg.timePerNumber * 2)
            ) { NumberBubbles(n.SHOWN, tapped = 2) },
            StepTutorialStep(R.string.tut_ns_s3_title, R.string.tut_ns_s3_body, listOf(lv.livesAllowed)) { Text("❤️".repeat(lv.livesAllowed), fontSize = 24.sp) },
            StepTutorialStep(R.string.tut_ns_s4_title, R.string.tut_ns_s4_body, listOf(n.TAP_SECONDS, n.firstTap)),
        )
    )
}

@Composable
private fun NumberBubbles(numbers: List<Int>, tapped: Int) {
    val gone = numbers.sorted().take(tapped).toSet()
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        numbers.forEach { v ->
            Box(
                Modifier.size(44.dp).background(if (v in gone) tutorialTile.copy(alpha = 0.35f) else tutorialTile, CircleShape),
                contentAlignment = Alignment.Center
            ) { if (v !in gone) Text("$v", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = b4Ink) }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Sign Grid

internal fun signGridTutorial(): StepTutorial {
    val s = Batch4Tutorials.Sign
    return StepTutorial(
        type = GridGame.SIGN_GRID.key, emoji = GridGame.SIGN_GRID.emoji, titleRes = R.string.cat_signgrid_title,
        colors = listOf(Color(0xFF11998E), Color(0xFF0E7A54)),
        steps = listOf(
            StepTutorialStep(R.string.tut_sg_s1_title, R.string.tut_sg_s1_body, s.sizes) { SignBoard(s.GIVENS) },
            StepTutorialStep(R.string.tut_sg_s2_title, R.string.tut_sg_s2_body) {
                SignBoard(s.GIVENS.copyOf().also { g -> for (c in 0 until s.N) g[c] = s.SOLUTION[c] })
            },
            StepTutorialStep(R.string.tut_sg_s3_title, R.string.tut_sg_s3_body, listOf(GridPlayState.MAX_LIVES, GridPlayState.MAX_HINTS)) { SignBoard(s.SOLUTION) },
            StepTutorialStep(
                R.string.tut_sg_s4_title, R.string.tut_sg_s4_body,
                s.bases + listOf(s.PAR_EASY, s.parBonus, s.doubleParBonus, s.mistakeCost, s.hintCost, s.SOLVED_IN, s.example)
            ),
        )
    )
}

@Composable
private fun SignBoard(values: IntArray) {
    val s = Batch4Tutorials.Sign
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (r in 0 until s.N) Row(verticalAlignment = Alignment.CenterVertically) {
            for (c in 0 until s.N) {
                val i = r * s.N + c
                Box(Modifier.size(36.dp).background(tutorialTile, RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                    if (values[i] != 0) Text("${values[i]}", fontSize = 18.sp,
                        fontWeight = if (s.GIVENS[i] != 0) FontWeight.Bold else FontWeight.Normal, color = b4Ink)
                }
                if (c < s.N - 1) {
                    val rel = s.H_REL[r * (s.N - 1) + c]
                    Text(if (rel == 1) "<" else if (rel == -1) ">" else " ", fontSize = 18.sp, fontWeight = FontWeight.Bold,
                        color = b4Ink, textAlign = TextAlign.Center, modifier = Modifier.width(16.dp))
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Conduit

internal fun conduitTutorial(): StepTutorial {
    val p = Batch4Tutorials.Pipes
    val par = p.puzzle.par
    return StepTutorial(
        type = SpatialPuzzles.CONDUIT, emoji = "🔌", titleRes = R.string.cat_conduit_title,
        colors = listOf(Color(0xFF2193B0), Color(0xFF176A80)),
        steps = listOf(
            StepTutorialStep(R.string.tut_cd_s1_title, R.string.tut_cd_s1_body, p.sizes) { PipeBoard(p.START) },
            StepTutorialStep(R.string.tut_cd_s2_title, R.string.tut_cd_s2_body, listOf(p.taps(p.ABOVE), p.taps(p.BELOW))) {
                PipeBoard(p.START.copyOf().also { it[p.ABOVE] = p.SOLUTION[p.ABOVE] })
            },
            StepTutorialStep(R.string.tut_cd_s3_title, R.string.tut_cd_s3_body, listOf(p.hintCost)) { PipeBoard(p.SOLUTION) },
            StepTutorialStep(
                R.string.tut_cd_s4_title, R.string.tut_cd_s4_body,
                listOf(p.starsAfter(par), p.starsAfter(par * 2), p.starsAfter(par * 2 + 1), p.PER_STAR, p.BASE, par, p.scoreAfter(par))
            ),
        )
    )
}

@Composable
private fun PipeBoard(masks: IntArray) {
    val p = Batch4Tutorials.Pipes
    val on = ConduitEngine.powered(p.N, p.SOURCE, masks)
    Canvas(Modifier.size(150.dp)) {
        val w = size.width / p.N
        for (i in masks.indices) {
            val x = (i % p.N) * w
            val y = (i / p.N) * w
            drawRoundRect(Color(0xFF0F4C5C), Offset(x + 2, y + 2), Size(w - 4, w - 4), CornerRadius(8f, 8f))
            val cx = x + w / 2
            val cy = y + w / 2
            val col = if (on[i]) Color(0xFFFFD54F) else Color(0xFFB0BEC5)
            val ends = listOf(ConduitEngine.N to Offset(cx, y), ConduitEngine.E to Offset(x + w, cy),
                ConduitEngine.S to Offset(cx, y + w), ConduitEngine.W to Offset(x, cy))
            for ((bit, end) in ends) if (masks[i] and bit != 0) drawLine(col, Offset(cx, cy), end, strokeWidth = w * 0.16f, cap = StrokeCap.Round)
            if (i == p.SOURCE) drawCircle(Color(0xFFFF7043), radius = w * 0.18f, center = Offset(cx, cy))
            else if (Integer.bitCount(masks[i]) == 1) drawCircle(col, radius = w * 0.14f, center = Offset(cx, cy))
        }
    }
}

// ---------------------------------------------------------------------------------------------- Dual Card

internal fun dualCardTutorial(): StepTutorial {
    val d = Batch4Tutorials.Cards
    val lv = d.level
    return StepTutorial(
        type = Batch4Tutorials.DUAL_CARD, emoji = "🃏", titleRes = R.string.cat_dualcard_title,
        colors = listOf(Color(0xFF8360C3), Color(0xFF5B3F94)),
        steps = listOf(
            StepTutorialStep(R.string.tut_dc_s1_title, R.string.tut_dc_s1_body, listOf(d.text(d.TOP))) { DualCards(d.text(d.TOP), top = true) },
            StepTutorialStep(R.string.tut_dc_s2_title, R.string.tut_dc_s2_body,
                listOf(d.text(d.TOP), d.TOP.digit, d.text(d.BOTTOM), d.BOTTOM.letter.toString())) { DualCards(d.text(d.BOTTOM), top = false) },
            StepTutorialStep(R.string.tut_dc_s3_title, R.string.tut_dc_s3_body, listOf(d.config.totalRounds, lv.timeLimit, lv.livesAllowed)) {
                Text("❤️".repeat(lv.livesAllowed), fontSize = 24.sp)
            },
            StepTutorialStep(R.string.tut_dc_s4_title, R.string.tut_dc_s4_body, listOf(d.ANSWER_SECONDS, d.firstAnswer)),
        )
    )
}

@Composable
private fun DualCards(text: String, top: Boolean) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        listOf(true, false).forEach { isTop ->
            val active = isTop == top
            Box(
                Modifier.width(150.dp).height(54.dp).background(if (active) tutorialTileStrong else tutorialTile.copy(alpha = 0.5f), RoundedCornerShape(10.dp)),
                contentAlignment = Alignment.Center
            ) { if (active) Text(text, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = b4Ink) }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Real or AI

internal fun realOrAiTutorial(): StepTutorial {
    val r = Batch4Tutorials.RealAi
    return StepTutorial(
        type = Batch4Tutorials.REAL_OR_AI, emoji = "🤖", titleRes = R.string.cat_realorai_title,
        colors = listOf(Color(0xFF0B3A6E), Color(0xFF004E92)),
        steps = listOf(
            StepTutorialStep(R.string.tut_ra_s1_title, R.string.tut_ra_s1_body, listOf(r.SUBJECT)) { PicturePair() },
            StepTutorialStep(R.string.tut_ra_s2_title, R.string.tut_ra_s2_body) { Text("💡", fontSize = 36.sp) },
            StepTutorialStep(R.string.tut_ra_s3_title, R.string.tut_ra_s3_body, listOf(r.SECONDS)) { PicturePair(picked = 0) },
            StepTutorialStep(
                R.string.tut_ra_s4_title, R.string.tut_ra_s4_body,
                r.bases + listOf(r.FAST, r.fastBonusEasy, r.reasonBonusEasy, r.ANSWER_SECONDS, r.example)
            ),
        )
    )
}

@Composable
private fun PicturePair(picked: Int = -1) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        listOf("A", "B").forEachIndexed { i, label ->
            Box(
                Modifier.size(96.dp).background(tutorialTile, RoundedCornerShape(10.dp))
                    .border(if (i == picked) 4.dp else 0.dp, Color(0xFF4CAF50), RoundedCornerShape(10.dp)),
                contentAlignment = Alignment.Center
            ) { Text("🌉 $label", fontSize = 24.sp, color = b4Ink) }
        }
    }
}
