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

/** Batch 6 tutorials (Unique Object, Symmetry): every worked example follows the game's own code. Pure JVM. */
class Batch6TutorialTest {
    private val main: File = listOf("src/main", "android/app/src/main").map { File(it) }.first { it.isDirectory }
    private val types = listOf("uniqueobject", "symmetry")

    @Test fun uniqueObjectTextCallsTheQuarterRoundShapeAQuarterCircleInEveryLocale() {
        val res = File(main, "res")
        val files = res.listFiles()!!.filter { it.name.startsWith("values") }.map { File(it, "strings_tutorials.xml") }.filter { it.isFile }
        assertEquals(68, files.size)
        val en = Regex("<string name=\"tut_uo_s2_body\">(.*?)</string>").find(File(res, "values/strings_tutorials.xml").readText())!!.groupValues[1]
        assertTrue(en, en.contains("quarter circle") && !en.contains("triangle", ignoreCase = true))
        // Every locale's step 2 was changed with the English one (none may still be the old triangle text).
        val triangle = listOf("triang", "Dreieck", "driehoek", "trekant", "triangel", "трикут", "треуголь", "трохвуголь", "三角", "삼각", "segitiga", "segi tiga", "üçgen", "üçbucaq", "trójkąt", "trojúhel", "trojuhol", "trikotnik", "trokut", "троуг", "trougl", "τρίγων", "kolmi", "kolmnur", "háromszög", "triunghi", "trijstūr", "trikamp", "მკუთხ", "եռանկյուն", "ত্রিভুজ", "त्रिकोण", "ત્રિકોણ", "ਤਿਕੋਣ", "ತ್ರಿಕೋನ", "ത്രികോണ", "முக்கோண", "త్రిభుజ", "ත්‍රිකෝණ", "สามเหลี่ยม", "tatsulok", "pembetatu", "مثلث", "تکون", "משולש", "трикотник", "триаголн", "триъгълн", "үшбұрыш", "гурвалжин", "þríhyrn", "trekënd", "tam giác")
        for (f in files) {
            val body = Regex("<string name=\"tut_uo_s2_body\">(.*?)</string>").find(f.readText())!!.groupValues[1]
            triangle.forEach { assertFalse("${f.parentFile.name}: $body", body.contains(it, ignoreCase = true)) }
        }
    }

    @Test fun everyBatch6GameHasAStepTutorialAndOneHelpEntry() {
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
        // The catalog cards pass these keys.
        assertEquals("uniqueobject", TutorialRegistry.dispatchKey("Unique Object"))
    }

    /** Letter Balloons was on the batch 6 list but already has its step tutorial (batch 2): one, not two. */
    @Test fun letterBalloonsKeepsItsBatch2Tutorial() {
        val t = stepTutorialFor(WordPuzzleRegistry.LETTER_BALLOONS)!!
        assertEquals(R.string.tut_lb_s1_title, t.steps.first().titleRes)
        val src = File(main, "java/com/kreativekoala/riddleverse/tutorials/Batch6Tutorials.kt").readText()
        assertFalse(src.contains("LETTER_BALLOONS ->"))
    }

    @Test fun gameHeadersShowTheStepTutorialHelp() {
        val src = File(main, "java/com/kreativekoala/riddleverse")
        fun read(f: String) = File(src, f).readText()
        val unique = read("AdaptiveUniqueObjectPuzzleScreen.kt")
        val sym = read("AdaptiveSymmetryPuzzleScreen.kt")
        assertTrue(unique.contains("GroupECompactHud(")) // has StepOnlyHelpButton (batch 5)
        assertTrue(read("AdaptiveNumberSequencePuzzleScreen.kt").contains("StepOnlyHelpButton()"))
        assertTrue(unique.contains("AdaptiveUnifiedHeader(") && sym.contains("AdaptiveUnifiedHeader("))
        assertTrue(read("UnifiedAdaptiveIntegration.kt").contains("if (host == null)"))
        assertTrue(sym.contains("GameCompactHud("))
        assertTrue(read("SymmetryPuzzleScreen.kt").contains("StepOnlyHelpButton() // step tutorial \"?\" (Symmetry)"))
        // The levels and scores the tutorials quote are the ones the screens use.
        assertTrue(unique.contains("difficultyManager.selectStartLevel(\"uniqueObject\", initialDifficulty)"))
        assertTrue(unique.contains("generateAdaptiveUniqueObjectPuzzle(currentDifficultyLevel)"))
        assertTrue(unique.contains("challengeComplexity = puzzleData.objects.size"))
        assertTrue(unique.contains("challengesCompleted = attempts"))
        assertTrue(unique.contains("UniqueObjectRound.start(uniqueObjectCorrectIndex(puzzleData.objects), currentHearts)"))
        assertTrue(unique.contains("val totalTimeSeconds = currentDifficultyLevel.timeLimit"))
        assertTrue(sym.contains("difficultyManager.selectStartLevel(\"symmetry\", initialDifficulty)"))
        assertTrue(sym.contains("challengeComplexity = puzzleData.gridSize"))
        assertTrue(sym.contains("challengesCompleted = gamesPlayedThisSession + 1"))
        assertTrue(sym.contains("checkSymmetryPattern(puzzleData.correctRightPattern, userRightPattern)"))
        assertTrue(sym.contains("selectedCells == requiredCells && requiredCells > 0"))
        assertTrue(sym.contains("currentHearts = maxOf(0, currentHearts - 1)"))
    }

    /** Illustrations sit on the white step card: white tiles, outlines or arrows vanish there. */
    @Test fun illustrationsNeverDrawWhiteOnTheWhiteCard() {
        val f = File(main, "java/com/kreativekoala/riddleverse/tutorials/Batch6Tutorials.kt").readText()
        assertFalse(f.contains("Color.White"))
        assertFalse(f.contains("MaterialTheme")) // the card is white in dark theme too: no theme colours
    }

    @Test fun uniqueObjectExample() {
        val o = Batch6Tutorials.Odd
        assertEquals("Easy", o.level.name)
        assertEquals(9, o.objects)
        assertEquals(50, o.seconds)
        assertEquals(4, o.hearts)
        // The example board looks like an Easy board: same size, shapes and colours in range, one object with no twin.
        assertEquals(o.objects, o.BOARD.size)
        assertTrue(o.BOARD.all { it.shape < o.shapeNames.size && it.color < o.colorNames.size })
        assertEquals(5, o.ODD)
        // The game's "triangle" key is drawn as a quarter circle (one big rounded corner), so the text says quarter circle.
        assertEquals("triangle", o.shapeNames[o.BOARD[o.ODD].shape.toString()])
        assertEquals("blue", o.colorNames[o.BOARD[o.ODD].color.toString()])
        assertTrue(o.BOARD.indices.any { it != o.ODD && o.BOARD[it].shape == o.BOARD[o.ODD].shape })
        assertTrue(o.BOARD.indices.any { it != o.ODD && o.BOARD[it].color == o.BOARD[o.ODD].color })
        o.BOARD.forEachIndexed { i, b -> if (i != o.ODD) assertTrue(o.BOARD.count { it == b } >= 2) }
        // Every generated board has exactly one object with no twin (what step 1 says).
        repeat(30) {
            val objs = generateAdaptiveUniqueObjectPuzzle(o.level).objects
            assertEquals(1, objs.groupBy { it }.values.count { it.size == 1 })
        }
        // Wrong pick: a heart, the object marked, the board stays. Then the right pick solves it.
        val miss = o.afterMiss()
        assertEquals(o.hearts - 1, miss.heartsLeft)
        assertEquals(UniqueObjectRound.Mark.WRONG, miss.markFor(o.DECOY))
        assertFalse(miss.isOver)
        // The clock: a heart, the board stays.
        val late = o.start().timeUp().first
        assertEquals(o.hearts - 1, late.heartsLeft); assertFalse(late.isOver)
        assertEquals(UniqueObjectRound.Outcome.SOLVED, o.solved().outcome)
        assertEquals(UniqueObjectRound.Mark.CORRECT, o.solved().markFor(o.ODD))
        // Last heart: the round ends and the answer is shown.
        var r = UniqueObjectRound.start(o.ODD, 1)
        r = r.pick(o.DECOY).first
        assertEquals(UniqueObjectRound.Outcome.OUT_OF_HEARTS, r.outcome)
        assertEquals(UniqueObjectRound.Mark.CORRECT, r.markFor(o.ODD))
        assertEquals(205, o.firstTap)
        assertEquals(199, o.afterOneMiss)
        assertTrue(o.firstTap > o.score(o.seconds, 1)) // fast finds score more
    }

    @Test fun symmetryExample() {
        val s = Batch6Tutorials.Sym
        assertEquals("Easy", s.level.name)
        assertEquals(s.N, s.grid)
        assertEquals(35, s.seconds)
        assertEquals(4, s.hearts)
        // Easy: copies hold 3 filled squares and mirrors 2, and mirrors only ever flip left to right.
        repeat(60) {
            val p = generateAdaptiveSymmetryPuzzle(s.level)
            assertTrue(p.mirrorType, p.mirrorType in setOf("none", "horizontal"))
            val filled = s.filled(p.leftPattern)
            assertEquals(if (p.isMirror) s.filled(s.MIRROR_LEFT) else s.filled(s.COPY), filled)
        }
        assertTrue(checkSymmetryPattern(s.COPY, s.COPY))
        assertFalse(checkSymmetryPattern(s.COPY, s.COPY_PARTIAL))
        assertEquals(s.filled(s.COPY) - 1, s.filled(s.COPY_PARTIAL))
        assertEquals(s.pattern(2, 5), s.MIRROR_RIGHT) // flipped left to right
        assertEquals(124, s.example)
        assertTrue(s.example > s.score(s.seconds)) // fast answers score more
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class Batch6TutorialRenderTest {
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

    @Test fun uniqueObject() = walk("uniqueobject")
    @Test fun symmetry() = walk("symmetry")

    private fun body(type: String, step: Int) = stepTutorialFor(type)!!.steps[step].let { context.getString(it.bodyRes, *it.bodyArgs.toTypedArray()) }

    @Test fun bodiesFormatWithTheirArgs() {
        for (type in listOf("uniqueobject", "symmetry")) {
            stepTutorialFor(type)!!.steps.forEach { s ->
                val text = context.getString(s.bodyRes, *s.bodyArgs.toTypedArray())
                assertFalse("$type: unfilled placeholder in $text", Regex("""%\d""").containsMatchIn(text))
            }
        }
        assertTrue(body("uniqueobject", 2).startsWith("Each board has 9 objects, 50 seconds on the clock and 4 hearts."))
        assertTrue(body("uniqueobject", 3).endsWith("in 10 seconds for 205 points; after one wrong tap, the same find scores 199."))
        assertTrue(body("symmetry", 2).contains("A round is a 3 by 3 grid with 35 seconds, and you have 4 hearts."))
        assertTrue(body("symmetry", 3).endsWith("in 10 seconds in your first round scores 124."))
    }
}
