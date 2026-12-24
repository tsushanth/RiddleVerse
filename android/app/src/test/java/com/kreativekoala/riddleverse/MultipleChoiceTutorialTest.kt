package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** The Math / Trivia / Story Puzzle tutorial numbers match the game's code. Pure JVM. */
class MultipleChoiceTutorialTest {
    private fun src(name: String) = listOf("src/main/java/com/kreativekoala/riddleverse/$name", "android/app/src/main/java/com/kreativekoala/riddleverse/$name")
        .map { File(it) }.first { it.isFile }.readText()

    @Test fun scoringIsUnchangedByTheExtraction() {
        // Values the old inline PuzzleViewModel.calculatePuzzleScore produced.
        assertEquals(80, PuzzleScoring.points("Easy", 8, true, 1))      // 50 + 60%
        assertEquals(130, PuzzleScoring.points("Medium", 25, true, 3))  // 100 + 20% + streak 10%
        assertEquals(180, PuzzleScoring.points("Hard", 50, true, 5))    // 150 + 0 + streak 20%
        assertEquals(43, PuzzleScoring.points("Easy", 50, false, 0))    // 50 - 15%
        assertEquals(280, PuzzleScoring.points("Expert", 40, true, 12)) // 200 + 10% + 30%
        assertEquals(100, PuzzleScoring.points("weird", 60, true, 0))
    }

    @Test fun scoreStepNumbersMatch() {
        assertEquals(80, MultipleChoiceTutorials.exampleScore)
        assertEquals(listOf(50, 100, 150), listOf("Easy", "Medium", "Hard").map { PuzzleScoring.basePoints(it) })
        assertEquals(10, PuzzleScoring.SPEED_TIERS.first().first)
        assertEquals(45, PuzzleScoring.SPEED_TIERS.last().first)
        assertEquals(3, PuzzleScoring.STREAK_TIERS.last().first)
        assertEquals("no speed bonus after 45 s", 50, PuzzleScoring.points("Easy", 46, true, 1))
        assertEquals("streak bonus starts at the third right answer", 55, PuzzleScoring.points("Easy", 60, true, 3))
        assertEquals(50, PuzzleScoring.points("Easy", 60, true, 2))
        assertTrue("timer the wrapper passes", "timerSeconds = ${MultipleChoiceTutorials.TIMER_SECONDS}," in src("PuzzleScreenWrappers1.kt"))
        assertTrue("the view model scores through PuzzleScoring", "PuzzleScoring.points(" in src("PuzzleViewModel.kt"))
    }

    @Test fun mathExampleIsRight() {
        val m = MultipleChoiceTutorials.Math
        assertEquals(m.answer.toInt(), m.A + m.B)
        assertEquals(m.answer.toInt(), m.tens + m.ones)
        assertEquals(4, m.options.size)
        assertEquals(1, m.options.count { MultipleChoiceJudge.sameAnswer(it, m.answer) })
    }

    @Test fun storyExampleIsRight() {
        val s = MultipleChoiceTutorials.Story
        assertEquals(9, s.afterGiving)
        assertEquals(6, s.bought)
        assertEquals(15, s.result)
        assertEquals(s.answer, s.result.toString())
        assertEquals(4, s.options.size)
        assertEquals(1, s.options.count { MultipleChoiceJudge.sameAnswer(it, s.answer) })
    }

    @Test fun firstTapIsTheAnswer() {
        // The tutorial says there is no Check button: the screen locks in on the first tap.
        val screen = src("MultipleChoicePuzzleActivity.kt")
        val i = screen.indexOf("onOptionSelected = { option ->")
        assertTrue(i > 0 && screen.indexOf("isAnswered = true", i) in i..(i + 300))
        assertTrue("? in the header", "TutorialHelpButton()" in screen)
    }

    @Test fun catalogKeysReachTheStepTutorials() {
        for (k in listOf("math", "trivia", "storyPuzzle")) {
            assertTrue(k, TutorialRegistry.hasTutorial(k))
            assertTrue(k, TutorialRegistry.dispatchKey(k) in StepTutorialKeys.VERSIONS.keys)
            assertTrue(k, StepTutorialKeys.prefKey(k)!!.endsWith("_v2"))
        }
        assertEquals("custom quizzes keep the multiple-choice card", "multiplechoice", TutorialRegistry.dispatchKey("multipleChoice"))
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class MultipleChoiceTutorialRenderTest {
    @get:Rule val compose = createComposeRule()
    private val context: Context get() = ApplicationProvider.getApplicationContext()

    private fun walk(type: String) {
        val t = stepTutorialFor(type)!!
        var completed = false
        compose.setContent { StepTutorialScreen(t, onComplete = { completed = true }, onSkip = {}) }
        repeat(t.steps.size - 1) { i ->
            compose.onNodeWithText(context.getString(t.steps[i].titleRes)).assertIsDisplayed()
            compose.onNodeWithText(context.getString(R.string.next)).performScrollTo().performClick()
            compose.waitForIdle()
        }
        compose.onNodeWithText(context.getString(t.steps.last().titleRes)).assertIsDisplayed()
        compose.onNodeWithText(context.getString(R.string.got_it_lets_play)).performScrollTo().performClick()
        compose.waitForIdle()
        assertTrue(completed)
    }

    @Test fun math() = walk("math")
    @Test fun trivia() = walk("trivia")
    @Test fun storyPuzzle() = walk("storyPuzzle")

    @Test fun triviaRightOptionIsJupiter() {
        val t = MultipleChoiceTutorials.Trivia
        assertEquals("Jupiter", context.getString(t.options[t.ANSWER_INDEX]))
        assertEquals(4, t.options.toSet().size)
    }
}
