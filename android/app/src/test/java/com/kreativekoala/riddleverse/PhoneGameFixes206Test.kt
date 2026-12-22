package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Release 206: phone-game bugs found while porting the games to the web.
 * 1. Memory Pairs: Medium and Hard ask for animals 7-10, which the screen did not have.
 * 2. Pinball Physics: reported as "a board can have no tappable answer". Not a bug: with 90-degree deflectors the ball
 *    can never come back out through its entry, so no code change; the test below keeps that proven.
 * 3. Color Shape Match: the countdown ran during answer feedback, so Expert could not be finished.
 * 4. Symbol Swipe, Pinball Physics, Color Shape Match asked for difficulty tables that did not exist and all used the
 *    generic "average" table, ignoring the difficulty chosen on the start screen.
 */
class PhoneGameFixes206Test {

    private val src = File("src/main/java/com/kreativekoala/riddleverse")
    private val numbersRe = Regex(""""numbers"\s*:\s*\[([0-9,\s]*)]""")

    // ---- 1. Memory Pairs ----

    @Test
    fun memoryPairsHasAnAnimalForEveryNumberTheGeneratorUses() {
        val ids = MemoryPairAnimals.all.keys
        assertEquals((1..12).toSet(), ids)
        assertEquals("names are unique", 12, MemoryPairAnimals.all.values.map { it.first }.toSet().size)
        assertEquals("emoji are unique", 12, MemoryPairAnimals.all.values.map { it.second }.toSet().size)
        for (difficulty in listOf("easy", "medium", "hard")) {
            val used = mutableSetOf<Int>()
            repeat(300) {
                val (question, _) = MemoryPreviousPairGenerator.generatePuzzle(difficulty)
                val numbers = numbersRe.findAll(question).flatMap { m ->
                    m.groupValues[1].split(',').map { it.trim() }.filter { it.isNotEmpty() }.map { it.toInt() }
                }.toList()
                assertTrue("$difficulty: no screens parsed from $question", numbers.isNotEmpty())
                used += numbers
            }
            assertTrue("$difficulty uses $used, animals only for $ids", ids.containsAll(used))
            if (difficulty == "hard") assertTrue("Hard really uses animals beyond the old six: $used", used.any { it > 6 })
        }
    }

    @Test
    fun memoryPairsScreenDrawsTheFullSet() {
        val screen = File(src, "MemoryPreviousPairScreen.kt").readText()
        assertTrue(screen.contains("MemoryPairAnimals.all.mapValues"))
        assertFalse("the old six-animal map is gone", screen.contains("6 to ForestAnimal(6, \"Monkey\""))
    }

    // ---- 2. Pinball Physics (no change needed) ----

    /** The screen's own rules (simulateBallPathAndGetEnd): turn at a deflector on the current cell, then move. */
    private fun exitOf(p: AdaptivePinballPuzzleData): Pair<BallPosition, Int> {
        var pos = p.startPosition
        var dir = p.startDirection
        for (step in 1..10_000) {
            val d = p.deflectors.find { it.row == pos.row && it.col == pos.col }
            if (d != null) dir = when (d.type) {
                1 -> when (dir.name) { "UP" -> BallDirection(0, 1, "RIGHT"); "RIGHT" -> BallDirection(-1, 0, "UP"); "DOWN" -> BallDirection(0, -1, "LEFT"); else -> BallDirection(1, 0, "DOWN") }
                else -> when (dir.name) { "UP" -> BallDirection(0, -1, "LEFT"); "LEFT" -> BallDirection(-1, 0, "UP"); "DOWN" -> BallDirection(0, 1, "RIGHT"); else -> BallDirection(1, 0, "DOWN") }
            }
            val next = BallPosition(pos.row + dir.dr, pos.col + dir.dc)
            if (next.row !in 0 until p.matrixSize || next.col !in 0 until p.matrixSize) return next to step
            pos = next
        }
        error("ball never left the board")
    }

    @Test
    fun pinballEveryBoardHasATappableAnswer() {
        val config = DifficultyManager().getPuzzleConfig("pinballDeflector")!!
        for (level in config.levels) {
            repeat(5000) {
                val p = generateAdaptivePinballPuzzle(level)
                val (exit, steps) = exitOf(p)
                val spot = getEdgePositionFromExit(exit, p.matrixSize)
                assertNotNull("exit $exit is an edge spot", spot)
                val entry = BallPosition(p.startPosition.row - p.startDirection.dr, p.startPosition.col - p.startDirection.dc)
                assertTrue("${level.name}: ball left through its own (untappable) entry", exit != entry)
                assertTrue("${level.name}: the screen stops simulating after 50 moves, this took $steps", steps <= 50)
                assertEquals(level.gridSize, p.matrixSize)
                assertEquals(level.targetCount, p.deflectors.size)
                assertEquals(level.memorizeTime * 1000, p.memoryTime)
            }
        }
    }

    // ---- 3. Color Shape Match ----

    @Test
    fun colorMatchClockStopsDuringFeedback() {
        assertTrue(colorMatchClockRuns(gameStarted = true, isPaused = false, gameCompleted = false, showingFeedback = false))
        assertFalse(colorMatchClockRuns(gameStarted = true, isPaused = false, gameCompleted = false, showingFeedback = true))
        assertFalse(colorMatchClockRuns(gameStarted = true, isPaused = true, gameCompleted = false, showingFeedback = false))
        assertFalse(colorMatchClockRuns(gameStarted = false, isPaused = false, gameCompleted = false, showingFeedback = false))
        assertFalse(colorMatchClockRuns(gameStarted = true, isPaused = false, gameCompleted = true, showingFeedback = false))
        val screen = File(src, "AdaptiveColorShapeMatchingPuzzleScreen.kt").readText()
        assertTrue("the countdown restarts when feedback ends", screen.contains("LaunchedEffect(gameStarted, isPaused, gameCompleted, showFeedback)"))
    }

    @Test
    fun colorMatchClockKeepsPartSecondsAcrossFeedbackPauses() {
        // Three answers of 400 ms running time each must cost 1 s, not 0 (the restart used to drop part-seconds).
        var carry = 0L
        var taken = 0
        repeat(3) {
            repeat(4) {
                val (c, s) = advanceColorMatchClock(carry, COLOR_MATCH_TICK_MS)
                carry = c; taken += s
            }
        }
        assertEquals(1, taken)
        assertEquals(200L, carry)
        assertEquals(Pair(500L, 2), advanceColorMatchClock(700L, 1800L))
        val screen = File(src, "AdaptiveColorShapeMatchingPuzzleScreen.kt").readText()
        assertTrue(screen.contains("advanceColorMatchClock(clockCarryMs[0], COLOR_MATCH_TICK_MS)"))
    }

    @Test
    fun colorMatchExpertIsFinishableOnlyWithThePause() {
        val expert = DifficultyManager().getPuzzleConfig("colorShapeMatching")!!.levels.last()
        val challenges = generateAdaptiveColorShapeConfig(expert).totalChallenges
        val feedbackSeconds = challenges * 1.5f
        assertEquals(20, challenges)
        assertEquals(30, expert.timeLimit)
        assertTrue("feedback alone uses the whole clock, so it must not count", feedbackSeconds >= expert.timeLimit)
    }

    // ---- 4. Own difficulty tables, started at the chosen level ----

    private val games = mapOf(
        "symbolSwipe" to "AdaptiveSymbolSwipePuzzleScreen.kt",
        "pinballDeflector" to "AdaptivePinballDeflectorPuzzleScreen.kt",
        "colorShapeMatching" to "AdaptiveColorShapeMatchingPuzzleScreen.kt"
    )

    @Test
    fun eachGameHasItsOwnTableUnderTheKeyItsScreenAsksFor() {
        val dm = DifficultyManager()
        for ((key, file) in games) {
            val config = dm.getPuzzleConfig(key)
            assertNotNull("$key has no table, so it falls back to \"average\"", config)
            val levels = config!!.levels
            assertEquals(listOf("Beginner", "Easy", "Medium", "Hard", "Expert"), levels.map { it.name })
            // the web ports use the same time and lives per level
            assertEquals(listOf(60, 50, 40, 35, 30), levels.map { it.timeLimit })
            assertEquals(listOf(5, 4, 3, 2, 2), levels.map { it.livesAllowed })
            assertEquals(listOf(40, 60, 80, 100, 120), levels.map { it.basePoints })
            val screen = File(src, file).readText()
            assertTrue("$file starts at the chosen level", screen.contains("selectStartLevel(\"$key\", initialDifficulty)"))
            assertFalse("$file still reads the fallback", screen.contains("getCurrentDifficulty(\"$key\")"))
        }
        val swipe = dm.getPuzzleConfig("symbolSwipe")!!.levels
        assertEquals(swipe.map { generateAdaptiveSymbolSwipeConfig(it).symbolCount }, swipe.map { it.targetCount })
        val color = dm.getPuzzleConfig("colorShapeMatching")!!.levels
        assertEquals(color.map { generateAdaptiveColorShapeConfig(it).totalChallenges }, color.map { it.targetCount })
        assertEquals(listOf(10, 15, 20, 25, 30), swipe.map { it.targetCount })
        assertEquals(listOf(8, 10, 12, 15, 20), color.map { it.targetCount })
        assertEquals(listOf(4, 5, 6, 7, 8), dm.getPuzzleConfig("pinballDeflector")!!.levels.map { it.gridSize })
    }

    @Test
    fun theChosenDifficultyPicksTheStartLevel() {
        for (key in games.keys) {
            assertEquals("Hard", DifficultyManager().selectStartLevel(key, "Hard").name)
            assertEquals("Medium", DifficultyManager().selectStartLevel(key, "medium").name)
            assertEquals("Easy", DifficultyManager().selectStartLevel(key, "Easy").name)
            assertEquals("Expert", DifficultyManager().selectStartLevel(key, " EXPERT ").name)
            // unknown, empty or missing: the old default (Easy), as before 206
            assertEquals("Easy", DifficultyManager().selectStartLevel(key, "Grandmaster").name)
            assertEquals("Easy", DifficultyManager().selectStartLevel(key, null).name)
            assertEquals("Easy", DifficultyManager().selectStartLevel(key, "").name)
        }
        // other games are untouched: no table, no change
        assertEquals(DifficultyManager().getCurrentDifficulty("average"), DifficultyManager().selectStartLevel("noSuchGame", "Hard"))
    }
}
