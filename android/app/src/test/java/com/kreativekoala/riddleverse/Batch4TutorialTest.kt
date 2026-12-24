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
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** Batch 4 tutorials: every worked example follows the game's own code. Pure JVM. */
class Batch4TutorialTest {
    private val main: File = listOf("src/main", "android/app/src/main").map { File(it) }.first { it.isDirectory }
    private val types = listOf("tubetint", "numbersequence", "signgrid", "conduit", "dualcard", "realorai")

    @Test fun everyBatch4GameHasAStepTutorialAndOneHelpEntry() {
        for (t in types) {
            assertTrue(t, StepTutorialKeys.has(t))
            assertEquals(t, TutorialRegistry.dispatchKey(t))
            assertTrue(t, TutorialRegistry.hasTutorial(t))
            assertEquals(4, stepTutorialFor(t)!!.steps.size)
            assertEquals(t, stepTutorialFor(t)!!.type)
            assertEquals("tutorial_seen_${t}_v2", StepTutorialKeys.prefKey(t))
            assertEquals(t, PuzzleHelp.Entry.STEP_HEADER, PuzzleHelp.entry(t))
            assertFalse(t, WordRules.has(t))
        }
    }

    @Test fun gameHeadersShowTheStepTutorialHelp() {
        val src = File(main, "java/com/kreativekoala/riddleverse")
        fun read(f: String) = File(src, f).readText()
        assertTrue(read("SpatialShell.kt").contains("LocalTutorialHelp.current")) // Tube Tint, Conduit
        assertTrue(read("GridPuzzleScreen.kt").contains("tutorialHelp?.invoke()")) // Sign Grid
        assertTrue(read("UnifiedAdaptiveIntegration.kt").contains("if (host == null)")) // tall Number Sequence / Dual Card header
        assertTrue(read("AdaptiveNumberSequencePuzzleScreen.kt").contains("StepOnlyHelpButton()")) // compact Number Sequence
        assertTrue(read("AdaptiveNumberSumPuzzleScreen.kt").contains("StepOnlyHelpButton()")) // compact HUD used by Dual Card
        assertTrue(read("AdaptiveDualCardPuzzleScreen.kt").contains("AdaptiveCompactHud("))
        // The tutorial names the YES and NO buttons, so both come from translated strings.
        assertTrue(read("AdaptiveDualCardPuzzleScreen.kt").contains("stringResource(R.string.csm_no)"))
        assertTrue(read("AdaptiveDualCardPuzzleScreen.kt").contains("stringResource(R.string.yes)"))
        val real = read("WhichIsRealScreen.kt")
        assertTrue(real.contains("TutorialHelpButton()"))
        assertTrue(real.contains("Icons.Default.Lightbulb")) // the clue button no longer looks like help
        assertTrue(real.contains("RealOrAiScoring.score("))
    }

    @Test fun tubeTintExample() {
        val t = Batch4Tutorials.Tube
        val s = t.state()
        assertFalse(s.solved())
        // The uniform red tube cannot pour into the empty tube.
        assertFalse(TubeTintEngine.canPour(s.tubes, 2, 3, TubeTintEngine.CAPACITY))
        assertTrue(s.pour(1, 2))
        assertEquals(listOf(0, 0, 0), s.tubes[2])
        assertTrue(s.pour(0, 1))
        assertEquals(listOf(1, 1, 1, 1), s.tubes[1]) // both blues in one pour
        assertTrue(s.pour(0, 2))
        assertTrue(s.solved())
        assertEquals(3, s.moves)
        assertEquals(t.after(3), s.tubes)
        assertEquals(4, TubeTintEngine.CAPACITY)
        assertEquals(listOf(5, 8, 11), t.colors)
        assertEquals(2, t.empties)
        assertEquals(listOf(2, 2, 2), listOf("easy", "medium", "hard").map { TubeTintEngine.configFor(it).second })
        assertEquals(80, t.easyScore(0)); assertEquals(80, t.easyScore(15)); assertEquals(79, t.easyScore(17))
        assertEquals(77, t.easyScore(t.EXAMPLE_MOVES))
        assertEquals(10, t.helpCost)
        assertEquals(t.helpCost, t.easyScore(0) - t.easyScore(0, extraTube = true))
    }

    @Test fun numberSequenceExample() {
        val n = Batch4Tutorials.Numbers
        assertEquals(n.config.numberCount, n.SHOWN.size)
        assertTrue(n.SHOWN.all { it in n.config.numberRange })
        assertEquals(n.SHOWN.size, n.SHOWN.toSet().size)
        assertEquals("3, 8, 12, 15, 19", n.SHOWN.sorted().joinToString(", "))
        assertEquals(5, n.config.numberCount); assertEquals(1..20, n.config.numberRange); assertEquals(6, n.config.timePerNumber)
        assertEquals(50, n.level.timeLimit); assertEquals(4, n.level.livesAllowed)
        assertEquals(169, n.firstTap)
        // The screen adds 2 x timePerNumber seconds per cleared round.
        assertTrue(File(main, "java/com/kreativekoala/riddleverse/AdaptiveNumberSequencePuzzleScreen.kt").readText().contains("timePerNumber * 2"))
    }

    @Test fun signGridExample() {
        val s = Batch4Tutorials.Sign
        assertEquals(1, FutoshikiGenerator.countSolutions(s.N, s.GIVENS, s.H_REL, s.V_REL, 2))
        assertTrue(FutoshikiGenerator.isSolved(s.puzzle, s.SOLUTION))
        for (i in s.GIVENS.indices) if (s.GIVENS[i] != 0) assertEquals(s.GIVENS[i], s.SOLUTION[i])
        assertEquals(listOf(1, 2, 3, 4), s.SOLUTION.take(4))
        assertEquals(listOf(4, 5, 6), s.sizes)
        assertEquals(listOf(60, 100, 150), s.bases)
        assertEquals(30, s.parBonus); assertEquals(15, s.doubleParBonus)
        assertEquals(10, s.mistakeCost); assertEquals(15, s.hintCost)
        assertEquals(90, s.example)
    }

    @Test fun conduitExample() {
        val p = Batch4Tutorials.Pipes
        assertTrue(ConduitEngine.isSolved(p.N, p.SOURCE, p.SOLUTION))
        assertFalse(ConduitEngine.isSolved(p.N, p.SOURCE, p.START))
        assertEquals(1, p.taps(p.ABOVE)); assertEquals(2, p.taps(p.BELOW))
        assertEquals(4, p.puzzle.par)
        // Rotating the board as the tutorial says solves it in par taps.
        val st = ConduitState(p.puzzle)
        p.START.indices.forEach { i -> repeat(p.taps(i)) { st.rotate(i) } }
        assertTrue(st.solved()); assertEquals(p.puzzle.par, st.moves)
        assertEquals(listOf(4, 5, 7), p.sizes)
        assertEquals(3, p.starsAfter(4)); assertEquals(2, p.starsAfter(8)); assertEquals(1, p.starsAfter(9))
        assertEquals(100, p.scoreAfter(4)); assertEquals(st.score(), p.scoreAfter(4))
        assertEquals(8, p.hintCost)
    }

    @Test fun dualCardExample() {
        val d = Batch4Tutorials.Cards
        assertEquals("E4", d.text(d.TOP)); assertEquals("7B", d.text(d.BOTTOM))
        assertTrue(checkAdaptiveAnswer(true, d.TOP, true, d.config))
        assertFalse(checkAdaptiveAnswer(true, d.TOP, false, d.config))
        assertTrue(checkAdaptiveAnswer(false, d.BOTTOM, false, d.config))
        assertFalse(checkAdaptiveAnswer(false, d.BOTTOM, true, d.config))
        assertEquals(10, d.config.totalRounds); assertEquals(2, d.config.complexityLevel)
        assertEquals(50, d.level.timeLimit); assertEquals(4, d.level.livesAllowed)
        assertEquals(148, d.firstAnswer)
    }

    @Test fun realOrAiExample() {
        val r = Batch4Tutorials.RealAi
        assertEquals(listOf(100, 150, 200), r.bases)
        assertEquals(40, r.fastBonusEasy); assertEquals(20, r.reasonBonusEasy)
        assertEquals(140, r.example)
        assertEquals(0, RealOrAiScoring.score("easy", false, 1000L, true))
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class Batch4TutorialRenderTest {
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

    @Test fun tubeTint() = walk("tubetint")
    @Test fun numberSequence() = walk("numbersequence")
    @Test fun signGrid() = walk("signgrid")
    @Test fun conduit() = walk("conduit")
    @Test fun dualCard() = walk("dualcard")
    @Test fun realOrAi() = walk("realorai")

    private fun last(type: String) = stepTutorialFor(type)!!.steps.last().let { context.getString(it.bodyRes, *it.bodyArgs.toTypedArray()) }

    @Test fun bodiesFormatWithTheirArgs() {
        for (type in listOf("tubetint", "numbersequence", "signgrid", "conduit", "dualcard", "realorai")) {
            stepTutorialFor(type)!!.steps.forEach { s ->
                val text = context.getString(s.bodyRes, *s.bodyArgs.toTypedArray())
                assertFalse("$type: unfilled placeholder in $text", Regex("""%\d""").containsMatchIn(text))
            }
        }
        assertTrue(last("tubetint").endsWith("scores 77."))
        assertTrue(last("numbersequence").endsWith("scores 169."))
        assertTrue(last("signgrid").endsWith("scores 90."))
        assertTrue(last("conduit").endsWith("scores 100."))
        assertTrue(last("dualcard").endsWith("scores 148."))
        assertTrue(last("realorai").endsWith("scores 140."))
        val dc = stepTutorialFor("dualcard")!!.steps[1]
        assertTrue(context.getString(dc.bodyRes, *dc.bodyArgs.toTypedArray()).startsWith("E4 on the top card: 4 is even, so tap YES. Next, 7B on the bottom card: B is not a vowel"))
    }
}
