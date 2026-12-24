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

/** Batch 5 tutorials: every worked example follows the game's own code. Pure JVM. */
class Batch5TutorialTest {
    private val main: File = listOf("src/main", "android/app/src/main").map { File(it) }.first { it.isDirectory }
    private val types = listOf("symbolswipe", "crateshift", "binarygrid", "safesweep", "memoryprevioussingle", "piecepack")

    @Test fun everyBatch5GameHasAStepTutorialAndOneHelpEntry() {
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
        assertTrue(read("SpatialShell.kt").contains("LocalTutorialHelp.current")) // Crate Shift, Piece Pack
        assertTrue(read("GridPuzzleScreen.kt").contains("tutorialHelp?.invoke()")) // Binary Grid
        assertTrue(read("ClassicPuzzleCommon.kt").contains("TutorialHelpButton()")) // Safe Sweep
        assertTrue(read("UnifiedAdaptiveIntegration.kt").contains("if (host == null)")) // tall Symbol Swipe / Memory Match header
        assertTrue(read("AdaptiveNumberSequencePuzzleScreen.kt").contains("StepOnlyHelpButton()")) // GroupECompactHud (Symbol Swipe)
        assertTrue(read("AdaptiveSymbolSwipePuzzleScreen.kt").contains("GroupECompactHud("))
        assertTrue(read("AdaptiveMathComprisonScreen.kt").contains("StepOnlyHelpButton()")) // BCompactHud (Memory Match)
        assertTrue(read("AdaptivePreviousSinglePuzzleScreen.kt").contains("BCompactHud("))
        // The scores the tutorials quote are the ones the screens use.
        assertTrue(read("AdaptiveSymbolSwipePuzzleScreen.kt").contains("multiplier = symbolSwipeMultiplier(consecutiveCorrect)"))
        assertTrue(read("SafeSweepScreen.kt").contains("SafeSweepRules.winScore(cfg)"))
        assertTrue(read("AdaptivePreviousSinglePuzzleScreen.kt").contains("memorySinglePassScore(correctAnswers.size, simpleConfig)"))
        assertTrue(read("PuzzleScreenWrappers3.kt").contains("hearts = ${Batch5Tutorials.Memory.HEARTS},"))
        assertTrue(read("AdaptivePreviousSinglePuzzleScreen.kt").contains("stringResource(R.string.same)"))
        assertTrue(read("AdaptivePreviousSinglePuzzleScreen.kt").contains("stringResource(R.string.different)"))
    }

    /** Illustrations sit on the white step card: white tiles, outlines or arrows vanish there (seen on the phone in 211). */
    @Test fun illustrationsNeverDrawWhiteOnTheWhiteCard() {
        val dir = File(main, "java/com/kreativekoala/riddleverse/tutorials")
        for (f in listOf("Batch4Tutorials.kt", "Batch5Tutorials.kt")) assertFalse(f, File(dir, f).readText().contains("Color.White"))
    }

    @Test fun symbolSwipeExample() {
        val s = Batch5Tutorials.Swipe
        val cfg = s.levels.map { generateAdaptiveSymbolSwipeConfig(it) }
        assertEquals(listOf(15, 20, 25), cfg.map { it.symbolCount })
        assertEquals(listOf(45, 50, 50), cfg.map { it.totalTime })
        assertEquals(listOf(4, 3, 2), s.levels.map { it.livesAllowed })
        assertEquals(listOf(1, 1, 1, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5), (0..15).map { symbolSwipeMultiplier(it) })
        for (k in s.streaks) assertTrue(symbolSwipeMultiplier(k) > symbolSwipeMultiplier(k - 1))
        assertEquals(139, s.firstEasy)
    }

    @Test fun crateShiftExample() {
        val c = Batch5Tutorials.Crates
        assertEquals(4, c.par)
        val st = c.after(4)
        assertTrue(st.solved()); assertEquals(c.par, st.moves); assertEquals(2, st.pushes)
        assertFalse(c.after(2).solved())
        assertEquals(3, c.starsAfter(4)); assertEquals(2, c.starsAfter(7)); assertEquals(1, c.starsAfter(8))
        assertEquals(100, c.scoreAfter(4)); assertEquals(st.score(), c.scoreAfter(4))
        // Every generated Easy level has the crates the tutorial quotes (the 6-wide one-crate board is the fallback).
        val easy = (1L..12L).map { CrateShiftEngine.generate("easy", it) }
        assertTrue(easy.none { it.w == 6 })
        assertTrue(easy.all { l -> l.boxes.count { it } == c.EASY_CRATES })
    }

    @Test fun binaryGridExample() {
        val b = Batch5Tutorials.Binary
        assertEquals(1, BinairoGenerator.countSolutions(b.PUZZLE, b.N, 2))
        assertTrue(BinairoGenerator.isSolved(b.SOLUTION, b.N))
        for (i in b.PUZZLE.indices) if (b.PUZZLE[i] != 0) assertEquals(b.PUZZLE[i], b.SOLUTION[i])
        assertEquals(BinairoGenerator.configFor("easy")[1], b.PUZZLE.count { it != 0 })
        // Row 2: two 1s side by side (columns 2 and 3), and both outer squares are empty and must be 0.
        val row = b.PUZZLE.copyOfRange(b.PAIR_ROW * b.N, b.PAIR_ROW * b.N + b.N)
        assertEquals(2, row[1]); assertEquals(2, row[2])
        for (i in b.SURE) { assertEquals(0, b.PUZZLE[i]); assertEquals(1, b.SOLUTION[i]) }
        assertEquals(listOf(6, 8, 10), b.sizes)
        assertEquals(listOf(60, 100, 150), b.bases)
        assertEquals(30, b.parBonus); assertEquals(15, b.doubleParBonus)
        assertEquals(10, b.mistakeCost); assertEquals(15, b.hintCost)
        assertEquals(60, b.example)
    }

    @Test fun safeSweepExample() {
        val w = Batch5Tutorials.Sweep
        val g = w.opened()
        assertEquals(SweepStatus.PLAYING, g.status)
        assertEquals(setOf(3, 7, 11), (0 until w.ROWS * w.COLS).filter { !g.isRevealed(it) }.toSet())
        assertEquals(2, g.adjacentMines(w.TWO))
        assertEquals(w.MINES, g.neighbors(w.TWO).filter { !g.isRevealed(it) }.toSet())
        assertEquals(1, g.adjacentMines(w.ONE))
        val done = w.flagged().tap(w.ONE)
        assertTrue(done.isRevealed(w.LAST_SAFE))
        assertEquals(SweepStatus.WON, done.status)
        assertEquals(listOf(1, 2, 3), listOf("easy", "medium", "hard").map { ClassicPuzzles.tierOf(it) })
        assertEquals(listOf(11, 16, 22), w.configs.map { it.mines })
        assertEquals(50, w.base); assertEquals(5, w.perMine)
        assertEquals(listOf(105, 130, 160), w.configs.map { SafeSweepRules.winScore(it) })
    }

    @Test fun memoryMatchExample() {
        val m = Batch5Tutorials.Memory
        assertEquals(1, m.level.index)
        assertEquals(18, m.symbols); assertEquals(17, m.answers)
        assertEquals(105, m.seconds)
        assertEquals(12, m.points)
        assertEquals(11, m.toPass)
        assertTrue(10 * m.points < memorySinglePassScore(m.answers, m.config.simpleConfig))
    }

    @Test fun piecePackExample() {
        val p = Batch5Tutorials.Pieces
        assertEquals("pair-h", PiecePackEngine.SHAPES[p.PAIR].name)
        val s = p.beforeClear()
        assertTrue(s.tryPlace(0, p.ROW, p.COL))
        assertEquals(1, s.linesCleared)
        assertTrue((0 until PiecePackEngine.N).all { s.board[p.ROW * PiecePackEngine.N + it] == 0 })
        assertEquals(12, p.clearScore)
        assertEquals(listOf(10, 40, 90), p.lineBonus)
        assertEquals(listOf(4, 6, 9), p.configs.map { it.targetLines })
        assertEquals(listOf(27, 30, 33), p.configs.map { it.pieceBudget })
        assertEquals(146, p.example)
        assertEquals(3, p.beforeClear().hand.size)
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class Batch5TutorialRenderTest {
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

    @Test fun symbolSwipe() = walk("symbolswipe")
    @Test fun crateShift() = walk("crateshift")
    @Test fun binaryGrid() = walk("binarygrid")
    @Test fun safeSweep() = walk("safesweep")
    @Test fun memoryMatch() = walk("memoryprevioussingle")
    @Test fun piecePack() = walk("piecepack")

    private fun body(type: String, step: Int) = stepTutorialFor(type)!!.steps[step].let { context.getString(it.bodyRes, *it.bodyArgs.toTypedArray()) }

    @Test fun bodiesFormatWithTheirArgs() {
        for (type in listOf("symbolswipe", "crateshift", "binarygrid", "safesweep", "memoryprevioussingle", "piecepack")) {
            stepTutorialFor(type)!!.steps.forEach { s ->
                val text = context.getString(s.bodyRes, *s.bodyArgs.toTypedArray())
                assertFalse("$type: unfilled placeholder in $text", Regex("""%\d""").containsMatchIn(text))
            }
        }
        assertTrue(body("symbolswipe", 3).endsWith("scores 139."))
        assertTrue(body("crateshift", 3).endsWith("scores 100."))
        assertTrue(body("binarygrid", 3).endsWith("scores 60."))
        assertTrue(body("safesweep", 3).startsWith("A cleared board scores 50 plus 5 per mine: 105 on Easy, 130 on Medium and 160 on Hard."))
        assertTrue(body("memoryprevioussingle", 3).endsWith("at least 11 of the 17 answers right to pass."))
        assertTrue(body("piecepack", 3).endsWith("scores 146."))
        assertTrue(body("piecepack", 0).contains("8 by 8 board"))
    }
}
