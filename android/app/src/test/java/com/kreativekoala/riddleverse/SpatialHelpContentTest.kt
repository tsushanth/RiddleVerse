package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The in-game How to play button needs tutorial content for every spatial game, found from the running puzzle. */
class SpatialHelpContentTest {

    @Test fun everySpatialTypeHasHelpContent() {
        assertEquals(7, SpatialPuzzles.TYPES.size)
        for (t in SpatialPuzzles.TYPES) {
            val c = SpatialPuzzles.tutorialContent(t)
            assertNotNull("no How to play content for $t", c)
            assertTrue("$t: empty instruction", c!!.instruction.isNotBlank())
            assertTrue("$t: empty title", c.title.isNotBlank())
        }
        assertTrue(SpatialPuzzles.tutorialContent(TrailGame.TYPE) === TrailGame.tutorial)
        assertTrue(SpatialPuzzles.tutorialContent(CrownsGame.TYPE) === CrownsGame.tutorial)
    }

    @Test fun helpTypeIsFoundFromThePuzzleOrItsScreen() {
        for (t in SpatialPuzzles.TYPES) {
            assertEquals(t, SpatialPuzzles.typeFor(t, null))
            assertEquals(t, SpatialPuzzles.typeFor(t.uppercase(), null))
            assertEquals(t, SpatialPuzzles.typeFor(null, SpatialPuzzles.screenOption(t)))
        }
        assertEquals("", SpatialPuzzles.typeFor("riddles", "Default"))
        assertEquals("", SpatialPuzzles.typeFor(null, null))
    }
}
