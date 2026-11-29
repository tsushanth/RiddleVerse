package com.kreativekoala.riddleverse

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The one-time how-to-play hint on the first Trail board (flag trail_first_run_hint). */
class TrailFirstRunTest {
    private val tiers = listOf("easy", "medium", "hard")

    @Test fun firstLegRunsFromDotOneToDotTwoAlongThePuzzleSolution() {
        for (d in tiers) for (seed in 1L..60L) {
            val p = TrailEngine.generate(d, seed)
            val leg = TrailFirstRun.firstLeg(p)
            assertEquals("$d/$seed starts at dot 1", p.waypoints[0], leg.first())
            assertEquals("$d/$seed ends at dot 2", p.waypoints[1], leg.last())
            for (i in 1 until leg.size) assertFalse("$d/$seed step $i crosses a wall or jumps", p.blocked(leg[i - 1], leg[i]))
            assertEquals("$d/$seed no cell twice", leg.size, leg.toSet().size)
            for (i in 1 until leg.size - 1) assertEquals("$d/$seed no other dot on the way", -1, p.dotAt(leg[i]))
            assertEquals("$d/$seed is the start of the solution", p.solution.take(leg.size), leg.toList())
        }
    }

    @Test fun theGhostFingerWalksAtMostAFewCellsOfTheFirstLeg() {
        for (d in tiers) for (seed in 1L..60L) {
            val p = TrailEngine.generate(d, seed)
            val ghost = TrailFirstRun.ghostPath(p)
            val leg = TrailFirstRun.firstLeg(p)
            assertTrue("$d/$seed ghost of ${ghost.size} cells", ghost.size in 2..TrailFirstRun.GHOST_CELLS)
            assertEquals("$d/$seed is the start of the leg", leg.take(ghost.size), ghost.toList())
        }
    }

    @Test fun ghostFingerStartsOnDotOneEndsOnDotTwoAndMovesForward() {
        val p = TrailEngine.generate("easy", 7)
        val leg = TrailFirstRun.ghostPath(p)
        val n = p.n
        fun centre(c: Int) = (c % n + 0.5f) to (c / n + 0.5f)
        assertEquals(p.waypoints[0], leg.first())
        assertEquals(centre(leg.first()), TrailFirstRun.pointAt(leg, n, 0f))
        assertEquals(centre(leg.last()), TrailFirstRun.pointAt(leg, n, 1f))
        var travelled = 0f
        var prev = TrailFirstRun.pointAt(leg, n, 0f)
        for (i in 1..40) {
            val pt = TrailFirstRun.pointAt(leg, n, i / 40f)
            travelled += Math.abs(pt.first - prev.first) + Math.abs(pt.second - prev.second)
            prev = pt
        }
        assertEquals((leg.size - 1).toFloat(), travelled, 0.01f)   // grid moves only: the path is walked once, in full
    }

    @Test fun pointAtClampsOutsideZeroToOne() {
        val leg = intArrayOf(0, 1, 2)
        assertEquals(TrailFirstRun.pointAt(leg, 3, 0f), TrailFirstRun.pointAt(leg, 3, -2f))
        assertEquals(TrailFirstRun.pointAt(leg, 3, 1f), TrailFirstRun.pointAt(leg, 3, 9f))
        assertEquals(0.5f to 0.5f, TrailFirstRun.pointAt(intArrayOf(0), 3, 0.5f))
    }

    @Test fun hintShowsOnlyWithTheFlagOnAndUntilTheFirstDrawnMove() {
        assertTrue(TrailFirstRun.shouldShow(flagOn = true, alreadyDone = false))
        assertFalse(TrailFirstRun.shouldShow(flagOn = false, alreadyDone = false))
        assertFalse(TrailFirstRun.shouldShow(flagOn = true, alreadyDone = true))
        assertTrue(TrailFirstRun.isDone(lineLength = 2))
        assertFalse(TrailFirstRun.isDone(lineLength = 1))
    }

    @Test fun aTapThatMovesNothingGetsAnInstructionOnlyWhileTheHintIsOn() {
        assertTrue(TrailFirstRun.tapHelp(hintOn = true, moved = false).isNotBlank())
        assertEquals("", TrailFirstRun.tapHelp(hintOn = true, moved = true))
        assertEquals("", TrailFirstRun.tapHelp(hintOn = false, moved = false))
    }
}
