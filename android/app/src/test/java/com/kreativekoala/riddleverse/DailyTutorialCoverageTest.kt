package com.kreativekoala.riddleverse

import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Daily opens straight into the board (no setup screen), so DailyPuzzleActivity shows the type's tutorial once
 * itself: grid -> GridTutorialScreen, spatial -> SpatialTutorialScreen, else WordPuzzleTutorialScreen. Every game in the
 * rotation must land on its own tutorial there, not on a generic one.
 */
class DailyTutorialCoverageTest {

    @Test fun everyDailyGameHasItsOwnTutorialInTheDailyDispatch() {
        val generic = WordPuzzleRegistry.tutorialContent("not-a-game").title
        for (t in DailyPuzzleSchedule.ROTATION) {
            assertTrue("$t: no tutorial in TutorialRegistry", TutorialRegistry.hasTutorial(t))
            when {
                GridGame.fromKey(t) != null -> Unit // GridTutorialScreen reads the game's own rules and tip strings
                t in SpatialPuzzles.TYPES -> assertNotNull("$t: no spatial tutorial", SpatialPuzzles.tutorialContent(t))
                else -> {
                    assertTrue("$t: daily would fall through to the word tutorial but is not a word game", t in WordPuzzleRegistry.TYPES)
                    assertNotEquals("$t: daily shows the generic word tutorial", generic, WordPuzzleRegistry.tutorialContent(t).title)
                }
            }
        }
    }
}
