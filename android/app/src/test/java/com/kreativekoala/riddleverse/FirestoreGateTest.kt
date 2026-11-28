package com.kreativekoala.riddleverse

import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.FirebaseFirestoreException.Code
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Firestore is optional: quota, outage and slow answers must cost a feature, never a screen. Fakes only, no network. */
class FirestoreGateTest {
    private var now = 1_000_000L
    private fun breaker() = FirestoreBreaker(clock = { now })

    @Before fun fresh() = FirestoreGate.resetForTests()

    @Test fun classifiesQuotaUnavailableDeadlineAndEverythingElse() {
        assertEquals(FsFailure.QUOTA, classifyFirestoreFailure("RESOURCE_EXHAUSTED", "Quota exceeded."))
        assertEquals(FsFailure.QUOTA, classifyFirestoreFailure(null, "8 RESOURCE_EXHAUSTED: Quota exceeded."))
        assertEquals(FsFailure.UNAVAILABLE, classifyFirestoreFailure("UNAVAILABLE", null))
        assertEquals(FsFailure.DEADLINE, classifyFirestoreFailure("DEADLINE_EXCEEDED", null))
        assertEquals(FsFailure.OTHER, classifyFirestoreFailure("PERMISSION_DENIED", "Missing or insufficient permissions."))
        assertEquals(FsFailure.QUOTA, classifyFirestoreFailure(FirebaseFirestoreException("x", Code.RESOURCE_EXHAUSTED)))
    }

    @Test fun aQuotaErrorOpensTheBreakerAtOnce() {
        val b = breaker()
        assertTrue(b.allows())
        b.failure(FsFailure.QUOTA)
        assertTrue(b.isOpen)
        assertFalse(b.allows())
        now += 59_000
        assertFalse(b.allows())
    }

    @Test fun afterTheWindowOneProbeGoesThroughAndSuccessCloses() {
        val b = breaker()
        b.failure(FsFailure.QUOTA)
        now += 61_000
        assertTrue(b.allows())      // the probe
        assertFalse(b.allows())     // only one at a time
        b.success()
        assertFalse(b.isOpen)
        assertTrue(b.allows())
    }

    @Test fun aFailedProbeReopensForTwiceAsLong() {
        val b = breaker()
        b.failure(FsFailure.QUOTA)
        now += 61_000
        assertTrue(b.allows())
        b.failure(FsFailure.QUOTA)
        now += 61_000
        assertFalse(b.allows())     // 120 s window now
        now += 60_000
        assertTrue(b.allows())
    }

    @Test fun outagesOpenItOnlyAfterThreeInARowAndASuccessResetsTheRun() {
        val b = breaker()
        b.failure(FsFailure.UNAVAILABLE); b.failure(FsFailure.DEADLINE)
        assertFalse(b.isOpen)
        b.success()
        b.failure(FsFailure.UNAVAILABLE); b.failure(FsFailure.UNAVAILABLE)
        assertFalse(b.isOpen)
        b.failure(FsFailure.DEADLINE)
        assertTrue(b.isOpen)
    }

    @Test fun anAnsweredErrorLikePermissionDeniedIsNotAnOutage() {
        val b = breaker()
        repeat(10) { b.failure(FsFailure.OTHER) }
        assertFalse(b.isOpen)
    }

    @Test fun readReturnsNullInsteadOfThrowingWhenFirestoreRefuses() = runBlocking {
        val r = FirestoreGate.read { throw FirebaseFirestoreException("Quota exceeded.", Code.RESOURCE_EXHAUSTED) }
        assertNull(r)
        assertTrue(FirestoreGate.isOpen())
    }

    @Test fun readDoesNotCallFirestoreAtAllWhileTheBreakerIsOpen() = runBlocking {
        FirestoreGate.read { throw FirebaseFirestoreException("Quota exceeded.", Code.RESOURCE_EXHAUSTED) }
        var calls = 0
        repeat(25) { assertNull(FirestoreGate.read { calls += 1; "x" }) }
        assertEquals(0, calls)
        assertTrue(FirestoreGate.skipped >= 25)
    }

    @Test fun readGivesUpOnACallThatNeverAnswersInsteadOfHoldingTheScreen() = runBlocking {
        // The ranking card on the completion screen waits on this: a read that never returns must not mean a spinner forever.
        val t0 = System.currentTimeMillis()
        assertNull(FirestoreGate.read(timeoutMs = 80) { awaitCancellation() })
        assertTrue(System.currentTimeMillis() - t0 < 2_000)
    }

    @Test fun readReturnsTheValueWhenFirestoreWorks() = runBlocking {
        assertEquals("ok", FirestoreGate.read { "ok" })
        assertFalse(FirestoreGate.isOpen())
    }

    @Test fun threeTimeoutsInARowStopFurtherCalls() = runBlocking {
        repeat(3) { FirestoreGate.read(timeoutMs = 20) { awaitCancellation() } }
        var calls = 0
        assertNull(FirestoreGate.read { calls += 1; "x" })
        assertEquals(0, calls)
    }

    private class MemStore : LastKeyStore {
        var value: String? = null
        override fun get() = value
        override fun put(value: String?) { this.value = value }
    }

    @Test fun activeUserCountersWriteOncePerUserPerDay() {
        val once = OncePerKey()
        assertTrue(once.first("2026-11-28:u1"))
        repeat(5) { assertFalse(once.first("2026-11-28:u1")) }     // each foreground used to be 2 more writes
        assertTrue(once.first("2026-11-29:u1"))
        once.forget("2026-11-29:u1")                                  // the write failed: try again next time
        assertTrue(once.first("2026-11-29:u1"))
    }

    @Test fun aColdStartOnTheSameDayDoesNotWriteAgain() {
        val saved = MemStore()                                        // SharedPreferences: survives the process
        assertTrue(OncePerKey(saved).first("2026-11-28:u1"))
        repeat(3) { assertFalse("launch $it", OncePerKey(saved).first("2026-11-28:u1")) }   // three more cold starts the same day
        assertTrue(OncePerKey(saved).first("2026-11-29:u1"))          // the next day writes once
        assertFalse(OncePerKey(saved).first("2026-11-29:u1"))
    }

    @Test fun theMonthlyDocumentIsWrittenOncePerMonthAcrossRestarts() {
        val saved = MemStore()
        assertTrue(OncePerKey(saved).first("2026-11:u1"))
        repeat(30) { assertFalse(OncePerKey(saved).first("2026-11:u1")) }
        assertTrue(OncePerKey(saved).first("2026-12:u1"))
    }

    @Test fun aTransientFailureLetsTheNextLaunchTryAgainAcrossRestarts() {
        val saved = MemStore()
        val first = OncePerKey(saved)
        assertTrue(first.first("2026-11-28:u1"))
        first.forget("2026-11-28:u1")
        assertTrue(OncePerKey(saved).first("2026-11-28:u1"))
    }

    @Test fun afterBeingOfflineFailedProbesNeverKeepTheBreakerClosedForMoreThanFiveMinutes() {
        val b = breaker()
        b.failure(FsFailure.QUOTA)
        repeat(8) { now += 6 * 60_000; assertTrue("probe $it", b.allows()); b.failure(FsFailure.QUOTA) }   // doubling would be 30 min by now
        now += 5 * 60_000 + 1
        assertTrue(b.allows())
    }
}
