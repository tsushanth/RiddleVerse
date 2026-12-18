package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** content_pack_id on puzzle events: only the four puzzle result events carry it, only a short [a-z0-9_] id, never anything else. */
class PuzzleEventsPackTest {
    private val sent = mutableListOf<String>()
    private fun client() = PuzzleEventsClient("inst-1", "1.2.3", send = { b, _ -> sent += b; 202 }, clock = { 1_000L })
    private fun ev(type: String, pack: String?, pt: String = "riddles") = PuzzleEvent(type, pt, "Easy", "s1", ts = 1_000L, pack = pack)

    @Test fun packIdWhitelist() {
        assertEquals("riddles_fr_a", PuzzleEventsClient.sanitizePack(" Riddles_FR_a "))
        assertNull(PuzzleEventsClient.sanitizePack("a-b"))
        assertNull(PuzzleEventsClient.sanitizePack("x".repeat(33)))
        assertNull(PuzzleEventsClient.sanitizePack("a@b.com"))
        assertNull(PuzzleEventsClient.sanitizePack(""))
        assertNull(PuzzleEventsClient.sanitizePack(null))
    }

    @Test fun startCompleteFailAbandonCarryThePack() {
        val c = client()
        listOf("start", "complete", "fail", "abandon").forEach { c.enqueue(ev(it, "starter10_en")) }
        c.flush()
        assertEquals(4, Regex("\"contentPackId\":\"starter10_en\"").findAll(sent[0]).count())
    }

    @Test fun otherEventTypesAndBadIdsNeverCarryIt() {
        val c = client()
        c.enqueue(ev("hint", "starter10_en")); c.enqueue(ev("error", "starter10_en")); c.enqueue(ev("start", "bad id!")); c.enqueue(ev("start", null))
        c.flush()
        assertFalse(sent[0].contains("contentPackId"))
    }

    @Test fun existingBodyShapeIsUnchangedWithoutAPack() {
        val c = client(); c.enqueue(PuzzleEvent("start", "sudoku", "Hard", "s1", ts = 1_000L)); c.flush()
        assertTrue(sent[0].endsWith("""{"type":"start","puzzleType":"sudoku","difficulty":"hard","sessionId":"s1","ts":1000}]}"""))
    }
}
