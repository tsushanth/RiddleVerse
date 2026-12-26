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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Step tutorials, batch 6 (owner-approved list): Unique Object and Symmetry. Letter Balloons, also on the list, already
 * has its step tutorial from batch 2 (NewGameTutorials), so it is not repeated here.
 *
 * Every number comes from the game's own code (the same level lookup, generator and score function the screens use);
 * Batch6TutorialTest checks them.
 */
object Batch6Tutorials {
    const val UNIQUE_OBJECT = "uniqueobject"
    const val SYMMETRY = "symmetry"

    /**
     * Unique Object: AdaptiveUniqueObjectPuzzleScreen starts each board at the level chosen on the start screen
     * (DifficultyManager.selectStartLevel("uniqueObject", ...)). The tutorial quotes Easy: 9 objects, 4 shapes, 4 colours.
     */
    object Odd {
        val level get() = DifficultyManager().selectStartLevel("uniqueObject", "Easy")
        private val generated get() = generateAdaptiveUniqueObjectPuzzle(level)
        val objects get() = generated.objects.size
        val seconds get() = level.timeLimit
        val hearts get() = level.livesAllowed
        val shapeNames get() = generated.shapeMappings
        val colorNames get() = generated.colorMappings

        /**
         * shape 0 circle, 1 square, 2 "triangle" (drawn as a quarter circle: one big rounded corner), 3 diamond;
         * colour 0 red, 1 blue, 2 yellow, 3 green.
         */
        val BOARD = listOf(
            UniqueObject(0, 1), UniqueObject(2, 0), UniqueObject(1, 2),
            UniqueObject(3, 3), UniqueObject(1, 2), UniqueObject(2, 1),
            UniqueObject(2, 0), UniqueObject(3, 3), UniqueObject(0, 1),
        )
        /** The blue quarter circle: there are other quarter circles and other blue objects, but no other blue one. */
        val ODD get() = uniqueObjectCorrectIndex(BOARD)!!
        /** A red quarter circle: the wrong pick shown in step 3. */
        const val DECOY = 1
        fun start() = UniqueObjectRound.start(ODD, hearts)
        fun afterMiss() = start().pick(DECOY).first
        fun solved() = afterMiss().pick(ODD).first

        const val FAST = 10
        /** The screen's own score for the right pick: [taps] counts every tap of the board, the right one included. */
        fun score(seconds: Int, taps: Int): Int = calculateUnifiedAdaptiveScore(
            isCorrect = true, timeSpent = seconds * 1000L, difficulty = level, challengeComplexity = objects,
            currentStreak = 0, challengesCompleted = taps, timeLimit = level.timeLimit, puzzleType = "uniqueObject"
        )
        val firstTap get() = score(FAST, 1)
        val afterOneMiss get() = score(FAST, 2)
    }

    /**
     * Symmetry: AdaptiveSymmetryPuzzleScreen starts at the chosen level (selectStartLevel("symmetry", ...)); the tutorial
     * quotes Easy (3 by 3). Easy mirrors only
     * left to right; a copy pattern has 3 filled squares and a mirror pattern 2 (the generator's fill density).
     */
    object Sym {
        const val N = 3
        val level get() = DifficultyManager().selectStartLevel("symmetry", "Easy")
        val grid get() = generateAdaptiveSymmetryPuzzle(level).gridSize
        val seconds get() = level.timeLimit
        val hearts get() = level.livesAllowed
        fun pattern(vararg cells: Int): List<List<Boolean>> = List(N) { r -> List(N) { c -> (r * N + c) in cells } }
        val COPY = pattern(1, 3, 8)
        val MIRROR_LEFT = pattern(0, 3)
        val MIRROR_RIGHT get() = mirrorPatternHorizontally(MIRROR_LEFT)
        /** Step 1: two of the three squares copied so far. */
        val COPY_PARTIAL = pattern(1, 3)
        fun filled(p: List<List<Boolean>>) = p.sumOf { row -> row.count { it } }

        const val FAST = 10
        /** The screen's own score for a right answer in the first round of a game (streak 0, round 1). */
        fun score(seconds: Int): Int = calculateUnifiedAdaptiveScore(
            isCorrect = true, timeSpent = seconds * 1000L, difficulty = level, challengeComplexity = grid,
            currentStreak = 0, challengesCompleted = 1, timeLimit = level.timeLimit, puzzleType = "symmetry"
        )
        val example get() = score(FAST)
    }
}

private val b6Ink = Color(0xFF231B4A)
private val b6Filled = Color(0xFF424242) // the game's filled square

// ---------------------------------------------------------------------------------------------- Unique Object

internal fun uniqueObjectTutorial(): StepTutorial {
    val o = Batch6Tutorials.Odd
    return StepTutorial(
        type = Batch6Tutorials.UNIQUE_OBJECT, emoji = "🔍", titleRes = R.string.cat_uniqueobject_title,
        colors = listOf(Color(0xFF11998E), Color(0xFF0B6B63)),
        steps = listOf(
            StepTutorialStep(R.string.tut_uo_s1_title, R.string.tut_uo_s1_body) { OddBoard(o.start(), highlight = -1) },
            StepTutorialStep(R.string.tut_uo_s2_title, R.string.tut_uo_s2_body) { OddBoard(o.start(), highlight = o.ODD) },
            StepTutorialStep(R.string.tut_uo_s3_title, R.string.tut_uo_s3_body, listOf(o.objects, o.seconds, o.hearts)) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("❤️".repeat(o.afterMiss().heartsLeft) + "🤍", fontSize = 22.sp) // i18n-ok
                    OddBoard(o.afterMiss(), highlight = -1)
                }
            },
            StepTutorialStep(R.string.tut_uo_s4_title, R.string.tut_uo_s4_body, listOf(o.FAST, o.firstTap, o.afterOneMiss)) {
                OddBoard(o.solved(), highlight = -1)
            },
        )
    )
}

@Composable
private fun OddBoard(round: UniqueObjectRound, highlight: Int) {
    val o = Batch6Tutorials.Odd
    val shapes = o.shapeNames
    val colors = o.colorNames
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (r in 0 until 3) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (c in 0 until 3) {
                val i = r * 3 + c
                val obj = o.BOARD[i]
                val bg = if (i == highlight) Color(0xFFFFD54F) else tutorialTile
                Box(
                    Modifier.size(58.dp).background(bg, RoundedCornerShape(12.dp)).uniqueObjectMark(round.markFor(i)),
                    contentAlignment = Alignment.Center
                ) {
                    OddShape(shapes[obj.shape.toString()] ?: "square", getColorFromName(colors[obj.color.toString()] ?: "blue"))
                }
            }
        }
    }
}

@Composable
private fun OddShape(shape: String, color: Color) {
    val edge = b6Ink.copy(alpha = 0.55f)
    fun Modifier.filled(s: Shape) = background(color, s).border(2.dp, edge, s)
    when (shape) {
        "circle" -> Box(Modifier.size(38.dp).filled(CircleShape))
        "triangle" -> Box(Modifier.size(34.dp).filled(RoundedCornerShape(topStart = 50.dp, topEnd = 6.dp, bottomStart = 6.dp, bottomEnd = 6.dp)))
        "diamond" -> Box(Modifier.size(28.dp).rotate(45f).filled(RoundedCornerShape(6.dp)))
        else -> Box(Modifier.size(36.dp).filled(RoundedCornerShape(6.dp)))
    }
}

// ---------------------------------------------------------------------------------------------- Symmetry

internal fun symmetryTutorial(): StepTutorial {
    val s = Batch6Tutorials.Sym
    return StepTutorial(
        type = Batch6Tutorials.SYMMETRY, emoji = "🪞", titleRes = R.string.cat_symmetry_title,
        colors = listOf(Color(0xFF4568DC), Color(0xFF2B3F9E)),
        steps = listOf(
            StepTutorialStep(R.string.tut_sy_s1_title, R.string.tut_sy_s1_body) { SymPair(s.COPY, s.COPY_PARTIAL, mirror = false) },
            StepTutorialStep(R.string.tut_sy_s2_title, R.string.tut_sy_s2_body) { SymPair(s.MIRROR_LEFT, s.MIRROR_RIGHT, mirror = true) },
            StepTutorialStep(R.string.tut_sy_s3_title, R.string.tut_sy_s3_body, listOf(s.grid, s.seconds, s.hearts)) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${s.filled(s.COPY)} / ${s.filled(s.COPY)} ✓", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0B6B4A)) // i18n-ok
                    SymPair(s.COPY, s.COPY, mirror = false)
                }
            },
            StepTutorialStep(R.string.tut_sy_s4_title, R.string.tut_sy_s4_body, listOf(s.FAST, s.example)),
        )
    )
}

@Composable
private fun SymPair(left: List<List<Boolean>>, right: List<List<Boolean>>, mirror: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        SymGrid(left)
        Text(if (mirror) "↔" else "➡", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = b6Ink) // i18n-ok
        SymGrid(right)
    }
}

@Composable
private fun SymGrid(p: List<List<Boolean>>) {
    Column(
        Modifier.border(2.dp, b6Ink.copy(alpha = 0.4f), RoundedCornerShape(8.dp)).padding(6.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        p.forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                row.forEach { on ->
                    Box(
                        Modifier.size(30.dp).background(if (on) b6Filled else tutorialTile, RoundedCornerShape(4.dp))
                            .border(1.dp, b6Ink.copy(alpha = 0.25f), RoundedCornerShape(4.dp))
                    )
                }
            }
        }
    }
}
