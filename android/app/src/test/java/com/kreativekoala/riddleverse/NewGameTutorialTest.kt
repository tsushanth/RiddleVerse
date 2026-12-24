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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** The "New games" tutorials' worked examples follow each game's own rules. Pure JVM. */
class NewGameTutorialTest {
    private val assets: File = listOf("src/main/assets/word_puzzles", "android/app/src/main/assets/word_puzzles")
        .map { File(it) }.first { it.isDirectory }
    private val common by lazy { File(assets, "common_words.txt").readLines().map { it.trim().lowercase() }.toHashSet() }
    private val valid5 by lazy { File(assets, "valid5.txt").readLines().map { it.trim().lowercase() }.toHashSet() + common.filter { it.length == 5 } }

    @Test fun everyNewRowGameHasAStepTutorial() {
        for (t in listOf("linkup", "wordHive", "wordLadder", "wordGuess", "letterBalloons", "trail")) {
            assertTrue(t, StepTutorialKeys.has(t))
            assertEquals(t.lowercase(), TutorialRegistry.dispatchKey(t))
            assertEquals(4, stepTutorialFor(t)!!.steps.size)
            assertEquals("tutorial_seen_${t.lowercase()}_v2", StepTutorialKeys.prefKey(t))
        }
    }

    @Test fun wordGuessExample() {
        val g = NewGameTutorials.Guess
        (g.GUESSES + g.ANSWER).forEach { assertTrue(it, it.lowercase() in valid5) }
        val s = LetterState.ABSENT; val p = LetterState.PRESENT; val c = LetterState.CORRECT
        assertEquals(listOf(s, p, c, s, s), WordGuessRules.evaluate(g.GUESSES[0], g.ANSWER)) // STARE: A placed, T elsewhere
        assertEquals(listOf(s, s, c, c, c), WordGuessRules.evaluate(g.GUESSES[1], g.ANSWER)) // CHANT: keeps A, T moved
        assertEquals(List(5) { c }, WordGuessRules.evaluate(g.GUESSES[2], g.ANSWER))
        assertEquals(120, g.score)
        assertEquals(30, g.hintCost); assertEquals(20, g.hardBonus); assertEquals(60, g.base); assertEquals(20, g.perTryLeft)
        assertEquals(5, WordGuessRules.WORD_LENGTH); assertEquals(6, WordGuessRules.MAX_TRIES)
    }

    @Test fun wordLadderExample() {
        val l = NewGameTutorials.Ladder
        l.CHAIN.forEach { assertTrue(it, it.lowercase() in common) }
        l.CHAIN.zipWithNext().forEach { (a, b) -> assertTrue("$a>$b", WordLadderRules.differsByOne(a, b)) }
        assertEquals('A', l.CHAIN[0][l.FIRST_CHANGE]); assertEquals('O', l.CHAIN[1][l.FIRST_CHANGE])
        val (len, minPar, maxPar) = WordLadderGenerator.config("Easy")
        assertEquals(3, len); assertTrue(l.par in minPar..maxPar)
        assertEquals(130, l.score); assertEquals(40, l.base); assertEquals(15, l.hintCost)
        assertEquals(3, WordLadderRules.stars(l.par, l.par)); assertEquals(2, WordLadderRules.stars(l.par + 2, l.par)); assertEquals(1, WordLadderRules.stars(l.par + 3, l.par))
        assertEquals(40 + 3 * l.PER_STAR, WordLadderRules.score(l.par, l.par, 0))
        val graph = WordLadderGraph(common.filter { it.length == 3 })
        assertEquals(l.par, graph.shortestPath("cat", "dog")!!.size - 1)
        assertEquals("Already used", WordLadderRules.rejection(graph, listOf("cat", "cot"), "cat"))
        assertEquals("Change exactly one letter", WordLadderRules.rejection(graph, listOf("cat"), "dot"))
    }

    @Test fun letterBalloonsExample() {
        val b = NewGameTutorials.Balloons
        assertTrue(b.WORD.lowercase() in LetterBalloonsData.categories.getValue(b.CATEGORY))
        assertEquals("easy", LetterBalloonsData.tier(b.WORD.lowercase()))
        assertEquals(listOf(8, 7, 6), listOf("Easy", "Medium", "Hard").map { LetterBalloonsData.lives(it) })
        assertEquals(listOf(null, null, 'a', null, 'a'), b.after(1).maskedLetters)            // A fills two spots
        assertEquals(b.easyLives - 1, b.after(2).livesLeft); assertEquals(listOf('e'), b.after(2).wrongLetters)
        assertTrue(b.won.isWon); assertEquals(7, b.won.livesLeft); assertEquals(120, b.won.score())
        assertEquals(50, b.baseScore); assertEquals(10, b.perBalloon); assertEquals(20, b.hintCost)
        val hinted = LetterBalloonsGame("koala", b.CATEGORY, 8).hint()
        assertEquals(8, hinted.livesLeft) // a hint never pops a balloon
    }

    @Test fun wordHiveExample() {
        val h = NewGameTutorials.Hive
        assertEquals(7, h.letters.size)
        assertTrue(WordHiveRules.isPangram(h.PANGRAM.lowercase(), h.letters))
        assertFalse('s' in h.PANGRAM.lowercase()) // the generator never seeds with an s
        val sols = WordHiveRules.solutions(common, h.letters, h.CENTER.lowercaseChar()).toSet()
        for (w in listOf(h.SHORT_WORD, h.LONG_WORD, h.REUSE_WORD, h.PANGRAM)) {
            assertNull(w, WordHiveRules.rejection(w.lowercase(), h.letters, 'a', sols, emptyList()))
        }
        assertEquals("Missing centre letter", WordHiveRules.rejection(h.NO_CENTER.lowercase(), h.letters, 'a', sols, emptyList()))
        assertEquals("Too short", WordHiveRules.rejection(h.TOO_SHORT.lowercase(), h.letters, 'a', sols, emptyList()))
        assertEquals(2, h.REUSE_WORD.count { it == 'G' })
        assertEquals(1, h.points(h.SHORT_WORD)); assertEquals(5, h.points(h.LONG_WORD)); assertEquals(14, h.points(h.PANGRAM))
        assertEquals(4, WordHiveRules.MIN_WORD); assertEquals(7, WordHiveRules.PANGRAM_BONUS)
        // WordHiveScreen: finalScore = 40 + rank * 10 - hints * 10
        val screen = listOf("src/main/java/com/kreativekoala/riddleverse/WordHiveScreen.kt", "android/app/src/main/java/com/kreativekoala/riddleverse/WordHiveScreen.kt")
            .map { File(it) }.first { it.isFile }.readText()
        assertTrue("- hints * ${h.HINT_COST})" in screen)
    }

    @Test fun linkupNumbers() {
        val k = NewGameTutorials.Linkup
        assertEquals(listOf(3, 2, 1), listOf(k.easy, k.medium, k.hard).map { it.maxHints })
        assertEquals(listOf(80, 100, 120), listOf(k.easy, k.medium, k.hard).map { it.baseScore })
        assertEquals(10, k.penalty)
        assertEquals(4, LinkupRules.MAX_MISTAKES)
        assertTrue(k.easy.closeFeedback && k.medium.closeFeedback && !k.hard.closeFeedback)
        assertTrue(k.FRUIT.all { it in k.TILES }); assertEquals(8, k.TILES.toSet().size)
    }

    @Test fun trailExample() {
        val t = NewGameTutorials.Trail
        val p = t.puzzle
        assertTrue("solution covers every square through the dots", p.isValidSolution(t.SOLUTION))
        val st = TrailState(p)
        for (c in t.EARLY.drop(1)) assertTrue("step to $c", st.step(c))
        assertTrue(st.finished()); assertFalse(st.solved()); assertEquals(4, st.uncovered())
        assertEquals(60, t.earlyPercent)
        assertEquals(TrailEngine.penalizedScore(st.score(), 4), st.finalScore())
        assertEquals(100, t.perfectEasy); assertEquals(72, t.perfectEasyOneHint)
        assertEquals(10, TrailEngine.PENALTY_PERCENT_PER_SQUARE); assertEquals(25, TrailEngine.PENALTY_FLOOR_PERCENT)
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NewGameTutorialRenderTest {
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

    @Test fun linkup() = walk("linkup")
    @Test fun wordHive() = walk("wordHive")
    @Test fun wordLadder() = walk("wordLadder")
    @Test fun wordGuess() = walk("wordGuess")
    @Test fun letterBalloons() = walk("letterBalloons")
    @Test fun trail() = walk("trail")

    @Test fun bodiesFormatWithTheirArgs() {
        for (type in listOf("linkup", "wordhive", "wordladder", "wordguess", "letterballoons", "trail")) {
            stepTutorialFor(type)!!.steps.forEach { s ->
                val text = context.getString(s.bodyRes, *s.bodyArgs.toTypedArray())
                assertFalse("$type: unfilled placeholder in $text", Regex("""%\d""").containsMatchIn(text))
            }
        }
        assertTrue(context.getString(R.string.tut_tr_s3_body, 10, 25, 4, 60).contains("60%"))
    }
}
