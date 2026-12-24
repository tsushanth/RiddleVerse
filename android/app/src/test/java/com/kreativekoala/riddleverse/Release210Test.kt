package com.kreativekoala.riddleverse

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** Android 210: easy daily, easier first games, and the new telemetry fields. */
class Release210Test {
    private var now = 1_000_000L
    private val sent = mutableListOf<String>()
    private fun client() = PuzzleEventsClient("inst-1", "210.0", send = { b, _ -> sent += b; 202 }, clock = { now })

    @Test fun dailyIsEasyForEveryGame() {
        assertEquals("Easy", DailyPuzzleSchedule.DIFFICULTY)
        // still one board per day: same spec, same seed
        val day = DailyPuzzleSchedule.FIRST_DAY + 52
        assertEquals(DailyPuzzleSchedule.specFor(day), DailyPuzzleSchedule.specFor(day))
        // Pixel Logic / Crowns at the daily level
        assertEquals(5, NonogramEngine.generate(DailyPuzzleSchedule.DIFFICULTY, 42).size)
        assertTrue(CrownsEngine.sizeFor(DailyPuzzleSchedule.DIFFICULTY, 42) in 5..6)
    }

    @Test fun isDailyAndTutorialEventsAreSent() {
        val c = client()
        c.enqueue(PuzzleEvent("complete", "wordhive", "easy", "s1", score = 40, ts = now, isDaily = true))
        c.enqueue(PuzzleEvent("hint", "linkup", "medium", "s2", ts = now, isDaily = false))
        c.enqueue(PuzzleEvent("tutorial_shown", "wordhive", null, "t1", ts = now, channel = "in_game", isDaily = false))
        c.enqueue(PuzzleEvent("tutorial_dismissed", "wordhive", null, "t1", durationMs = 3000, ts = now, channel = "done", isDaily = false))
        c.enqueue(PuzzleEvent("share_sent", "sudoku", null, "x", ts = now, channel = "other", isDaily = true))
        c.enqueue(PuzzleEvent("start", "sudoku", "easy", "s3", ts = now)) // not stated -> no key
        assertEquals(6, c.flush())
        val b = sent.single()
        assertTrue(b, b.contains(""""type":"complete","puzzleType":"wordhive","difficulty":"easy","sessionId":"s1","score":40,"isDaily":true"""))
        assertTrue(b, b.contains(""""type":"hint","puzzleType":"linkup","difficulty":"medium","sessionId":"s2","isDaily":false"""))
        assertTrue(b, b.contains(""""type":"tutorial_shown","puzzleType":"wordhive","sessionId":"t1","channel":"in_game","isDaily":false"""))
        assertTrue(b, b.contains(""""type":"tutorial_dismissed","puzzleType":"wordhive","sessionId":"t1","durationMs":3000,"channel":"done","isDaily":false"""))
        assertTrue(b, b.contains(""""type":"share_sent","puzzleType":"sudoku","sessionId":"x","channel":"other","ts""""))
        assertTrue(b, b.contains(""""type":"start","puzzleType":"sudoku","difficulty":"easy","sessionId":"s3","ts""""))
    }

    @Test fun puzzleRowsNeverCarryAChannel() {
        val c = client()
        c.enqueue(PuzzleEvent("complete", "sudoku", "easy", "s1", ts = now, channel = "in_game"))
        c.flush()
        assertFalse(sent.single().contains("channel"))
    }

    @Test fun dailyIdsAreRecognised() {
        val p = Puzzle(puzzleId = "daily_53_wordhive", puzzleType = "wordhive", question = "{}", answer = "", hint = "", difficulty = "Easy", options = emptyList())
        assertTrue(PuzzleEvents.isDaily(p))
        assertFalse(PuzzleEvents.isDaily(p.copy(puzzleId = "wordhive_123")))
        assertFalse(PuzzleEvents.isDaily(null))
    }

    @Test fun starterRules() {
        // Pixel Logic: Medium/Hard first board until the first win, at most 3 boards; Easy already 5x5
        assertTrue(StarterRules.pixelLogic("Medium", 0, 0))
        assertTrue(StarterRules.pixelLogic("Hard", 2, 0))
        assertFalse(StarterRules.pixelLogic("Medium", 3, 0))
        assertFalse(StarterRules.pixelLogic("Medium", 1, 1))
        assertFalse(StarterRules.pixelLogic("Easy", 0, 0))
        // Crowns: Medium only, until 2 Medium wins, at most 4 Medium boards
        assertTrue(StarterRules.crownsMedium("Medium", 0, 0))
        assertTrue(StarterRules.crownsMedium("medium", 3, 1))
        assertFalse(StarterRules.crownsMedium("Medium", 4, 0))
        assertFalse(StarterRules.crownsMedium("Medium", 2, 2))
        assertFalse(StarterRules.crownsMedium("Hard", 0, 0))
        assertFalse(StarterRules.crownsMedium("Easy", 0, 0))
        // Linkup: Medium/Hard until the first win, at most 3 boards
        assertTrue(StarterRules.linkup("Medium", 0, 0))
        assertFalse(StarterRules.linkup("Medium", 3, 0))
        assertFalse(StarterRules.linkup("Hard", 1, 1))
        assertFalse(StarterRules.linkup("Easy", 0, 0))
    }

    @Test fun starterBoardSizes() {
        assertEquals(5, NonogramEngine.sizeFor("5"))
        assertEquals(10, NonogramEngine.sizeFor("Medium")) // later boards unchanged
        assertEquals(15, NonogramEngine.sizeFor("Hard"))
        val p = NonogramEngine.generate("5", 7)
        assertEquals(5, p.size)
        assertEquals(p.solution.toList(), NonogramEngine.generate("5", 7).solution.toList())
        val c = CrownsEngine.generate(StarterRules.CROWNS_MEDIUM_SIZE, 11, 1..2)
        assertEquals(6, c.n)
        assertEquals(7, CrownsEngine.sizeFor("Medium", 11)) // later Medium boards unchanged
    }

    private class MemStore : WordPuzzleKeyValueStore {
        val m = HashMap<String, Int>()
        override fun getInt(key: String, default: Int) = m[key] ?: default
        override fun putInt(key: String, value: Int) { m[key] = value }
    }

    @Test fun linkupStarterBoardsComeFromTheEasyPoolButKeepTheirLabel() {
        val f = listOf("src/main/assets/linkup/puzzles.json", "app/src/main/assets/linkup/puzzles.json").map { File(it) }.first { it.isFile }
        val bank = LinkupBank.parse(f.readText())
        val store = MemStore()
        repeat(5) {
            val json = JSONObject(LinkupGenerator.generateJson(bank, store, "Medium", starter = true))
            val p = LinkupPuzzle.fromJson(json)
            val left = p.groups.indices.filter { it !in p.presolved }
            assertTrue(left.none { LinkupEasy.isTrick(p.groups[it]) })
            assertEquals("Medium", json.optString("difficulty"))
        }
        assertEquals(0, store.getInt(LinkupProgress.KEY_CURSOR, 0)) // the Medium sequence did not move
    }

    @Test fun wordRulesCoverTheWordGamesWithoutStepTutorials() {
        assertTrue(WordRules.has("riddles"))
        // The New-games word games now have step tutorials, which replace their rules dialog (one help entry per game).
        for (t in listOf("wordhive", "linkup", "wordguess", "wordladder", "letterballoons", "codecracker")) {
            assertFalse(t, WordRules.has(t)); assertTrue(t, StepTutorialKeys.has(t))
            assertEquals(t, PuzzleHelp.Entry.STEP_HEADER, PuzzleHelp.entry(t))
        }
        assertFalse(WordRules.has("sudoku"))
    }
}
