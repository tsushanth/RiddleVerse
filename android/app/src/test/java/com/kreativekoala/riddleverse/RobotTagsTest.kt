package com.kreativekoala.riddleverse

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Owner order 2026-12-25: puzzle-event batches carry the device facts (RatingKit DeviceTags) as top-level keys. */
class RobotTagsTest {
    private val ev = PuzzleEvent(type = "start", puzzleType = "sudoku", sessionId = "s1", ts = 1L)

    @Test fun deviceFactsAreTopLevelKeys() {
        val c = PuzzleEventsClient("inst-1", "214.0", send = { _, _ -> 202 },
            device = { mapOf("device_model" to "OnePlus OnePlus8Pro", "sdk_int" to 30, "installer" to null, "robot_suspect" to true, "prtest" to false, "robot_reason" to "model", "Bad Key" to "x") })
        val j = JSONObject(c.buildBody(listOf(ev)))
        assertEquals("OnePlus OnePlus8Pro", j.getString("device_model"))
        assertEquals(30, j.getInt("sdk_int"))
        assertTrue(j.isNull("installer"))
        assertTrue(j.getBoolean("robot_suspect"))
        assertFalse(j.getBoolean("prtest"))
        assertEquals("model", j.getString("robot_reason"))
        assertFalse(j.has("Bad Key"))
        assertEquals("inst-1", j.getString("installId"))
        assertEquals(1, j.getJSONArray("events").length())
    }

    @Test fun aThrowingSupplierAddsNothing() {
        val c = PuzzleEventsClient("inst-1", "214.0", send = { _, _ -> 202 }, device = { throw IllegalStateException() })
        assertFalse(JSONObject(c.buildBody(listOf(ev))).has("device_model"))
    }
}
