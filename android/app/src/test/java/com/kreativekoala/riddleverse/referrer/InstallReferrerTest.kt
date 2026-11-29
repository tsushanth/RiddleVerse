package com.kreativekoala.riddleverse.referrer

import com.kreativekoala.riddleverse.PuzzleEvent
import com.kreativekoala.riddleverse.PuzzleEventsClient
import org.junit.Assert.*
import org.junit.Test

class InstallReferrerTest {
    private fun src(raw: String?) = InstallReferrerParser.sourceOf(raw)

    @Test fun emptyOrMissingReferrerIsNone() {
        assertEquals("none", src(null))
        assertEquals("none", src(""))
        assertEquals("none", src("   "))
    }

    @Test fun playDefaultOrganicReferrer() {
        assertEquals("organic", src("utm_source=google-play&utm_medium=organic"))
    }

    @Test fun inviteIsRecognisedByMediumOrRefKey() {
        assertEquals("invite", src("utm_source=share&utm_medium=invite&utm_campaign=ref&ref=AB12CD34"))
        assertEquals("invite", src("ref=AB12CD34"))
    }

    @Test fun plainShareLink() {
        assertEquals("share", src("utm_source=share&utm_medium=app_share"))
        assertEquals("share", src("src=share"))
    }

    @Test fun adsAndOther() {
        assertEquals("ads", src("gclid=abc123&utm_medium=cpc"))
        assertEquals("ads", src("utm_medium=cpc&utm_source=google"))
        assertEquals("other", src("utm_source=newsletter&utm_medium=email"))
    }

    @Test fun urlEncodedAndMixedCaseAreHandled() {
        assertEquals("invite", src("UTM_Source%3Dshare%26utm_medium%3Dinvite"))
        assertEquals("invite", src("utm_medium=INVITE"))
    }

    @Test fun garbageNeverThrowsAndIsOther() {
        assertEquals("other", src("%%%&&=="+"x".repeat(5000)))
        assertEquals("other", src("<script>alert(1)</script>"))
    }

    @Test fun theLabelNeverContainsTheInviteCodeOrUrl() {
        val label = src("utm_medium=invite&ref=SECRETCODE&u=https://example.com")
        assertFalse(label.contains("SECRET"))
        assertTrue(label in InstallReferrerParser.LABELS)
    }

    @Test fun flagParsesOnlyAnExplicitTrue() {
        assertFalse(InstallReferrerParser.parseFlag(null))
        assertFalse(InstallReferrerParser.parseFlag("{}"))
        assertFalse(InstallReferrerParser.parseFlag("not json"))
        assertFalse(InstallReferrerParser.parseFlag("""{"install_referrer_read": "true"}"""))
        assertFalse(InstallReferrerParser.parseFlag("""{"install_referrer_read": false}"""))
        assertTrue(InstallReferrerParser.parseFlag("""{"install_referrer_read": true}"""))
    }

    @Test fun onlyOneReadPerInstallEvenAcrossRestarts() {
        val store = HashMap<String, String>()
        val state = InstallReferrerState(object : InstallReferrerState.Store {
            override fun get(key: String) = store[key]
            override fun put(key: String, value: String) { store[key] = value }
        })
        assertTrue(state.shouldRead())
        state.record("share")
        assertFalse(state.shouldRead())
        assertEquals("share", state.source())
        val restarted = InstallReferrerState(object : InstallReferrerState.Store {
            override fun get(key: String) = store[key]
            override fun put(key: String, value: String) { store[key] = value }
        })
        assertFalse(restarted.shouldRead())
        assertEquals("share", restarted.source())
    }

    @Test fun anUnknownLabelIsNotRecorded() {
        val store = HashMap<String, String>()
        val state = InstallReferrerState(object : InstallReferrerState.Store {
            override fun get(key: String) = store[key]
            override fun put(key: String, value: String) { store[key] = value }
        })
        state.record("ref=ABC123")
        assertEquals("other", state.source())
    }

    @Test fun eventClientAcceptsTheEventAsAnInstallLevelChannelEvent() {
        val sent = ArrayList<String>()
        val c = PuzzleEventsClient("inst", "1", send = { body, _ -> sent.add(body); 202 })
        val ev = PuzzleEvent("install_referrer", "app", sessionId = "s", ts = 1L, channel = "invite")
        c.enqueue(ev)
        assertEquals(1, c.size)
        c.flush(force = true)
        assertTrue(sent.single().contains("\"type\":\"install_referrer\""))
        assertTrue(sent.single().contains("\"channel\":\"invite\""))
        // a raw referrer string is dropped by the channel sanitiser, never sent
        val c2 = PuzzleEventsClient("inst", "1", send = { body, _ -> sent.add(body); 202 })
        c2.enqueue(PuzzleEvent("install_referrer", "app", sessionId = "s", ts = 1L, channel = "ref=AB&u=http://x"))
        c2.flush(force = true)
        assertFalse(sent.last().contains("ref=AB"))
    }

    @Test fun onlyYoungInstallsAreEligible() {
        val day = 24 * 3600 * 1000L
        val now = 100 * day
        assertTrue(InstallReferrerParser.eligible(now - 1 * day, now))
        assertTrue(InstallReferrerParser.eligible(now - 7 * day, now))
        assertFalse(InstallReferrerParser.eligible(now - 8 * day, now))
        assertFalse(InstallReferrerParser.eligible(now + day, now)) // clock skew
    }
}
