package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** Batch 3 tutorials: every worked example follows the game's own code and data. Pure JVM. */
class Batch3TutorialTest {
    private val main: File = listOf("src/main", "android/app/src/main").map { File(it) }.first { it.isDirectory }
    private val types = listOf("anagram", "wordprefix", "riddles", "sudoku", "pixellogic", "colormatching")

    @Test fun everyBatch3GameHasAStepTutorialAndOneHelpEntry() {
        for (t in types) {
            assertTrue(t, StepTutorialKeys.has(t))
            assertEquals(t, TutorialRegistry.dispatchKey(t))
            assertTrue(t, TutorialRegistry.hasTutorial(t))
            assertEquals(4, stepTutorialFor(t)!!.steps.size)
            assertEquals("tutorial_seen_${t}_v2", StepTutorialKeys.prefKey(t))
            // STEP_HEADER: no floating corner "?" and no rules dialog; the game's own header shows the step tutorial's "?".
            assertEquals(t, PuzzleHelp.Entry.STEP_HEADER, PuzzleHelp.entry(t))
            assertFalse(t, WordRules.has(t))
        }
    }

    @Test fun gameHeadersShowTheStepTutorialHelp() {
        val src = File(main, "java/com/kreativekoala/riddleverse")
        fun read(f: String) = File(src, f).readText()
        assertTrue(read("JumbleInputScreen.kt").contains("TutorialHelpButton()"))
        assertTrue(read("WordPrefixPuzzleScreen.kt").contains("TutorialHelpButton()"))
        assertTrue(read("WordPuzzleUi.kt").contains("TutorialHelpButton()")) // Riddles' header
        assertTrue(read("GridPuzzleScreen.kt").contains("tutorialHelp?.invoke()")) // Sudoku's rules button
        assertTrue(read("SpatialShell.kt").contains("LocalTutorialHelp.current")) // Pixel Logic
        // Color Shape Match uses AdaptiveUnifiedHeader, whose "?" falls back to the step tutorial's help.
        assertTrue(read("UnifiedAdaptiveIntegration.kt").contains("if (host == null)"))
        assertTrue(read("PuzzleScreen.kt").contains("isStarter = StarterPuzzle.isStarter(currentPuzzle)"))
    }

    @Test fun oldVideoKeysStillResolve() {
        AiSolveVideos.setForTest(mapOf("jumbleinput" to "https://youtu.be/j", "colorshapematching" to "https://youtu.be/c"))
        assertEquals("https://youtu.be/j", AiSolveVideos.urlFor("anagram"))
        assertEquals("https://youtu.be/c", AiSolveVideos.urlFor("colormatching"))
        AiSolveVideos.setForTest(emptyMap())
    }

    @Test fun anagramExample() {
        val a = Batch3Tutorials.Anagram
        val starters = File(main, "res/values/arrays_anagram_starter.xml").readText()
        assertTrue(starters.contains("<item>${a.WORD}|${a.CLUE}</item>"))
        assertEquals(a.WORD.toList().sorted(), a.LETTERS.toList().sorted())
        assertTrue(a.LETTERS != a.WORD)
        assertEquals(60, a.SECONDS)
        assertTrue(File(main, "java/com/kreativekoala/riddleverse/PuzzleScreenWrappers5.kt").readText().contains("timerSeconds = ${a.SECONDS}"))
        assertEquals(listOf(50, 100, 150, 200), a.bases)
        assertEquals(10, a.fastest); assertEquals(30, a.fastBonusEasy); assertEquals(3, a.streakStart)
        assertEquals(80, a.score)
    }

    @Test fun wordPrefixExample() {
        val p = Batch3Tutorials.Prefix
        assertEquals(p.WORD, p.PREFIX + p.TYPED)
        assertTrue(p.RARE_WORD.startsWith(p.PREFIX))
        assertEquals(14, p.wordScore)
        assertEquals(27, p.rareScore) // 21 + 30% for an uncommon word
        assertEquals(listOf(50, 75, 100), p.bonuses)
        assertEquals(1.5f, WordPrefixScoring.streakMultiplier(5)); assertEquals(1.3f, WordPrefixScoring.streakMultiplier(4))
        assertEquals(1.0f, WordPrefixScoring.streakMultiplier(1))
        assertEquals(25, WordPrefixScoring.DISCOVERY_BONUS); assertEquals(3, WordPrefixScoring.WRONG_PER_HEART)
        assertTrue(File(main, "java/com/kreativekoala/riddleverse/PuzzleScreenWrappers3.kt").readText().contains("hearts = ${p.HEARTS}"))
    }

    @Test fun riddleExample() {
        val r = Batch3Tutorials.Riddle
        val bank = RiddleBank.parse(File(main, "assets/${RiddleBank.ASSET}").readText())
        val e = bank.first { it.id == r.ID }
        assertEquals(RiddleTier.EASY, e.tier)
        assertEquals(r.QUESTION, e.question); assertEquals(r.ANSWER, e.answer); assertEquals(r.FIRST_HINT, e.hints[0])
        assertEquals(r.HINTS, e.hints.size)
        assertTrue(RiddleMatcher.isCorrect(r.LOOSE_GUESS, e))
        assertTrue(RiddleMatcher.isCorrect("a clock", e))
        assertFalse(RiddleMatcher.isCorrect("candle", e))
        assertEquals(2, r.stars); assertEquals(20, r.score); assertEquals(10, r.perStar)
        assertEquals(5, r.mediumExtra); assertEquals(10, r.hardExtra); assertEquals(1, r.minStars)
        assertEquals(0, RiddlePack.points(RiddleTier.EASY, 0, solved = false))
    }

    @Test fun sudokuExample() {
        val s = Batch3Tutorials.Sudoku
        val cfg = SudokuGenerator.configFor("easy")
        assertEquals(s.N, cfg[0]); assertEquals(cfg[3], s.PUZZLE.count { it != 0 })
        assertEquals(1, SudokuGenerator.countSolutions(s.PUZZLE.copyOf(), s.N, 2, 2, 2))
        for (i in s.PUZZLE.indices) if (s.PUZZLE[i] != 0) assertEquals(s.PUZZLE[i], s.SOLUTION[i])
        // The sure square: its row's and column's digits leave only one.
        val r = s.SURE_CELL / s.N; val c = s.SURE_CELL % s.N
        assertEquals(0, s.PUZZLE[s.SURE_CELL])
        val row = (0 until s.N).map { s.PUZZLE[r * s.N + it] }.filter { it != 0 }
        val col = (0 until s.N).map { s.PUZZLE[it * s.N + c] }.filter { it != 0 }
        assertEquals(s.ROW_HAS.toSet(), row.toSet())
        assertTrue(s.COLUMN_HAS in col)
        assertEquals(listOf(s.sureDigit), (1..s.N).filter { it !in row && it !in col })
        assertEquals(2, s.sureDigit)
        assertEquals(listOf(4, 6, 9), s.sizes)
        assertEquals(listOf(60, 100, 150), s.bases)
        assertEquals(30, s.parBonus); assertEquals(15, s.doubleParBonus)
        assertEquals(10, s.mistakeCost); assertEquals(15, s.hintCost)
        assertEquals(80, s.example)
        assertEquals(3, GridPlayState.MAX_LIVES); assertEquals(3, GridPlayState.MAX_HINTS)
    }

    @Test fun pixelLogicExample() {
        val p = Batch3Tutorials.Pixel
        val puzzle = p.puzzle
        assertTrue(NonogramEngine.solvableByLogic(puzzle))
        assertEquals(1, NonogramEngine.countSolutions(p.N, puzzle.rowClues, puzzle.colClues))
        assertTrue(puzzle.rowClues[p.FULL_ROW].contentEquals(intArrayOf(p.N)))
        assertEquals("3 1", p.middleClue); assertEquals(p.N, p.middleNeeds)
        // A line whose runs plus gaps fill it exactly is fixed by line logic alone.
        val line = NonogramEngine.solveLine(puzzle.colClues[p.MIDDLE_COLUMN], IntArray(p.N) { -1 })!!
        assertTrue(line.contentEquals(intArrayOf(1, 1, 1, 0, 1)))
        assertEquals(listOf(5, 10, 15), p.sizes)
        assertEquals(listOf(60, 100, 150), p.sizes.map { p.score(it, 0) })
        assertEquals(45, p.score(5, 1))
        // The score matches a generated Easy board's.
        val real = NonogramState(NonogramEngine.generate("easy", 7L)).also { it.hint() }
        assertEquals(p.score(5, 1), real.score())
    }

    @Test fun colorMatchExample() {
        val c = Batch3Tutorials.ColorMatch
        assertEquals(10, c.easy.targetCount); assertEquals(50, c.easy.timeLimit); assertEquals(4, c.easy.livesAllowed)
        assertEquals(12, c.medium.targetCount); assertEquals(40, c.medium.timeLimit); assertEquals(3, c.medium.livesAllowed)
        // The number of shapes a game asks equals the level's challenge count.
        assertEquals(c.easy.targetCount, generateAdaptiveColorShapeConfig(c.easy).totalChallenges)
        assertEquals(c.medium.targetCount, generateAdaptiveColorShapeConfig(c.medium).totalChallenges)
        assertEquals(151, c.firstAnswerEasy)
        // The step 2 and 3 examples (csm_tutorial_yes / csm_tutorial_no) answer as the game would.
        val yes = ColorShapeChallenge(shapeColor = androidx.compose.ui.graphics.Color.Blue, shapeType = ShapeType.CIRCLE, colorNameText = "BLUE",
            colorNameFontColor = androidx.compose.ui.graphics.Color.Red, isCorrectMatch = true)
        assertTrue(isColorMatchAnswerRight(yes, saidYes = true))
        val no = ColorShapeChallenge(shapeColor = androidx.compose.ui.graphics.Color.Red, shapeType = ShapeType.CIRCLE, colorNameText = "GREEN",
            colorNameFontColor = androidx.compose.ui.graphics.Color.Red, isCorrectMatch = false)
        assertTrue(isColorMatchAnswerRight(no, saidYes = false))
        assertTrue(ColorMatchAnswer.of(no, saidYes = true).inkTrap)
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class Batch3TutorialRenderTest {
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

    @Test fun anagram() = walk("anagram")
    @Test fun wordPrefix() = walk("wordprefix")
    @Test fun riddles() = walk("riddles")
    @Test fun sudoku() = walk("sudoku")
    @Test fun pixelLogic() = walk("pixellogic")
    @Test fun colorMatch() = walk("colormatching")

    @Test fun bodiesFormatWithTheirArgs() {
        for (type in listOf("anagram", "wordprefix", "riddles", "sudoku", "pixellogic", "colormatching")) {
            stepTutorialFor(type)!!.steps.forEach { s ->
                val text = context.getString(s.bodyRes, *s.bodyArgs.toTypedArray())
                assertFalse("$type: unfilled placeholder in $text", Regex("""%\d""").containsMatchIn(text))
            }
        }
        val sd = stepTutorialFor("sudoku")!!.steps.last()
        assertTrue(context.getString(sd.bodyRes, *sd.bodyArgs.toTypedArray()).endsWith("scores 80."))
        val an = stepTutorialFor("anagram")!!.steps.last()
        assertTrue(context.getString(an.bodyRes, *an.bodyArgs.toTypedArray()).contains("HOUSE, solved on Easy in 8 seconds, scores 80."))
    }

    @Test fun starterSudokuSkipsTheAutomaticTutorial() {
        context.getSharedPreferences("tutorial_prefs", Context.MODE_PRIVATE).edit().clear().commit()
        compose.setContent {
            StepTutorialGate("sudoku", isStarter = true) { androidx.compose.material3.Text("BOARD") }
        }
        compose.onNodeWithText("BOARD").assertIsDisplayed()
        assertFalse(TutorialPreferences(context).hasSeenTutorial("sudoku"))
        assertNotNull(stepTutorialFor("sudoku"))
    }

    @Test fun ordinarySudokuShowsTheTutorialFirst() {
        context.getSharedPreferences("tutorial_prefs", Context.MODE_PRIVATE).edit().clear().commit()
        compose.setContent {
            StepTutorialGate("sudoku") { androidx.compose.material3.Text("BOARD") }
        }
        compose.onNodeWithText(context.getString(R.string.tut_sd_s1_title)).assertIsDisplayed()
        compose.onNodeWithText("BOARD").assertDoesNotExist()
    }
}
