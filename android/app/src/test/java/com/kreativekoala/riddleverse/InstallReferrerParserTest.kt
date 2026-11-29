package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mirrors the backend's parseInstallReferrer (web/backend/services/sharePage.js): keep the two in step. */
class InstallReferrerParserTest {
    private val id = "3f2c9a54-1111-4222-8333-444455556666"

    @Test fun shareReferrer_withGame_roundTrips() {
        val r = InstallReferrerParser.parse("utm_source=rv_share&utm_medium=whatsapp&utm_campaign=custom_game&utm_content=$id")
        assertEquals(InstallReferrerParser.ShareReferrer("whatsapp", id), r)
    }

    @Test fun shareReferrer_withoutGame_keepsTheChannel() {
        assertEquals(InstallReferrerParser.ShareReferrer("telegram", null),
            InstallReferrerParser.parse("utm_source=rv_share&utm_medium=telegram&utm_campaign=custom_game"))
    }

    @Test fun encodedReferrer_isDecodedOnce() {
        val enc = java.net.URLEncoder.encode("utm_source=rv_share&utm_medium=telegram&utm_content=$id", "UTF-8")
        assertEquals(InstallReferrerParser.ShareReferrer("telegram", id), InstallReferrerParser.parse(enc))
    }

    @Test fun badChannelOrGameId_areReplacedNotTrusted() {
        assertEquals(InstallReferrerParser.ShareReferrer("other", null),
            InstallReferrerParser.parse("utm_source=rv_share&utm_medium=Bad%20Chan&utm_content=nope"))
        assertEquals(InstallReferrerParser.ShareReferrer("other", null),
            InstallReferrerParser.parse("utm_source=rv_share&utm_medium=${"x".repeat(25)}&utm_content=../../x"))
    }

    @Test fun otherSources_andGarbage_areNotShares() {
        for (raw in listOf(null, "", "garbage", "utm_source=google-play&utm_medium=organic", "utm_source=facebook_ads&utm_campaign=x", "x".repeat(5000))) {
            assertNull(raw.toString().take(20), InstallReferrerParser.parse(raw))
        }
    }

    @Test fun eventChannel_isAlwaysAValidLabel() {
        val r = InstallReferrerParser.parse("utm_source=rv_share&utm_medium=telegram")!!
        assertTrue(PuzzleEventsClient.sanitizeChannel(r.channel) == r.channel)
    }
}
