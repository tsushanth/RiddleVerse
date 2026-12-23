package com.kreativekoala.riddleverse

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * The worked example in the Code Cracker tutorial. Pure data: every number the tutorial shows comes from
 * [CodeCrackerRules], so the text cannot drift from the game (CodeCrackerTutorialTest checks it).
 * Colours: 0 Red, 1 Blue, 2 Green, 3 Yellow, 4 Purple, 5 Orange.
 */
object CodeCrackerTutorialExample {
    val easy = CodeCrackerRules.config("easy")
    val hard = CodeCrackerRules.config("hard")

    /** The example plays on Medium: 4 pegs and all 6 colours (Orange is not on Easy's palette). */
    val level = CodeCrackerRules.config("medium")

    /** Blue, Red, Green, Purple. */
    val secret = listOf(1, 0, 2, 4)

    /** Red, Blue, Green, Yellow -> Green exact, Red and Blue misplaced. Then the swap + Orange, then the code. */
    val guesses = listOf(listOf(0, 1, 2, 3), listOf(1, 0, 2, 5), listOf(1, 0, 2, 4))

    val feedback: List<CodeFeedback> = guesses.map { CodeCrackerRules.feedback(secret, it) }

    val triesUsed get() = guesses.size
    val score get() = CodeCrackerRules.score(triesUsed, level.maxTries, 0)
}

private val ccColors = listOf(Color(0xFF9B5DE5), Color(0xFF5B2EA6))

internal fun codeCrackerTutorial(): StepTutorial {
    val ex = CodeCrackerTutorialExample
    return StepTutorial(
        type = WordPuzzleRegistry.CODE_CRACKER,
        emoji = "🔐",
        titleRes = R.string.cat_codecracker_title,
        colors = ccColors,
        steps = listOf(
            StepTutorialStep(
                R.string.tut_cc_s1_title, R.string.tut_cc_s1_body, listOf(ex.easy.positions, ex.hard.positions)
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    PegRow(List(ex.level.positions) { -1 }, 40.dp, hidden = true)
                    Spacer(Modifier.height(10.dp))
                    PegRow((0 until 6).toList(), 32.dp)
                }
            },
            StepTutorialStep(R.string.tut_cc_s2_title, R.string.tut_cc_s2_body) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(stringResource(R.string.tut_cc_guess_label), fontSize = 12.sp, color = pegInk)
                    PegRow(listOf(ex.guesses[0][0], ex.guesses[0][1], -1, -1), 40.dp, selected = 2)
                    Spacer(Modifier.height(8.dp))
                    PegRow((0 until 6).toList(), 32.dp)
                }
            },
            StepTutorialStep(
                R.string.tut_cc_s3_title, R.string.tut_cc_s3_body, listOf(ex.feedback[0].exact, ex.feedback[0].misplaced)
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(stringResource(R.string.tut_cc_secret_label), fontSize = 12.sp, color = pegInk)
                    PegRow(ex.secret, 30.dp)
                    Spacer(Modifier.height(8.dp))
                    Text(stringResource(R.string.tut_cc_guess_label), fontSize = 12.sp, color = pegInk)
                    GuessWithFeedback(ex.guesses[0], ex.feedback[0])
                    Spacer(Modifier.height(10.dp))
                    LegendLine(2, stringResource(R.string.tut_cc_legend_dark))
                    LegendLine(1, stringResource(R.string.tut_cc_legend_light))
                    Text(
                        stringResource(R.string.tut_cc_legend_note), fontSize = 12.sp,
                        color = Color(0xFF555555), modifier = Modifier.padding(top = 4.dp)
                    )
                }
            },
            StepTutorialStep(
                R.string.tut_cc_s4_title, R.string.tut_cc_s4_body,
                listOf(ex.feedback[1].exact, ex.feedback[2].exact, ex.triesUsed)
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    ex.guesses.forEachIndexed { i, g -> GuessWithFeedback(g, ex.feedback[i]) }
                }
            },
            StepTutorialStep(
                R.string.tut_cc_s5_title, R.string.tut_cc_s5_body,
                listOf(
                    ex.level.maxTries, CodeCrackerRules.HINT_COST, CodeCrackerRules.BASE_SCORE,
                    CodeCrackerRules.POINTS_PER_TRY_LEFT, ex.score
                )
            ),
        )
    )
}

@Composable
private fun TutorialPeg(color: Int, size: Dp, hidden: Boolean = false, selected: Boolean = false) {
    val fill = if (color < 0) Color(0xFFF1EEF8) else pegColors[color]
    Box(
        Modifier.size(size).clip(CircleShape).background(fill)
            .border(if (selected) 3.dp else 1.dp, if (selected) Color(0xFF7A3EC0) else Color(0xFFBDB6D3), CircleShape)
            .clearAndSetSemantics {
                contentDescription = if (color < 0) "?" else CodeCrackerRules.colorNames[color] // i18n-ok: colour name read aloud, same as the game
            },
        contentAlignment = Alignment.Center
    ) {
        when {
            color >= 0 -> Text(pegSymbols[color], fontSize = (size.value * 0.4f).sp, color = pegInk, fontWeight = FontWeight.Bold)
            hidden -> Text("?", fontSize = (size.value * 0.45f).sp, color = pegInk, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun PegRow(colors: List<Int>, size: Dp, hidden: Boolean = false, selected: Int = -1) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        colors.forEachIndexed { i, c -> TutorialPeg(c, size, hidden, selected == i) }
    }
}

@Composable
private fun FeedbackDot(kind: Int) {
    Box(
        Modifier.size(14.dp).clip(CircleShape)
            .background(when (kind) { 2 -> pegInk; 1 -> Color.White; else -> Color.Transparent })
            .border(1.dp, if (kind == 0) Color(0xFFBDB6D3) else pegInk, CircleShape)
    )
}

@Composable
private fun GuessWithFeedback(guess: List<Int>, fb: CodeFeedback) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        PegRow(guess, 30.dp)
        Spacer(Modifier.width(4.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            for (i in guess.indices) FeedbackDot(if (i < fb.exact) 2 else if (i < fb.exact + fb.misplaced) 1 else 0)
        }
    }
}

@Composable
private fun LegendLine(kind: Int, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 2.dp)) {
        FeedbackDot(kind)
        Spacer(Modifier.width(8.dp))
        Text(text, fontSize = 13.sp, color = Color(0xFF333333))
    }
}
