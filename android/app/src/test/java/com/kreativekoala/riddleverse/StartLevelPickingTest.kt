package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Unique Object, Symmetry and Memory Match ignored the level picked on the start screen and always played Easy: their
 * screens asked a fresh DifficultyManager for its default level, and "uniqueObject" / "memorySingle" had no table of
 * their own (they played the shared "average" levels), which selectStartLevel cannot move. They now start at the chosen level, and each level plays
 * differently.
 */
class StartLevelPickingTest {

    private val src = File("src/main/java/com/kreativekoala/riddleverse")
    private fun read(f: String) = File(src, f).readText()
    private fun start(type: String, chosen: String?) = DifficultyManager().selectStartLevel(type, chosen)
    private val picks = listOf("Easy", "Medium", "Hard")

    @Test fun eachGameStartsAtTheChosenLevel() {
        for (type in listOf("uniqueObject", "symmetry", "memorySingle")) {
            for (name in picks) {
                assertEquals("$type $name", name, start(type, name).name)
                assertEquals("$type ${name.lowercase()}", name, start(type, name.lowercase()).name) // start screen sends either case
            }
            assertEquals("$type default", "Easy", start(type, null).name)
            assertEquals("$type unknown", "Easy", start(type, "Nonsense").name)
        }
    }

    @Test fun uniqueObjectLevelsGetHarder() {
        val levels = picks.map { start("uniqueObject", it) }
        val boards = levels.map { generateAdaptiveUniqueObjectPuzzle(it) }
        assertEquals(listOf(9, 12, 16), boards.map { it.objects.size })
        assertEquals(listOf(4, 5, 6), boards.map { it.shapeMappings.size })
        assertEquals(listOf(4, 6, 7), boards.map { it.colorMappings.size })
        assertEquals(listOf(50, 40, 35), levels.map { it.timeLimit })
        assertEquals(listOf(4, 3, 2), levels.map { it.livesAllowed })
        boards.forEach { b -> assertEquals(1, b.objects.groupBy { it }.values.count { it.size == 1 }) } // still one odd object
    }

    @Test fun symmetryLevelsGetHarder() {
        val levels = picks.map { start("symmetry", it) }
        assertEquals(listOf(3, 4, 5), levels.map { generateAdaptiveSymmetryPuzzle(it).gridSize })
        assertEquals(listOf(35, 30, 25), levels.map { it.timeLimit })
        assertEquals(listOf(4, 3, 2), levels.map { it.livesAllowed })
        // Easy mirrors only left to right; Hard also flips top to bottom.
        val hardTypes = (1..200).map { generateAdaptiveSymmetryPuzzle(levels[2]).mirrorType }.toSet()
        assertTrue(hardTypes.toString(), "vertical" in hardTypes)
        val easyTypes = (1..200).map { generateAdaptiveSymmetryPuzzle(levels[0]).mirrorType }.toSet()
        assertFalse(easyTypes.toString(), "vertical" in easyTypes)
    }

    @Test fun memoryMatchLevelsGetHarder() {
        val levels = picks.map { start("memorySingle", it) }
        val configs = levels.map { SimplifiedAdaptiveMemoryGenerator.levelConfig(it.index)!! }
        assertEquals(picks, configs.map { it.simpleConfig.name }) // the header and the game agree on the level
        assertEquals(listOf(300L, 500L, 750L), configs.map { it.simpleConfig.delayMs })
        assertEquals(listOf(0.65, 0.55, 0.5), configs.map { it.sameAsPreviousRatio })
        // Hearts stay 3 on every level (the wrapper passes hearts = 3); the HUDs draw those, not livesAllowed (2 on Hard).
        val screen = read("AdaptivePreviousSinglePuzzleScreen.kt")
        assertTrue(screen.contains("currentDifficultyLevel.copy(livesAllowed = hearts)"))
        assertFalse(screen.contains("maxLives = currentDifficultyLevel.livesAllowed"))
    }

    /** Each screen keeps its own manager, so a level picked in one game never carries into the next. */
    @Test fun aChoiceInOneManagerDoesNotLeakIntoAnother() {
        DifficultyManager().selectStartLevel("memorySingle", "Hard")
        assertEquals("Easy", DifficultyManager().getCurrentDifficulty("memorySingle").name)
    }

    @Test fun uniqueObjectAndMemoryMatchKeepTheLevelsTheyPlayed() {
        val dm = DifficultyManager()
        for (key in listOf("uniqueObject", "memorySingle")) {
            assertEquals(key, dm.getPuzzleConfig("average")!!.levels, dm.getPuzzleConfig(key)!!.levels)
        }
    }

    @Test fun screensUseTheChosenLevel() {
        for ((file, type) in listOf(
            "AdaptiveUniqueObjectPuzzleScreen.kt" to "uniqueObject",
            "AdaptiveSymmetryPuzzleScreen.kt" to "symmetry",
            "AdaptivePreviousSinglePuzzleScreen.kt" to "memorySingle",
        )) {
            val s = read(file)
            assertTrue(file, s.contains("difficultyManager.selectStartLevel(\"$type\", initialDifficulty)"))
            assertFalse(file, s.contains("getCurrentDifficulty(\"$type\")"))
        }
    }
}
