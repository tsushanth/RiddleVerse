package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Part 2: Number Sequence, Math Expression, Crypto, Subscription and Image Puzzle had the same bug and the same fix.
 *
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
    /** Part 2 (same bug): Number Sequence, Math Expression, Crypto, Subscription, Image Puzzle. */
    private val part2 = listOf("numberSequence", "mathExpression", "cryptoPuzzle", "subscription", "imagePuzzle")

    @Test fun eachGameStartsAtTheChosenLevel() {
        for (type in listOf("uniqueObject", "symmetry", "memorySingle") + part2) {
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
        for (key in listOf("uniqueObject", "memorySingle") + part2) {
            assertEquals(key, dm.getPuzzleConfig("average")!!.levels, dm.getPuzzleConfig(key)!!.levels)
        }
    }

    @Test fun screensUseTheChosenLevel() {
        for ((file, type) in listOf(
            "AdaptiveUniqueObjectPuzzleScreen.kt" to "uniqueObject",
            "AdaptiveSymmetryPuzzleScreen.kt" to "symmetry",
            "AdaptivePreviousSinglePuzzleScreen.kt" to "memorySingle",
            "AdaptiveNumberSequencePuzzleScreen.kt" to "numberSequence",
            "AdaptiveMathExpressionPuzzleScreen.kt" to "mathExpression",
            "AdaptiveCryptoPuzzleScreen.kt" to "cryptoPuzzle",
            "AdaptiveSubscriptionPuzzleScreen.kt" to "subscription",
        )) {
            val s = read(file)
            assertTrue(file, s.contains("difficultyManager.selectStartLevel(\"$type\", initialDifficulty)"))
            assertFalse(file, s.contains("getCurrentDifficulty(\"$type\")"))
        }
        // Image Puzzle's screen takes the chosen level as `difficulty` (ImagePuzzleScreenWrapper passes currentPuzzle.difficulty).
        val image = read("AdaptiveImagePuzzleScreen.kt")
        assertTrue(image.contains("difficultyManager.selectStartLevel(\"imagePuzzle\", difficulty)"))
        assertFalse(image.contains("getCurrentDifficulty(\"imagePuzzle\")"))
        assertTrue(image.contains("difficulty = currentPuzzle.difficulty ?: \"Easy\""))
        // The wrappers hand the chosen level to these screens (the argument, whatever its position in the call).
        fun call(file: String, screen: String) = read(file).substringAfter("$screen(").substringBefore("\n    )")
        assertTrue(call("PuzzleScreenWrappers5.kt", "AdaptiveNumberSequencePuzzleScreen").contains("initialDifficulty = initialDifficulty,"))
        assertTrue(call("PuzzleScreenWrappers5.kt", "AdaptiveMathExpressionPuzzleScreen").contains("initialDifficulty = initialDifficulty,"))
        assertTrue(call("CryptoPuzzleScreenWrapper.kt", "AdaptiveCryptoWordScreenWithTimer").contains("initialDifficulty = currentPuzzle.difficulty"))
        assertTrue(call("PuzzleScreenWrappersMissing.kt", "AdaptiveSubscriptionPuzzleScreen").contains("initialDifficulty = currentPuzzle.difficulty"))
    }

    @Test fun numberSequenceLevelsGetHarder() {
        val levels = picks.map { start("numberSequence", it) }
        val configs = levels.map { generateAdaptiveNumberSequenceConfig(it) }
        assertEquals(picks, configs.map { it.name }) // the header and the game agree on the level
        assertEquals(listOf(5, 7, 9), configs.map { it.numberCount })
        assertEquals(listOf(20, 50, 100), configs.map { it.numberRange.last })
        assertEquals(listOf(50, 40, 35), levels.map { it.timeLimit })
        assertEquals(listOf(4, 3, 2), levels.map { it.livesAllowed })
    }

    @Test fun mathExpressionLevelsGetHarder() {
        val configs = picks.map { generateAdaptiveMathExpressionConfig(start("mathExpression", it)) }
        assertEquals(picks, configs.map { it.name })
        assertEquals(listOf(8, 10, 12), configs.map { it.targetExpressions })
        assertEquals(listOf(15, 25, 50), configs.map { it.numberRange.last })
        assertFalse("÷" in configs[1].operationTypes)
        assertTrue("÷" in configs[2].operationTypes) // Hard adds division
    }

    @Test fun cryptoLevelsGetHarder() {
        val configs = picks.map { generateAdaptiveCryptoConfig(start("cryptoPuzzle", it)) }
        assertEquals(picks, configs.map { it.name })
        assertEquals(listOf(true, false, false), configs.map { it.autoRevealAllInstances })
        assertEquals(listOf(0.1f, 0.15f, 0.25f), configs.map { it.lockedPositionsRatio })
        assertEquals(listOf(30, 25, 15), configs.map { it.hintRevealCount })
    }

    @Test fun subscriptionLevelsGetHarder() {
        val gen = AdaptiveSubscriptionPuzzleGenerator()
        val ranges = listOf(15.0..60.0, 30.0..150.0, 75.0..300.0)
        picks.forEachIndexed { i, name ->
            val level = start("subscription", name)
            repeat(100) {
                val p = gen.generateForLevel(level)
                assertEquals(name, p.difficulty)
                assertTrue("$name payment ${p.payment}", p.payment in ranges[i])
            }
        }
        // Hard drops the easy monthly/quarterly payments.
        val hardFreqs = (1..200).map { gen.generateForLevel(start("subscription", "Hard")).frequency }.toSet()
        assertFalse(hardFreqs.toString(), "monthly" in hardFreqs || "quarterly" in hardFreqs)
    }

    @Test fun imagePuzzleLevelsGetHarder() {
        val configs = picks.map { generateAdaptiveImagePuzzleConfig(start("imagePuzzle", it)) }
        assertEquals(listOf("Easy Mode", "Medium Mode", "Hard Mode"), configs.map { it.name })
        assertEquals(listOf(true, true, false), configs.map { it.showPreview })
        assertEquals(listOf(true, true, false), configs.map { it.hintSystem })
        assertEquals(listOf(30f, 25f, 20f), configs.map { it.snapTolerance })
    }

    /**
     * Color Text Matching never had the bug in play: ColorTextMatchingScreenWrapper shows ColorTextMatchingPuzzleScreen,
     * which reads the chosen level directly (10 / 15 / 20 questions). AdaptiveColorTextMatchingPuzzleScreen, the one
     * that asks for the default level, is not shown anywhere.
     */
    @Test fun colorTextMatchingAlreadyPlaysTheChosenLevel() {
        val wrapper = read("PuzzleScreenWrappers2.kt")
        assertTrue(wrapper.substringAfter("        ColorTextMatchingPuzzleScreen(").substringBefore("\n        )").contains("difficulty = difficulty,"))
        assertFalse(wrapper.contains("AdaptiveColorTextMatchingPuzzleScreen("))
        val game = read("ColorTextMatchingMemoryGame.kt")
        assertTrue(game.contains("generateColorTextPuzzleData(difficulty)"))
        assertTrue(game.contains("\"easy\" -> 10\n        \"medium\" -> 15\n        \"hard\" -> 20"))
    }
}
