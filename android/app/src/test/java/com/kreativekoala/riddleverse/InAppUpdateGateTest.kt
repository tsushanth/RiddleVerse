package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InAppUpdateGateTest {
    private val day = 24 * 3600 * 1000L
    private class Mem : UpdateStore {
        val m = HashMap<String, String>()
        override fun get(key: String) = m[key]
        override fun put(key: String, value: String) { m[key] = value }
    }
    private var now = 100 * day + 10 * 3600 * 1000L
    private fun gate(store: UpdateStore = Mem(), offset: Long = 0L) = InAppUpdateGate(store, clock = { now }, offsetMs = { offset })

    @Test fun firstSeenIsRecordedOnceAndSurvivesRestart() {
        val store = Mem()
        gate(store).noteAppOpen()
        val first = now
        now += 3 * day
        gate(store).noteAppOpen()
        assertEquals(first, gate(store).snapshot(190).firstSeenMs)
    }

    @Test fun openDaysCountSeparateLocalDays() {
        val g = gate()
        g.noteAppOpen(); g.noteAppOpen()
        assertEquals(1, g.snapshot(190).openDays)
        now += 3600 * 1000L // same day
        g.noteAppOpen()
        assertEquals(1, g.snapshot(190).openDays)
        now += day
        g.noteAppOpen()
        assertEquals(2, g.snapshot(190).openDays)
    }

    @Test fun localMidnightSeparatesDaysNotUtc() {
        val offset = -8 * 3600 * 1000L
        val g = gate(offset = offset)
        now = 100 * day + 7 * 3600 * 1000L  // 23:00 local on day 99
        g.noteAppOpen()
        now += 2 * 3600 * 1000L             // 01:00 local on day 100
        g.noteAppOpen()
        assertEquals(2, g.snapshot(190).openDays)
    }

    @Test fun recordPromptCountsPerAvailableVersionAndResetsForANewOne() {
        val g = gate()
        g.noteAppOpen()
        assertEquals(0, g.snapshot(190).promptsForAvailable)
        g.recordPrompt(190)
        assertEquals(now, g.snapshot(190).lastPromptMs)
        g.recordPrompt(190)
        assertEquals(2, g.snapshot(190).promptsForAvailable)
        assertEquals(0, g.snapshot(191).promptsForAvailable)
        // The 7 day wait spans versions: a new release does not restart the clock.
        assertEquals(now, g.snapshot(191).lastPromptMs)
    }

    @Test fun completionIsReportedOnceAfterAnAcceptedUpdateLandsOnThisBuild() {
        val store = Mem()
        val g = gate(store)
        g.recordAccepted(190)
        assertFalse(g.takeCompleted(currentVersion = 188))
        assertTrue(gate(store).takeCompleted(currentVersion = 190))
        assertFalse(gate(store).takeCompleted(currentVersion = 190))
    }

    @Test fun completionNeverFiresWithoutAnAcceptedPrompt() {
        assertFalse(gate().takeCompleted(currentVersion = 999))
    }

    @Test fun aPendingDialogIsRememberedAcrossProcessesAndSpentOnRead() {
        val store = Mem()
        gate(store).recordPending(190)
        val g = gate(store)           // a new process, the same storage
        assertEquals(190, g.takePending())
        assertEquals(0, g.takePending())
        assertEquals(0, gate().takePending())
    }

    @Test fun restartOffersAreCountedPerDownloadedVersion() {
        val g = gate()
        assertNull(g.restartState(190).lastOfferMs)
        g.recordRestartOffered(190)
        assertEquals(now, g.restartState(190).lastOfferMs)
        assertEquals(1, g.restartState(190).offers)
        assertEquals(0, g.restartState(191).offers)
    }

    @Test fun corruptStoredValuesAreIgnored() {
        val store = Mem()
        store.m["upd_days"] = "x,,9"; store.m["upd_first_seen"] = "nope"; store.m["upd_last_prompt"] = ""
        val s = gate(store).snapshot(190)
        assertNull(s.firstSeenMs); assertNull(s.lastPromptMs)
        assertEquals(1, s.openDays)
    }
}
