package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class DigestPolicyTest {

    @Test
    fun `payload matches the server contract`() {
        // POST /api/push-preferences/digest { optedOut, fcmToken, userId?, source } (web/backend/routes/pushOptOut.routes.js)
        assertEquals(
            mapOf("optedOut" to true, "fcmToken" to "tok", "source" to "android"),
            DigestPolicy.payload(optedOut = true, token = "tok", uid = null),
        )
        assertEquals(
            mapOf("optedOut" to false, "fcmToken" to "tok", "source" to "android", "userId" to "uid123"),
            DigestPolicy.payload(optedOut = false, token = "tok", uid = "uid123"),
        )
        // An empty uid (no sign-in) is never sent: the server would answer 401 for a userId without a sign-in.
        assertFalse(DigestPolicy.payload(true, "tok", "").containsKey("userId"))
    }

    @Test
    fun `a new token is told about the setting while the digest is off or a change is still owed`() {
        assertTrue(DigestPolicy.shouldSendForToken(enabled = false, pending = false))
        assertTrue(DigestPolicy.shouldSendForToken(enabled = false, pending = true))
        assertTrue(DigestPolicy.shouldSendForToken(enabled = true, pending = true))
        // On by default with nothing owed: no request at all.
        assertFalse(DigestPolicy.shouldSendForToken(enabled = true, pending = false))
    }

    private val main = listOf(File("src/main/java/com/kreativekoala/riddleverse"), File("app/src/main/java/com/kreativekoala/riddleverse"))
        .first { it.isDirectory }

    @Test
    fun `the switch is wired to the preference and token refresh re-sends it`() {
        val settings = File(main, "Retention.kt").readText()
        assertTrue(settings.contains("R.string.digest_settings_title"))
        assertTrue(settings.contains("DigestPreference.setEnabled(context, want)"))
        assertTrue(File(main, "MyFirebaseMessagingService.kt").readText().contains("DigestPreference.onToken(this, token)"))
        assertTrue(File(main, "PushRegistration.kt").readText().contains("DigestPreference.onToken(app, token)"))
        val pref = File(main, "DigestPreference.kt").readText()
        assertTrue(pref.contains("\"https://puzzleverseai.com/api/push-preferences/digest\""))
        // On by default.
        assertTrue(pref.contains("getBoolean(K_ENABLED, true)"))
    }
}
