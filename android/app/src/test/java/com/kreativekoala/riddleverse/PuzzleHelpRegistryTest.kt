package com.kreativekoala.riddleverse

import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Owner rule (Android 210): every game shows its tutorial on first open, on every entry path, and can reopen it during
 * play. Fails when a catalog game has no tutorial content or no in-play help entry, so a new game cannot miss either.
 */
class PuzzleHelpRegistryTest {
    private val catalogKeys = QuizCategories.allCategories.map { it.category }.distinct()

    @Test fun everyCatalogGameHasTutorialAndInPlayHelp() {
        val missing = catalogKeys.filter { !TutorialRegistry.hasTutorial(it) || PuzzleHelp.entry(it) == PuzzleHelp.Entry.NONE }
        assertTrue("games without a tutorial or in-play help: $missing", missing.isEmpty())
    }

    @Test fun everyDailyGameHasInPlayHelp() {
        val missing = DailyPuzzleSchedule.ROTATION.filter { PuzzleHelp.entry(it) == PuzzleHelp.Entry.NONE }
        assertTrue("daily games without in-play help: $missing", missing.isEmpty())
    }

    @Test fun printTable() {
        // The table in the 210 PR: type | dispatch key | in-play entry
        catalogKeys.sorted().forEach { println("HELPTABLE|$it|${TutorialRegistry.dispatchKey(it)}|${PuzzleHelp.entry(it)}") }
    }
}
