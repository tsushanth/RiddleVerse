package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Result telemetry: background abandon, result detail and the score carried by the result event. */
class ResultTelemetryTest {
    private var now = 1_000_000L
    private fun tracker() = PuzzleSessionTracker { now }

    // ---- sessions that are left open in the background -------------------------------------------------------

    @Test fun backgroundedOpenSessionEmitsOneAbandonWithItsOwnSessionId() {
        val t = tracker()
        val start = t.start("p1", "sudoku", "medium")!!
        now += 70_000
        val out = t.backgrounded()
        assertEquals(1, out.size)
        assertEquals("abandon", out[0].type)
        assertEquals(start.sessionId, out[0].sessionId)
        assertEquals(70_000L, out[0].durationMs)
        assertTrue(t.backgrounded().isEmpty())            // reported once
    }

    @Test fun leavingTheScreenAfterABackgroundAbandonDoesNotReportASecondOne() {
        val t = tracker()
        t.start("p1", "signgrid", "medium")
        now += 50_000
        assertEquals(1, t.backgrounded().size)
        now += 5_000
        assertNull(t.abandon("p1"))
    }

    @Test fun finishingAfterABackgroundAbandonKeepsTheSameSessionAndTotalDuration() {
        val t = tracker()
        val s = t.start("p1", "sudoku", "easy")!!
        now += 50_000
        t.backgrounded()
        now += 25_000
        val f = t.finish("p1", "sudoku", "easy", true, 80)!!
        assertEquals("complete", f.type)
        assertEquals(s.sessionId, f.sessionId)            // analysis can see the session finished
        assertEquals(75_000L, f.durationMs)
    }

    @Test fun finishedSessionsAreNotReportedAsBackgroundAbandons() {
        val t = tracker()
        t.start("p1", "linkup", "easy")
        t.finish("p1", "linkup", "easy", false, 0)
        assertTrue(t.backgrounded().isEmpty())
    }

    @Test fun sessionsOpenForLessThanTheMinimumAreSkipped() {
        val t = tracker()
        t.start("p1", "trail", "easy")
        now += 2_000
        assertTrue(t.backgrounded(minOpenMs = 5_000).isEmpty())
        now += 4_000
        assertEquals(1, t.backgrounded(minOpenMs = 5_000).size)
    }

    // ---- mistakes / hints carried on the result ------------------------------------------------------------

    @Test fun detailIsAttachedToTheResultOfTheOpenSession() {
        val t = tracker()
        t.start("p1", "sudoku", "easy")
        t.noteDetail(mistakes = 2, hints = 1)
        val f = t.finish("p1", "sudoku", "easy", true, 60)!!
        assertEquals(2, f.mistakes); assertEquals(1, f.hintsUsed)
    }

    @Test fun detailIsAttachedToAnAbandonToo() {
        val t = tracker()
        t.start("p1", "linkup", "easy")
        t.noteDetail(mistakes = 3, hints = 0)
        val a = t.abandon("p1")!!
        assertEquals(3, a.mistakes); assertEquals(0, a.hintsUsed)
    }

    @Test fun noDetailMeansNoFieldsAndDetailDoesNotLeakIntoTheNextPuzzle() {
        val t = tracker()
        t.start("p1", "sudoku", "easy")
        t.noteDetail(mistakes = 1, hints = 1)
        t.finish("p1", "sudoku", "easy", true, 60)
        t.start("p2", "sudoku", "easy")
        val f = t.finish("p2", "sudoku", "easy", true, 60)!!
        assertNull(f.mistakes); assertNull(f.hintsUsed)
    }

    @Test fun detailWithNoOpenSessionIsIgnored() {
        val t = tracker()
        t.noteDetail(mistakes = 5, hints = 5)
        t.start("p1", "sudoku", "easy")
        assertNull(t.finish("p1", "sudoku", "easy", true, 1)!!.mistakes)
    }

    // ---- the score on the event -------------------------------------------------------------------------------

    @Test fun aScoreTheGameReportedIsKept() {
        assertEquals(120, ResultScore.forEvent(reported = 120, isCorrect = true, sessionGain = 40))
    }

    @Test fun theSmallestScoreAGameReportsIsStillItsOwn() {
        assertEquals(1, ResultScore.forEvent(reported = 1, isCorrect = true, sessionGain = 40))
        assertEquals(5, ResultScore.forEvent(reported = 5, isCorrect = false, sessionGain = 0))
    }

    @Test fun aCorrectMultipleChoiceAnswerReportsTheScoreTheSessionAwarded() {
        assertEquals(140, ResultScore.forEvent(reported = 0, isCorrect = true, sessionGain = 140))
    }

    @Test fun aWrongAnswerReportsZero() {
        assertEquals(0, ResultScore.forEvent(reported = 0, isCorrect = false, sessionGain = 0))
        assertEquals(0, ResultScore.forEvent(reported = 0, isCorrect = false, sessionGain = 30))
    }

    @Test fun anImpossibleNegativeGainNeverReachesTheEvent() {
        assertEquals(0, ResultScore.forEvent(reported = 0, isCorrect = true, sessionGain = -5))
    }

    @Test fun detailGoesToTheMostRecentlyOpenedPuzzle() {
        val t = tracker()
        t.start("old", "sudoku", "easy")
        t.start("new", "linkup", "easy")
        t.noteDetail(mistakes = 4, hints = 1)
        val n = t.finish("new", "linkup", "easy", true, 10)!!
        val o = t.finish("old", "sudoku", "easy", true, 10)!!
        assertEquals(4, n.mistakes)
        assertNull(o.mistakes)
    }

    // ---- the flag ---------------------------------------------------------------------------------------------

    @Test fun everyFixFlagIsOffUntilSwitchedOn() {
        val store = MapFlagStore()
        for (f in GameFixFlags.Flag.values()) assertFalse(f.name, GameFixFlags.isOn(store, f))
        store.set(GameFixFlags.Flag.RESULT_TELEMETRY.key, true)
        assertTrue(GameFixFlags.isOn(store, GameFixFlags.Flag.RESULT_TELEMETRY))
        assertFalse(GameFixFlags.isOn(store, GameFixFlags.Flag.GRID_LOGIC_SOLVABLE))
    }

    private class MapFlagStore : GameFixFlags.Store {
        private val m = HashMap<String, Boolean>()
        override fun get(key: String): Boolean = m[key] ?: false
        fun set(key: String, v: Boolean) { m[key] = v }
    }
}
