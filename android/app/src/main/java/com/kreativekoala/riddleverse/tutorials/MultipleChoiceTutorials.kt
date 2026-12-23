package com.kreativekoala.riddleverse

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Step tutorials for the question-and-answer games that play on MultipleChoicePuzzleScreen: Math, Trivia, Story Puzzle.
 * How they play (from the code): four answers, the first tap is the answer (MultipleChoiceJudge), the tapped answer
 * turns green with a tick or red with a cross, a 60-second timer per question (MultipleChoiceScreenWrapper), Hint opens
 * the question's clue at no cost, and points come from [PuzzleScoring]. The worked examples follow the server's own
 * prompt examples (web/backend/criteria/puzzlePrompts.js). MultipleChoiceTutorialTest checks every number.
 */
object MultipleChoiceTutorials {
    const val MATH = "math"
    const val TRIVIA = "trivia"
    const val STORY = "storypuzzle"

    /** MultipleChoiceScreenWrapper passes 60. */
    const val TIMER_SECONDS = 60

    /** The score example in the last step: a right Easy answer after 8 seconds, first in a row. */
    const val EXAMPLE_SECONDS = 8
    val exampleScore get() = PuzzleScoring.points("Easy", EXAMPLE_SECONDS, inTime = true, streak = 1)

    /** Math: 15 + 27 (the server's Easy example). */
    object Math {
        const val A = 15
        const val B = 27
        val options = listOf("42", "41", "43", "40")
        const val answer = "42"
        val tens get() = (A / 10 + B / 10) * 10
        val ones get() = A % 10 + B % 10
    }

    /** Story: 12 stickers, gives 3 away, then buys twice as many as she gave away. */
    object Story {
        const val START = 12
        const val GIVEN = 3
        val afterGiving get() = START - GIVEN
        val bought get() = GIVEN * 2
        val result get() = afterGiving + bought
        val options = listOf("9", "12", "15", "18")
        const val answer = "15"
    }

    /** Trivia: the largest planet (the server's own example). Option text comes from strings; index 0 is right. */
    object Trivia {
        @StringRes val options = listOf(
            R.string.tut_trivia_opt_jupiter, R.string.tut_trivia_opt_saturn,
            R.string.tut_trivia_opt_earth, R.string.tut_trivia_opt_neptune,
        )
        const val ANSWER_INDEX = 0
    }
}

private val mcColors = listOf(Color(0xFF6C4CF1), Color(0xFF3A2A9E))
private val ink = Color(0xFF231B4A)
private val okGreen = Color(0xFF1E8E5A)
private val badRed = Color(0xFFC62828)

private fun answerStep() = StepTutorialStep(R.string.tut_mc_tap_title, R.string.tut_mc_tap_body) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        OptionPill(stringResource(R.string.tut_mc_right_example), state = 1)
        OptionPill(stringResource(R.string.tut_mc_wrong_example), state = -1)
    }
}

private fun scoreStep() = StepTutorialStep(
    R.string.tut_mc_score_title, R.string.tut_mc_score_body,
    listOf(
        MultipleChoiceTutorials.TIMER_SECONDS,
        PuzzleScoring.basePoints("Easy"), PuzzleScoring.basePoints("Medium"), PuzzleScoring.basePoints("Hard"),
        PuzzleScoring.SPEED_TIERS.first().first, PuzzleScoring.SPEED_TIERS.last().first,
        PuzzleScoring.STREAK_TIERS.last().first,
        MultipleChoiceTutorials.EXAMPLE_SECONDS, MultipleChoiceTutorials.exampleScore,
    )
)

internal fun mathTutorial(): StepTutorial {
    val m = MultipleChoiceTutorials.Math
    return StepTutorial(
        type = MultipleChoiceTutorials.MATH, emoji = "➗", titleRes = R.string.cat_math_title, colors = mcColors,
        steps = listOf(
            StepTutorialStep(R.string.tut_math_s1_title, R.string.tut_math_s1_body) {
                QuestionWithOptions(stringResource(R.string.tut_math_question, m.A, m.B), m.options, marked = -1)
            },
            StepTutorialStep(R.string.tut_math_s2_title, R.string.tut_math_s2_body, listOf(m.tens, m.ones, m.answer)) {
                QuestionWithOptions(stringResource(R.string.tut_math_question, m.A, m.B), m.options, marked = m.options.indexOf(m.answer))
            },
            answerStep(),
            scoreStep(),
        )
    )
}

internal fun triviaTutorial(): StepTutorial {
    val t = MultipleChoiceTutorials.Trivia
    return StepTutorial(
        type = MultipleChoiceTutorials.TRIVIA, emoji = "🧠", titleRes = R.string.cat_trivia_title, colors = mcColors,
        steps = listOf(
            StepTutorialStep(R.string.tut_trivia_s1_title, R.string.tut_trivia_s1_body) {
                QuestionWithOptions(stringResource(R.string.tut_trivia_question), t.options.map { stringResource(it) }, marked = -1)
            },
            StepTutorialStep(R.string.tut_trivia_s2_title, R.string.tut_trivia_s2_body) {
                QuestionWithOptions(stringResource(R.string.tut_trivia_question), t.options.map { stringResource(it) }, marked = t.ANSWER_INDEX)
            },
            answerStep(),
            scoreStep(),
        )
    )
}

internal fun storyPuzzleTutorial(): StepTutorial {
    val s = MultipleChoiceTutorials.Story
    return StepTutorial(
        type = MultipleChoiceTutorials.STORY, emoji = "📖", titleRes = R.string.cat_storypuzzle_title, colors = mcColors,
        steps = listOf(
            StepTutorialStep(R.string.tut_story_s1_title, R.string.tut_story_s1_body) {
                QuestionWithOptions(stringResource(R.string.tut_story_question, s.START, s.GIVEN), s.options, marked = -1)
            },
            StepTutorialStep(
                R.string.tut_story_s2_title, R.string.tut_story_s2_body,
                listOf(s.START, s.GIVEN, s.afterGiving, s.bought, s.result)
            ) {
                QuestionWithOptions(stringResource(R.string.tut_story_question, s.START, s.GIVEN), s.options, marked = s.options.indexOf(s.answer))
            },
            answerStep(),
            scoreStep(),
        )
    )
}

@Composable
private fun QuestionWithOptions(question: String, options: List<String>, marked: Int) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(
            Modifier.fillMaxWidth().background(Color(0xFFF1EEF8), RoundedCornerShape(12.dp)).padding(12.dp)
        ) { Text(question, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = ink, lineHeight = 20.sp) }
        options.forEachIndexed { i, o -> OptionPill(o, state = if (i == marked) 1 else 0) }
    }
}

/** state: 1 right (green tick), -1 wrong (red cross), 0 not tapped. Same look as the game's answer buttons. */
@Composable
private fun OptionPill(text: String, state: Int) {
    val border = when (state) { 1 -> okGreen; -1 -> badRed; else -> Color(0xFF6C4CF1) }
    val fill = when (state) { 1 -> okGreen.copy(alpha = 0.12f); -1 -> badRed.copy(alpha = 0.12f); else -> Color.White }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 40.dp).background(fill, RoundedCornerShape(40.dp))
            .border(BorderStroke(2.dp, border), RoundedCornerShape(40.dp)).padding(horizontal = 14.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(text, fontSize = 14.sp, color = ink, modifier = Modifier.weight(1f))
        when (state) {
            1 -> Icon(Icons.Default.Check, contentDescription = null, tint = okGreen)
            -1 -> Icon(Icons.Default.Close, contentDescription = null, tint = badRed)
        }
    }
}
