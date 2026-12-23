package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Owner rule 2026-12-23: a Unique Object board stays until the right pick or the last heart. */
class UniqueObjectRoundTest {

    private val start = UniqueObjectRound.start(correctIndex = 3, hearts = 3)

    @Test
    fun wrongPick_staysAndCostsAHeart() {
        val (round, event) = start.pick(1)
        assertEquals(UniqueObjectRound.Event.Wrong(1, 2), event)
        assertFalse(round.isOver)
        assertEquals(2, round.heartsLeft)
        assertEquals(UniqueObjectRound.Mark.WRONG, round.markFor(1))
        assertFalse("a wrong object can't be tapped again", round.canTap(1))
        assertTrue(round.canTap(3))
        // Nothing to hand on while the board is still in play.
        assertFalse(round.claimAdvance().second)
    }

    @Test
    fun tappingAWrongObjectAgain_isIgnoredAndFree() {
        val (once, _) = start.pick(1)
        val (twice, event) = once.pick(1)
        assertEquals(UniqueObjectRound.Event.Ignored, event)
        assertEquals(once, twice)
    }

    @Test
    fun lastHeart_endsRoundAndRevealsAnswer() {
        var round = UniqueObjectRound.start(correctIndex = 3, hearts = 2)
        round = round.pick(0).first
        val (end, event) = round.pick(1)
        assertEquals(UniqueObjectRound.Event.OutOfHearts(byTimeout = false), event)
        assertEquals(UniqueObjectRound.Outcome.OUT_OF_HEARTS, end.outcome)
        assertEquals(0, end.heartsLeft)
        assertEquals(UniqueObjectRound.Mark.CORRECT, end.markFor(3))
        assertFalse(end.canTap(3))
        assertEquals(UniqueObjectRound.Event.Ignored, end.pick(3).second)
    }

    @Test
    fun timeout_neverEndsRoundWhileHeartsRemain() {
        val (round, event) = start.timeUp()
        assertEquals(UniqueObjectRound.Event.TimedOut(2), event)
        assertFalse(round.isOver)
        assertNull(round.outcome)
        assertEquals(1, round.timeouts)
        assertFalse(round.claimAdvance().second)
        // Nothing marked wrong by a timeout; every object is still tappable.
        assertTrue((0 until 6).all { round.canTap(it) })
    }

    @Test
    fun timeoutOnLastHeart_endsLikeAWrongPick() {
        val one = UniqueObjectRound.start(correctIndex = 0, hearts = 1)
        val (end, event) = one.timeUp()
        assertEquals(UniqueObjectRound.Event.OutOfHearts(byTimeout = true), event)
        assertEquals(UniqueObjectRound.Outcome.OUT_OF_HEARTS, end.outcome)
        assertEquals(UniqueObjectRound.Mark.CORRECT, end.markFor(0))
    }

    @Test
    fun rightPick_advancesExactlyOnce() {
        val (afterWrong, _) = start.pick(0)
        val (solved, event) = afterWrong.pick(3)
        assertEquals(UniqueObjectRound.Event.Solved(3), event)
        assertEquals(UniqueObjectRound.Outcome.SOLVED, solved.outcome)
        assertEquals(2, solved.heartsLeft)
        assertEquals(1, solved.mistakes)
        val (claimed, first) = solved.claimAdvance()
        assertTrue(first)
        assertFalse("second hand-off must not complete the next puzzle too", claimed.claimAdvance().second)
        // A late timer tick after the solve changes nothing.
        assertEquals(UniqueObjectRound.Event.Ignored, solved.timeUp().second)
    }

    @Test
    fun correctIndex_findsTheOnlyUniqueShapeColour() {
        val objs = listOf(UniqueObject(0, 0), UniqueObject(1, 1), UniqueObject(0, 0), UniqueObject(2, 1), UniqueObject(1, 1))
        assertEquals(3, uniqueObjectCorrectIndex(objs))
        assertNull(uniqueObjectCorrectIndex(listOf(UniqueObject(0, 0), UniqueObject(0, 0))))
    }

    @Test
    fun bothScreens_useTheSharedRoundAndNeverAdvanceFromTheTimerOrSessionHandler() {
        val dir = listOf("src/main/java/com/kreativekoala/riddleverse", "app/src/main/java/com/kreativekoala/riddleverse")
            .map(::File).first { it.isDirectory }
        for (name in listOf("AdaptiveUniqueObjectPuzzleScreen.kt", "UniqueObjectPuzzleScreen.kt")) {
            val src = File(dir, name).readText()
            assertTrue("$name uses UniqueObjectRound", src.contains("UniqueObjectRound.start("))
            assertTrue("$name uses the timer rule", src.contains("round.timeUp()"))
            assertEquals("$name calls fetchNextPuzzle only from advanceOnce", 1, Regex("""fetchNextPuzzle\(""").findAll(src).count())
            assertFalse("$name has no GlobalScope auto-dismiss", src.contains("GlobalScope"))
        }
    }

    @Test
    fun header_showsNoChallengeCounter() {
        val dir = listOf("src/main/java/com/kreativekoala/riddleverse", "app/src/main/java/com/kreativekoala/riddleverse")
            .map(::File).first { it.isDirectory }
        val src = File(dir, "AdaptiveUniqueObjectPuzzleScreen.kt").readText()
        // One board per screen; the old counter showed taps ("Challenge 4 of 1").
        assertTrue(src.contains("challengeNumber = null"))
        assertTrue(src.contains("totalChallenges = null"))
        assertFalse(src.contains("challengeNumber = attempts"))
    }
}
