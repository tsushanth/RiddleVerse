package com.kreativekoala.riddleverse

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Color Shape Matching, Android 210 (owner request): the feedback card says what happened, a wrong answer stays up
 * 2.5 s, answers that followed the ink are flagged (ink_trap), the tutorial teaches the real rule, and the screen
 * keeps YES/NO on screen on short windows.
 */
class ColorShapeMatchFeedbackTest {

    private fun challenge(word: String, ink: Color, shape: Color, match: Boolean) =
        ColorShapeChallenge(shape, ShapeType.CIRCLE, word, ink, match)

    @Test fun rightAnswerIsCorrectAndNoTrap() {
        val a = ColorMatchAnswer.of(challenge("BLUE", Color.Red, Color.Blue, true), saidYes = true)
        assertTrue(a.correct); assertFalse(a.inkTrap)
        assertEquals("BLUE", a.word); assertEquals("BLUE", a.shapeColorName); assertTrue(a.rightAnswerYes)
    }

    @Test fun inkMatchesShapeButWordDoesNotIsATrapWhenAnsweredYes() {
        // word GREEN in red ink on a red shape: answer NO. Saying YES follows the ink.
        val c = challenge("GREEN", Color.Red, Color.Red, false)
        val a = ColorMatchAnswer.of(c, saidYes = true)
        assertFalse(a.correct); assertTrue(a.inkTrap); assertFalse(a.rightAnswerYes)
        assertEquals("GREEN", a.word); assertEquals("RED", a.shapeColorName)
    }

    @Test fun wordMatchesButInkDoesNotIsATrapWhenAnsweredNo() {
        // word BLUE in red ink on a blue shape: answer YES. Saying NO follows the ink.
        val a = ColorMatchAnswer.of(challenge("BLUE", Color.Red, Color.Blue, true), saidYes = false)
        assertFalse(a.correct); assertTrue(a.inkTrap)
    }

    @Test fun wrongAnswerNotCausedByInkIsNotATrap() {
        // word GREEN in yellow ink on a red shape: neither word nor ink matches; YES is wrong but not an ink trap.
        val a = ColorMatchAnswer.of(challenge("GREEN", Color.Yellow, Color.Red, false), saidYes = true)
        assertFalse(a.correct); assertFalse(a.inkTrap)
        // word RED in red ink on a red shape: both match; NO is wrong but not an ink trap.
        val b = ColorMatchAnswer.of(challenge("RED", Color.Red, Color.Red, true), saidYes = false)
        assertFalse(b.correct); assertFalse(b.inkTrap)
    }

    @Test fun wrongAnswersStayUpLonger() {
        assertEquals(1500L, colorMatchFeedbackMs(true))
        assertEquals(2500L, colorMatchFeedbackMs(false))
    }

    @Test fun shapeBoxShrinksOnShortWindows() {
        assertEquals(200f, colorMatchShapeBoxDp(900f), 0.01f)
        assertTrue(colorMatchShapeBoxDp(420f) < 200f)   // split screen
        assertEquals(96f, colorMatchShapeBoxDp(200f), 0.01f)
    }

    @Test fun inkTrapReasonIsAFixedCode() {
        assertNull(colorMatchInkTrapReason(0))
        assertEquals("ink_trap_1", colorMatchInkTrapReason(1))
        assertEquals("ink_trap_99", colorMatchInkTrapReason(250))
        for (n in 1..120) assertTrue(PuzzleEventsClient.isFinishReason(colorMatchInkTrapReason(n)))
        assertFalse(PuzzleEventsClient.isFinishReason("ink_trap_0"))
        assertFalse(PuzzleEventsClient.isFinishReason("ink_trap_100"))
        assertFalse(PuzzleEventsClient.isFinishReason("ink_trap_x"))
    }

    @Test fun inkTrapRidesOnCompleteAndFailOnly() {
        val sent = mutableListOf<String>()
        val c = PuzzleEventsClient("inst-1", "1.2.3", send = { b, _ -> sent += b; 202 }, clock = { 1L })
        c.enqueue(PuzzleEvent("fail", "colormatching", "Easy", "s1", ts = 1L, mistakes = 3, errorMessage = "ink_trap_2"))
        c.enqueue(PuzzleEvent("complete", "colormatching", "Easy", "s2", ts = 1L, mistakes = 1, errorMessage = "ink_trap_1"))
        c.enqueue(PuzzleEvent("start", "colormatching", "Easy", "s3", ts = 1L, errorMessage = "ink_trap_1"))
        c.flush()
        val b = sent.single()
        assertTrue(b, b.contains(""""mistakes":3,"errorMessage":"ink_trap_2""""))
        assertTrue(b, b.contains(""""mistakes":1,"errorMessage":"ink_trap_1""""))
        assertEquals(b, 2, Regex("errorMessage").findAll(b).count())
    }

    private fun src(path: String) = listOf(File("src/main/$path"), File("app/src/main/$path")).first { it.exists() }.readText()

    @Test fun screenUsesTheRealRuleAndPinsTheAnswerRow() {
        val s = src("java/com/kreativekoala/riddleverse/AdaptiveColorShapeMatchingPuzzleScreen.kt")
        assertTrue(s.contains("R.string.csm_question")); assertTrue(s.contains("R.string.csm_reminder"))
        assertTrue(s.contains("R.string.csm_wrong_explain")); assertTrue(s.contains("R.string.csm_ink_hint"))
        assertTrue(s.contains("verticalScroll(rememberScrollState())"))
        assertFalse("the empty feedback card is gone", s.contains("feedbackMessage by remember"))
        assertFalse(s.contains("delay(1500L)"))
        val t = src("java/com/kreativekoala/riddleverse/tutorials/SimpleTutorialScreen.kt")
        assertFalse(t.contains("both must match"))
        assertTrue(t.contains("R.string.csm_tutorial_yes")); assertTrue(t.contains("R.string.csm_tutorial_no"))
    }

    @Test fun everyLocaleHasTheStrings() {
        val res = listOf(File("src/main/res"), File("app/src/main/res")).first { it.exists() }
        val en = Regex("<string name=\"(csm_[a-z_]+)\"").findAll(File(res, "values/strings_color_match.xml").readText()).map { it.groupValues[1] }.toSet()
        assertEquals(9, en.size)
        val locales = res.listFiles()!!.filter { File(it, "strings_word_rules.xml").exists() && it.name != "values" }
        assertTrue(locales.size >= 60)
        for (dir in locales) {
            val f = File(dir, "strings_color_match.xml")
            assertTrue("${dir.name} lacks strings_color_match.xml", f.exists())
            val names = Regex("<string name=\"(csm_[a-z_]+)\"").findAll(f.readText()).map { it.groupValues[1] }.toSet()
            assertEquals(dir.name, en, names)
        }
    }
}
