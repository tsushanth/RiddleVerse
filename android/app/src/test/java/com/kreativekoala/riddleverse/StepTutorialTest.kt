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
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** Code Cracker example matches the game's rules. Pure JVM. */
class CodeCrackerTutorialTest {
    private val ex = CodeCrackerTutorialExample

    @Test fun feedbackShownMatchesTheRules() {
        assertEquals(CodeFeedback(1, 2), ex.feedback[0]) // Green exact; Red, Blue misplaced
        assertEquals(CodeFeedback(3, 0), ex.feedback[1]) // only the last peg wrong
        assertEquals(CodeFeedback(4, 0), ex.feedback[2]) // cracked
        assertEquals(ex.secret, ex.guesses.last())
        for ((i, g) in ex.guesses.withIndex()) assertEquals(CodeCrackerRules.feedback(ex.secret, g), ex.feedback[i])
    }

    @Test fun exampleIsALegalGameOnItsLevel() {
        val cfg = ex.level
        assertEquals(cfg.positions, ex.secret.size)
        assertTrue(ex.secret.all { it in 0 until cfg.colors })
        for (g in ex.guesses) {
            assertEquals(cfg.positions, g.size)
            assertTrue(g.all { it in 0 until cfg.colors })
        }
        // No repeats anywhere, so the example also reads right for Easy's rule.
        assertTrue((ex.guesses + listOf(ex.secret)).all { it.size == it.toSet().size })
        assertTrue(ex.triesUsed <= cfg.maxTries)
        assertEquals(ex.easy.positions, cfg.positions)
    }

    @Test fun scoringTextMatchesTheRules() {
        assertEquals(134, ex.score)
        assertEquals(
            CodeCrackerRules.BASE_SCORE + (ex.level.maxTries - ex.triesUsed) * CodeCrackerRules.POINTS_PER_TRY_LEFT, ex.score
        )
        assertEquals(ex.score - CodeCrackerRules.HINT_COST, CodeCrackerRules.score(ex.triesUsed, ex.level.maxTries, 1))
        assertEquals(10, ex.level.maxTries)
        assertEquals(5, ex.hard.positions)
        assertTrue(ex.hard.allowRepeats && CodeCrackerRules.config("medium").allowRepeats && !ex.easy.allowRepeats)
    }
}

/** Crowns example is a real, uniquely solvable board under CrownsState's rules. Pure JVM. */
class CrownsTutorialTest {
    private val ex = CrownsTutorialExample

    @Test fun boardHasExactlyOneSolutionAndItIsTheOneShown() {
        val n = ex.N
        val solutions = ArrayList<List<Int>>()
        fun place(row: Int, cols: IntArray) {
            if (row == n) {
                val s = ex.stateWith(*IntArray(n) { r -> r * n + cols[r] })
                if (s.isSolved()) solutions += cols.toList()
                return
            }
            for (c in 0 until n) { cols[row] = c; place(row + 1, cols) }
        }
        place(0, IntArray(n))
        assertEquals(listOf(ex.solution.toList()), solutions)
        assertTrue(ex.solvedState().isSolved())
        // one crown per region
        assertEquals((0 until n).toSet(), (0 until n).map { ex.regions[it * n + ex.solution[it]] }.toSet())
    }

    @Test fun orangeAreaIsAllInTheTopRow() {
        val orange = ex.regions.indices.filter { ex.regions[it] == 0 }
        assertTrue(orange.isNotEmpty() && orange.all { it / ex.N == 0 })
    }

    @Test fun touchingExampleIsFlagged() {
        val s = ex.stateWith(*ex.touchingCells)
        val bad = s.conflicts()
        assertTrue(ex.touchingCells.all { bad[it] })
        val (a, b) = ex.touchingCells.toList()
        assertTrue("diagonal neighbours", a / ex.N != b / ex.N && a % ex.N != b % ex.N)
        assertEquals(2, s.crownCount())
    }

    @Test fun tapCycleMatchesTheText() {
        val s = CrownsState(ex.puzzle)
        assertEquals(1, s.tap(0)) // X
        assertEquals(2, s.tap(0)) // crown
        assertEquals(0, s.tap(0)) // empty
    }

    @Test fun scoreTextMatchesTheRules() {
        val five = CrownsState(CrownsPuzzle(5, IntArray(25) { (it % 5) }, intArrayOf(0, 2, 4, 1, 3), 1, 0))
        assertEquals(five.score(), ex.scoreExample)
        assertEquals(200, ex.scoreExample)
        assertEquals(3, five.stars())
    }
}

/** Shown once, every entry point uses the same flag, and the wiring stays in place. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class StepTutorialPreferencesTest {
    private lateinit var context: Context

    @get:Rule val compose = createComposeRule()

    @Before fun clear() {
        context = ApplicationProvider.getApplicationContext()
        context.getSharedPreferences("tutorial_prefs", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test fun shownOnceThenNotAgain() {
        for (type in StepTutorialKeys.VERSIONS.keys) {
            val p = TutorialPreferences(context)
            assertTrue(type, p.shouldAutoShowTutorial(type))
            p.markTutorialSeen(type)
            assertFalse(type, p.shouldAutoShowTutorial(type))
            assertFalse(type, TutorialPreferences(context).shouldAutoShowTutorial(type)) // persisted
        }
    }

    @Test fun anOldOneCardSeenFlagDoesNotHideTheNewTutorial() {
        val prefs = context.getSharedPreferences("tutorial_prefs", Context.MODE_PRIVATE)
        prefs.edit().putBoolean("tutorial_seen_codecracker", true).putBoolean("tutorial_seen_crowns", true).commit()
        val p = TutorialPreferences(context)
        assertTrue(p.shouldAutoShowTutorial("codecracker"))
        assertTrue(p.shouldAutoShowTutorial("crowns"))
    }

    @Test fun catalogKeyInAnyCaseSharesTheFlag() {
        val p = TutorialPreferences(context)
        p.markTutorialSeen("CodeCracker")
        assertTrue(p.hasSeenTutorial("codecracker"))
    }

    @Test fun otherGamesKeepTheirOldFlag() {
        val p = TutorialPreferences(context)
        p.markTutorialSeen("cagemath")
        assertTrue(context.getSharedPreferences("tutorial_prefs", Context.MODE_PRIVATE).getBoolean("tutorial_seen_cagemath", false))
        assertTrue(StepTutorialKeys.prefKey("cagemath") == null)
    }

    @Test fun everyStepTutorialIsRegisteredAndReachable() {
        for (type in StepTutorialKeys.VERSIONS.keys) {
            val t = stepTutorialFor(type)
            assertNotNull(type, t)
            assertTrue(type, t!!.steps.size in 3..7)
            assertTrue("$type must count as having a tutorial (auto-show, ? icon)", TutorialRegistry.hasTutorial(type))
            assertTrue(type, TutorialRegistry.dispatchKey(type) in StepTutorialKeys.VERSIONS.keys)
        }
    }

    @Test fun everyEntryPointIsWired() {
        fun src(name: String) = listOf("src/main/java/com/kreativekoala/riddleverse/$name", "android/app/src/main/java/com/kreativekoala/riddleverse/$name")
            .map { File(it) }.first { it.isFile }.readText()
        val whole = src("PuzzleTutorial.kt")
        val start = whole.substring(whole.indexOf("when (TutorialRegistry.dispatchKey(type))"))
        val stepBranch = start.indexOf("in StepTutorialKeys.VERSIONS.keys ->")
        assertTrue("start screen dispatches step tutorials", stepBranch > 0)
        assertTrue("before the word-puzzle card", stepBranch < start.indexOf("in WordPuzzleRegistry.TYPES ->"))
        assertTrue("before the spatial card", stepBranch < start.indexOf("in SpatialPuzzles.TYPES -> {"))
        assertTrue("start screen uses it", "PuzzleTutorial(type)" in src("StartPuzzleScreen.kt"))
        assertTrue("daily", "stepTutorialFor(spec.type)" in src("DailyPuzzleActivity.kt"))
        assertTrue("in-game first open + help", "StepTutorialGate(currentPuzzle.puzzleType" in src("PuzzleScreen.kt"))
        assertTrue("word header ?", "TutorialHelpButton()" in src("WordPuzzleUi.kt"))
        // Spatial header: ONE "?" (from #368) that opens the step tutorial when there is one, else the shell dialog;
        // the shell's own dialog and auto-open are off for step-tutorial games so the tutorial never shows twice.
        val shell = src("SpatialShell.kt")
        assertTrue("spatial header ? routes to the step tutorial", "if (stepHelp != null) stepHelp() else" in shell)
        assertTrue("shell dialog off for step games", "val help = if (stepHelp != null) null else rememberSpatialTutorialContent" in shell)
        assertEquals("one help button in the spatial header", 1, Regex("HelpOutline, contentDescription").findAll(shell).count())
        assertFalse("no second ?", "TutorialHelpButton()" in shell)
    }

    @Test fun gateShowsOnFirstOpenAndSkipMarksSeen() {
        compose.setContent { StepTutorialGate("codecracker") { } }
        compose.onNodeWithText(context.getString(R.string.tut_cc_s1_title)).assertIsDisplayed()
        compose.onNodeWithText(context.getString(R.string.skip_tutorial)).performScrollTo().performClick()
        compose.waitForIdle()
        assertTrue(TutorialPreferences(context).hasSeenTutorial("codecracker"))
    }

    @Test fun codeCrackerWalkThrough() = walk("codecracker")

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
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class CrownsTutorialRenderTest {
    @get:Rule val compose = createComposeRule()

    @Test fun crownsWalkThrough() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val t = stepTutorialFor("crowns")!!
        var completed = false
        compose.setContent { StepTutorialScreen(t, onComplete = { completed = true }, onSkip = {}) }
        repeat(t.steps.size - 1) { i ->
            compose.onNodeWithText(context.getString(t.steps[i].titleRes)).assertIsDisplayed()
            compose.onNodeWithText(context.getString(R.string.next)).performScrollTo().performClick()
            compose.waitForIdle()
        }
        compose.onNodeWithText(context.getString(R.string.got_it_lets_play)).performScrollTo().performClick()
        compose.waitForIdle()
        assertTrue(completed)
    }
}

/** Every step-tutorial string exists in every locale with the same placeholders as English. */
class StepTutorialStringsTest {
    private val res: File = listOf("src/main/res", "android/app/src/main/res").map { File(it) }.first { it.isDirectory }
    private val keyRe = Regex("""<string name="(tut_(?:cc|crowns|math|trivia|story|mc|wg|wl|lb|wh|lk|tr|an|wp|rd|sd|px|cm|tt|ns|sg|cd|dc|ra|ss|cs|bg|sw|mm|pp|uo|sy)_[a-z0-9_]+)">(.*?)</string>""", RegexOption.DOT_MATCHES_ALL)
    private val phRe = Regex("""%(\d+)\$[ds]""")

    private fun read(dir: File): Map<String, String> {
        val f = File(dir, "strings_tutorials.xml")
        if (!f.isFile) return emptyMap()
        return keyRe.findAll(f.readText()).associate { it.groupValues[1] to it.groupValues[2] }
    }

    @Test fun allLocalesTranslatedWithMatchingPlaceholders() {
        val en = read(File(res, "values"))
        assertTrue(en.size >= 25)
        val dirs = res.listFiles()!!.filter { it.isDirectory && it.name.startsWith("values-") && File(it, "strings.xml").isFile }
        assertTrue(dirs.size >= 60)
        val problems = ArrayList<String>()
        for (d in dirs) {
            val loc = read(d)
            for ((k, v) in en) {
                val t = loc[k]
                if (t == null) { problems += "${d.name}: missing $k"; continue }
                val want = phRe.findAll(v).map { it.value }.toSet()
                val got = phRe.findAll(t).map { it.value }.toSet()
                if (want != got) problems += "${d.name}: $k placeholders $got != $want"
                if (Regex("""(?<!\\)'""").containsMatchIn(t)) problems += "${d.name}: $k unescaped apostrophe"
                // Bodies are always formatted (stringResource with args), so a lone % would throw at runtime.
                if ('%' in phRe.replace(t, "").replace("%%", "")) problems += "${d.name}: $k stray %"
            }
        }
        assertTrue(problems.take(40).joinToString("\n"), problems.isEmpty())
    }
}
