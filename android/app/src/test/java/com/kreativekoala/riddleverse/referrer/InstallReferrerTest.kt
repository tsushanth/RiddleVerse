package com.kreativekoala.riddleverse.referrer

import com.kreativekoala.riddleverse.PuzzleEvent
import com.kreativekoala.riddleverse.PuzzleEventsClient
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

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

    @Test fun inviteIsRecognisedByMediumOnly() {
        assertEquals("invite", src("utm_source=share&utm_medium=invite&utm_campaign=ref&ref=AB12CD34"))
        assertEquals("invite", src("utm_medium=invite"))
        // a bare ref= parameter on someone else's link is not an invite (nothing in the app produces one yet)
        assertEquals("other", src("ref=AB12CD34"))
        assertEquals("other", src("utm_source=partner&ref=xyz"))
    }

    @Test fun sharedGameLinkIsShare() {
        val id = "3f2c9a54-1111-4222-8333-444455556666"
        assertEquals("share", src("utm_source=rv_share&utm_medium=telegram&utm_campaign=custom_game&utm_content=$id"))
        assertEquals("share", src("utm_source=rv_share&utm_medium=whatsapp&utm_campaign=custom_game"))
        // not a substring match
        assertEquals("other", src("utm_source=not_rv_share&utm_medium=telegram"))
    }

    @Test fun webPlayPageLinkIsWeb() {
        assertEquals("web", src("utm_source=web&utm_medium=play_page&utm_campaign=sudoku"))
        assertEquals("web", src("utm_source=web&utm_medium=play_page&utm_campaign=index"))
        assertEquals("other", src("utm_source=website&utm_medium=play_page"))
    }

    @Test fun playWithoutCampaignDataIsNoneNotOther() {
        assertEquals("none", src("utm_source=(not%20set)&utm_medium=(not%20set)"))
        assertEquals("none", src("utm_source=(not set)&utm_medium=(not set)"))
        // only when BOTH are unset; one unset field is not "no data"
        assertEquals("other", src("utm_source=(not set)&utm_medium=email"))
    }

    @Test fun aValueEncodedTwiceIsDecodedTwice() {
        // utm_source%253Drv_share... is utm_source%3Drv_share... encoded once more; one decode would leave no "=" in it
        assertEquals("share", src("utm_source%253Drv_share%2526utm_medium%253Dwhatsapp%2526utm_campaign%253Dcustom_game"))
        assertEquals("web", src("utm_source%253Dweb%2526utm_medium%253Dplay_page"))
    }

    @Test fun anEncodedAmpersandInsideAValueDoesNotStartANewParameter() {
        // utm_campaign carries "x&utm_medium=cpc" as DATA: it must not turn this into an ad install
        assertEquals("other", src("utm_source=newsletter&utm_campaign=x%26utm_medium%3Dcpc"))
    }

    @Test fun overlongReferrerIsOtherNotATruncatedParse() {
        assertEquals("other", src("utm_source=rv_share&utm_content=" + "x".repeat(1100)))
    }

    // ---- the shared scheme: web/backend/test/fixtures/install-referrer-labels.json (docs/install-referrer.md) ----

    private fun fixture(): JSONObject {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            val f = File(dir, "web/backend/test/fixtures/install-referrer-labels.json")
            if (f.isFile) return JSONObject(f.readText())
            dir = dir.parentFile
        }
        fail("install-referrer-labels.json not found above ${System.getProperty("user.dir")}")
        throw IllegalStateException()
    }

    @Test fun theLabelSetIsTheOneInTheSharedFixture() {
        val labels = fixture().getJSONArray("labels")
        val fromFixture = (0 until labels.length()).map { labels.getString(it) }.toSet()
        assertEquals(fromFixture, InstallReferrerParser.LABELS)
    }

    @Test fun everySharedFixtureCaseGetsItsLabel() {
        val cases = fixture().getJSONArray("cases")
        assertTrue("fixture has cases", cases.length() >= 25)
        val seen = HashSet<String>()
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val raw: String? = if (c.isNull("referrer")) null else c.getString("referrer")
            val want = c.getString("label")
            assertEquals(c.getString("name"), want, src(raw))
            seen += want
        }
        // every label is exercised by at least one case, so a label cannot be added to the set without a test
        assertEquals(InstallReferrerParser.LABELS, seen)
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
        assertEquals("invite", label)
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
