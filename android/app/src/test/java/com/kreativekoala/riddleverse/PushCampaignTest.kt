package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PushCampaignTest {
    private val sent = mutableListOf<String>()
    private fun client() = PuzzleEventsClient("inst-1", "1.2.3", send = { b, _ -> sent += b; 202 }, clock = { 1_000_000L })

    // ---- reading a tapped or received campaign push ----

    @Test fun a_campaign_push_is_recognised_with_its_campaign_and_target() {
        val open = PushCampaign.parse("campaign", "c_launch1", "daily")!!
        assertEquals("c_launch1", open.campaignId)
        assertEquals(PushCampaign.Target.DAILY, open.target)
        assertEquals(PushCampaign.Target.NEWEST_GAME, PushCampaign.parse("campaign", "c_launch1", "newest_game")!!.target)
    }

    @Test fun other_pushes_are_not_campaign_pushes() {
        assertNull(PushCampaign.parse(null, "c1", "daily"))
        assertNull(PushCampaign.parse("daily_reminder", "c1", "daily"))
        assertNull(PushCampaign.parse("remix_digest", null, null))
    }

    @Test fun an_unknown_or_missing_target_opens_home_and_a_bad_campaign_id_is_dropped() {
        assertEquals(PushCampaign.Target.HOME, PushCampaign.parse("campaign", "c1", null)!!.target)
        assertEquals(PushCampaign.Target.HOME, PushCampaign.parse("campaign", "c1", "https://evil.example")!!.target)
        assertNull(PushCampaign.parse("campaign", "Has Space!", "daily")!!.campaignId)
        assertNull(PushCampaign.parse("campaign", "x".repeat(25), "daily")!!.campaignId)
        assertEquals("c_up", PushCampaign.parse("campaign", "C_UP", "daily")!!.campaignId)
    }

    // ---- telemetry: aggregate events, the campaign id in channel, nothing else ----

    @Test fun push_opened_and_push_received_are_app_level_events_with_the_campaign_in_channel() {
        val c = client()
        c.enqueue(PuzzleEvent("push_opened", "anything", null, "s", ts = 1L, channel = "c_launch1", score = 9, errorMessage = "a@b.co"))
        c.enqueue(PuzzleEvent("push_received", "app", null, "s", ts = 2L, channel = "c_launch1"))
        assertEquals(2, c.flush())
        val body = sent.single()
        assertTrue(body, body.contains("""{"type":"push_opened","puzzleType":"app","sessionId":"s","channel":"c_launch1","ts":1}"""))
        assertTrue(body, body.contains("""{"type":"push_received","puzzleType":"app","sessionId":"s","channel":"c_launch1","ts":2}"""))
        assertFalse(body.contains("a@b.co"))
    }

    @Test fun a_campaign_id_that_is_not_a_short_slug_is_not_sent() {
        val c = client()
        c.enqueue(PuzzleEvent("push_opened", "app", null, "s", ts = 1L, channel = "not a slug!"))
        c.flush()
        assertFalse(sent.single().contains("channel"))
    }

    // ---- registration: install id, notification state, refresh on open ----

    @Test fun registration_carries_the_install_id_the_language_and_whether_notifications_are_on() {
        val p = PushRegistration.payload("a@b.c", "uid", "tok", "de", reminderChosen = false, installId = "inst-abc12345", notificationsEnabled = false)
        assertEquals("inst-abc12345", p["installId"])
        assertEquals("de", p["language"])
        assertEquals(false, p["notificationsEnabled"])
        val bare = PushRegistration.payload("a@b.c", "uid", "tok", "de", reminderChosen = false)
        assertFalse("installId" in bare)
        assertFalse("notificationsEnabled" in bare)
    }

    @Test fun the_token_is_registered_again_on_a_new_account_or_after_twelve_hours_never_on_every_call() {
        val h = 3600_000L
        assertTrue(PushRegistration.shouldRegister(lastSentAtMs = 0L, nowMs = 5 * h, accountChanged = false))   // never sent in this process
        assertTrue(PushRegistration.shouldRegister(lastSentAtMs = 1L, nowMs = 1L + 13 * h, accountChanged = false))
        assertFalse(PushRegistration.shouldRegister(lastSentAtMs = 1L, nowMs = 1L + 11 * h, accountChanged = false))
        assertTrue(PushRegistration.shouldRegister(lastSentAtMs = 1L, nowMs = 2L, accountChanged = true))
        assertTrue(PushRegistration.shouldRegister(lastSentAtMs = 1L + 5 * h, nowMs = 1L, accountChanged = false)) // clock went backwards
    }

    // ---- the newest game for the newest_game target ----

    @Test fun the_newest_game_is_the_first_game_id_in_the_browse_answer() {
        val id1 = "3f2b1c9e-7a44-4d1e-9a31-0c5d2b8e6f10"
        val id2 = "aaaaaaaa-7a44-4d1e-9a31-0c5d2b8e6f10"
        val body = """{"games":[{"id":"$id1","title":"A","creator_id":"11111111-7a44-4d1e-9a31-0c5d2b8e6f10"},{"id":"$id2","title":"B"}],"total":2}"""
        assertEquals(id1, PushCampaign.firstGameId(body))
    }

    @Test fun no_game_id_when_the_answer_is_empty_malformed_or_not_an_id() {
        assertNull(PushCampaign.firstGameId("""{"games":[]}"""))
        assertNull(PushCampaign.firstGameId("not json"))
        assertNull(PushCampaign.firstGameId(null))
        assertNull(PushCampaign.firstGameId("""{"games":[{"id":"../../etc"}]}"""))
        assertNull(PushCampaign.firstGameId("""{"games":[{"creator_id":"3f2b1c9e-7a44-4d1e-9a31-0c5d2b8e6f10"}]}"""))
    }

    // ---- the permission prompt stays out of launch ----

    @Test fun only_the_reminder_offer_and_settings_ask_for_the_notification_permission() {
        val src = File("src/main/java/com/kreativekoala/riddleverse")
        val askers = src.walkTopDown().filter { it.isFile && it.extension == "kt" }
            .filter { it.readText().contains("launch(android.Manifest.permission.POST_NOTIFICATIONS)") }
            .map { it.name }.toSet()
        assertEquals(setOf("Retention.kt"), askers)
        for (launchFile in listOf("MainActivity.kt", "MyApplication.kt", "AppStartup.kt", "MyFirebaseMessagingService.kt", "PushRegistration.kt")) {
            val f = File(src, launchFile)
            if (f.exists()) assertFalse("$launchFile must not ask at launch", f.readText().contains("RequestPermission"))
        }
    }
}
