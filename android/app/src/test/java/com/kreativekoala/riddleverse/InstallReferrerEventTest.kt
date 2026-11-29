package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class InstallReferrerEventTest {
    private val sent = mutableListOf<String>()
    private fun client(enabled: Boolean = true) = PuzzleEventsClient("inst-1", "1.0", send = { b, _ -> sent += b; 202 },
        clock = { 1L }, enabled = { enabled })

    @Test fun installReferrer_isSentWithAppPuzzleTypeAndChannel() {
        val c = client()
        c.enqueue(PuzzleEvent("install_referrer", "anything", null, "s", ts = 5, channel = "telegram"))
        c.flush()
        assertEquals(
            """{"installId":"inst-1","platform":"android","appVersion":"1.0","events":[{"type":"install_referrer","puzzleType":"app","sessionId":"s","channel":"telegram","ts":5}]}""",
            sent[0],
        )
    }

    @Test fun installReferrer_dropsABadChannelLabelAndNeverCarriesAGameId() {
        val c = client()
        c.enqueue(PuzzleEvent("install_referrer", "app", null, "s", ts = 5, channel = "Bad Label!"))
        c.flush()
        assertTrue(sent[0], !sent[0].contains("Bad"))
        assertTrue(sent[0], !sent[0].contains("channel"))
    }

    @Test fun existingChannelEvents_areUnchanged() {
        val c = client()
        c.enqueue(PuzzleEvent("share_sent", "custom", null, "s", ts = 5, channel = "whatsapp"))
        c.flush()
        assertTrue(sent[0], sent[0].contains("\"type\":\"share_sent\",\"puzzleType\":\"custom\""))
    }
}

class InstallReferrerReaderDecisionTest {
    private val day = 24 * 3600 * 1000L
    @Test fun readsOnlyForARecentInstallThatIsNotDoneAndOnlyWhenEnabled() {
        val now = 100 * day
        assertTrue(InstallReferrerReader.shouldRead(true, false, now - 1, now))
        assertTrue(InstallReferrerReader.shouldRead(true, false, now - FunnelState.LEGACY_AFTER_MS, now))
        assertTrue(!InstallReferrerReader.shouldRead(true, false, now - FunnelState.LEGACY_AFTER_MS - 1, now))
        assertTrue(!InstallReferrerReader.shouldRead(true, true, now - 1, now))
        assertTrue(!InstallReferrerReader.shouldRead(false, false, now - 1, now))
    }
}
