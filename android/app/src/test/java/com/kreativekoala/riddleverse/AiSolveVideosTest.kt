package com.kreativekoala.riddleverse

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/** Android 210: "Watch AI solve it" links and the easy first anagram. */
class AiSolveVideosTest {

    @After fun reset() = AiSolveVideos.setForTest(emptyMap())

    @Test fun onlyHttpsYoutubeLinksAreAllowed() {
        assertTrue(AiSolveVideos.isAllowed("https://www.youtube.com/watch?v=abc123"))
        assertTrue(AiSolveVideos.isAllowed("https://youtu.be/abc123"))
        assertTrue(AiSolveVideos.isAllowed("https://youtube.com/shorts/abc123"))
        assertTrue(AiSolveVideos.isAllowed("https://m.youtube.com/watch?v=abc123"))
        assertFalse(AiSolveVideos.isAllowed("http://www.youtube.com/watch?v=abc123"))
        assertFalse(AiSolveVideos.isAllowed("https://www.youtube.com.evil.example/watch?v=1"))
        assertFalse(AiSolveVideos.isAllowed("https://evil.example/?u=https://youtu.be/x"))
        assertFalse(AiSolveVideos.isAllowed("https://user@youtu.be/x"))
        assertFalse(AiSolveVideos.isAllowed("https://youtu.be:8443/x"))
        assertFalse(AiSolveVideos.isAllowed("javascript:alert(1)"))
        assertFalse(AiSolveVideos.isAllowed("intent://youtu.be/x#Intent;end"))
        assertFalse(AiSolveVideos.isAllowed(""))
        assertFalse(AiSolveVideos.isAllowed(null))
    }

    @Test fun parseKeepsAllowedEntriesOnly() {
        val m = AiSolveVideos.parse("""{"Sudoku":"https://youtu.be/s1","trail":"http://youtu.be/t","linkup":"https://vimeo.com/1","x":5}""")
        assertEquals(mapOf("sudoku" to "https://youtu.be/s1"), m)
        assertEquals(emptyMap<String, String>(), AiSolveVideos.parse("not json"))
        assertEquals(emptyMap<String, String>(), AiSolveVideos.parse("{}"))
    }

    @Test fun noUrlMeansNoLink() {
        AiSolveVideos.setForTest(mapOf("jumbleinput" to "https://youtu.be/j", "sudoku" to "https://youtu.be/s"))
        assertEquals("https://youtu.be/s", AiSolveVideos.urlFor("Sudoku"))
        assertEquals("https://youtu.be/j", AiSolveVideos.urlFor("anagram")) // catalog key -> dispatch key
        assertNull(AiSolveVideos.urlFor("trail"))
        assertNull(AiSolveVideos.urlFor(null))
    }

    @Test fun entryIsHelpOnlyWhenReopenedWithTheQuestionMark() {
        assertEquals("help", aiSolveEntry("help"))
        for (s in listOf("start", "daily", "in_game")) assertEquals("tutorial", aiSolveEntry(s))
    }

    @Test fun openedEventKeepsItsEntry() {
        val sent = mutableListOf<String>()
        val c = PuzzleEventsClient("inst-1", "1.2.3", send = { b, _ -> sent += b; 202 }, clock = { 1L })
        c.enqueue(PuzzleEvent("ai_solve_video_opened", "sudoku", null, "s1", ts = 1L, channel = "help"))
        c.flush()
        assertTrue(sent.single(), sent.single().contains(""""type":"ai_solve_video_opened","puzzleType":"sudoku""""))
        assertTrue(sent.single(), sent.single().contains(""""channel":"help""""))
    }

    private fun main(path: String) = listOf(File("src/main/$path"), File("app/src/main/$path")).first { it.exists() }

    /** Every tutorial card in PuzzleTutorial.kt either shows the link itself or is listed as interactive. */
    @Test fun interactiveListMatchesPuzzleTutorial() {
        val javaDir = main("java/com/kreativekoala/riddleverse")
        val sources = javaDir.walkTopDown().filter { it.extension == "kt" }.associate { it.name to it.readText() }
        val pt = sources.getValue("PuzzleTutorial.kt")
        fun body(fn: String): String? {
            for (s in sources.values) {
                val i = s.indexOf("fun $fn(")
                if (i >= 0) { val end = s.indexOf("\n}\n", i); return s.substring(i, if (end < 0) s.length else end) }
            }
            return null
        }
        val interactive = mutableSetOf<String>()
        val branch = Regex("""\n\s+((?:"[^"]+"\s*,?\s*)+)->\s*\{(.*?)\n {8}\}""", RegexOption.DOT_MATCHES_ALL)
        for (m in branch.findAll(pt)) {
            val keys = Regex("\"([^\"]+)\"").findAll(m.groupValues[1]).map { it.groupValues[1] }.toList()
            val fns = Regex("""\b([A-Z]\w*TutorialScreen)\(""").findAll(m.groupValues[2]).map { it.groupValues[1] }.toList()
            val plain = fns.all { fn -> body(fn)?.let { it.contains("SimpleTutorialScreen(") || it.contains("StepTutorialScreen(") } ?: false }
            if (fns.isNotEmpty() && !plain) interactive += keys.filter { Regex("^[a-z]+$").matches(it) }
        }
        assertEquals(interactive, PuzzleTutorialLayout.INTERACTIVE)
        for (k in PuzzleTutorialLayout.INTERACTIVE) {
            assertEquals("$k: the in-play play button lives next to the floating ?", PuzzleHelp.Entry.FLOATING, PuzzleHelp.entry(k))
        }
    }

    @Test fun linkIsRenderedAtEveryTutorialSurface() {
        val d = "java/com/kreativekoala/riddleverse"
        assertTrue(main("$d/tutorials/SimpleTutorialScreen.kt").readText().contains("LocalAiSolve.current"))
        val step = main("$d/tutorials/StepTutorial.kt").readText()
        assertTrue(step.contains("LocalAiSolve.current")); assertEquals(4, Regex("LocalAiSolve provides").findAll(step).count()) // step first open, step help, word rules, PuzzleHelpGate
        assertTrue(step.contains("openAiSolveVideo(context, type, \"help\", video)"))
        for (f in listOf("StartPuzzleScreen.kt", "DailyPuzzleActivity.kt", "SpatialShell.kt")) {
            assertTrue(f, main("$d/$f").readText().contains("LocalAiSolve provides"))
        }
        assertTrue(main("$d/GridPuzzleScreen.kt").readText().contains("WatchAiSolveLink("))
    }

    @Test fun starterWordsAreShortAndScrambled() {
        val res = listOf(File("src/main/res"), File("app/src/main/res")).first { it.exists() }
        val xml = File(res, "values/arrays_anagram_starter.xml").readText()
        val items = Regex("<item>([^<]+)</item>").findAll(xml).map { it.groupValues[1] }.toList().toTypedArray()
        val words = AnagramStarter.parse(items)
        assertEquals(items.size, words.size)
        assertTrue(words.size >= 8)
        for (w in words) {
            assertTrue(w.word, w.word.length in 4..5)
            repeat(50) { seed ->
                val s = AnagramStarter.scramble(w.word, Random(seed))
                assertEquals(w.word.toList().sorted(), s.toList().sorted())
                assertFalse("${w.word} -> $s", s.equals(w.word, ignoreCase = true))
            }
        }
        assertEquals(emptyList<AnagramStarter.Word>(), AnagramStarter.parse(arrayOf("TOOLONGWORD|x", "AB|y", "CAKE|", "no pipe")))
    }

    @Test fun jumbleWrapperUsesTheStarterOnce() {
        val w = main("java/com/kreativekoala/riddleverse/PuzzleScreenWrappers5.kt").readText()
        assertTrue(w.contains("FirstGames.anagramStarterPending()"))
        assertTrue(w.contains("FirstGames.markAnagramStarterShown()"))
        assertTrue(w.contains("answer.equals(answerWord, ignoreCase = true)"))
    }
}
