package com.kreativekoala.riddleverse

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Memory Match used to record every finished round as a win, even one lost on hearts. */
class RoundOutcomeRelayTest {

    @Test fun lostRoundIsPassedThroughAsALoss() {
        val relay = RoundOutcomeRelay()
        relay.record(false)
        assertFalse(relay.take())
    }

    @Test fun wonRoundIsPassedThroughAsAWin() {
        val relay = RoundOutcomeRelay()
        relay.record(true)
        assertTrue(relay.take())
    }

    @Test fun resultIsClearedAfterEachRound() {
        val relay = RoundOutcomeRelay()
        relay.record(true)
        assertTrue(relay.take())
        assertFalse("no result reported for the next round is not a win", relay.take())
    }

    @Test fun lastReportedResultWins() {
        val relay = RoundOutcomeRelay()
        relay.record(true)
        relay.record(false)
        assertFalse(relay.take())
    }
}
