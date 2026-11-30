package com.kreativekoala.riddleverse

import android.app.Activity
import android.app.Application
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The flag-off guarantee for the staged push campaign client, on the real code with a real SharedPreferences: with the remote
 * flag `push_campaign` off (the default) nothing is stored, no event is made, no token registration is started or changed, no
 * install id or notification state is read or sent, and a campaign push or tap is treated as any other. The "on" tests show
 * the same calls do act once the flag is on, so the "off" checks are not vacuous.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PushCampaignOffTest {
    private lateinit var app: Application
    private val events = mutableListOf<PuzzleEvent>()
    private var registrations = 0

    private fun flagPrefsFile() = File(File(app.applicationInfo.dataDir, "shared_prefs"), "push_campaign_v1.xml")
    private fun flagPrefs() = app.getSharedPreferences("push_campaign_v1", Context.MODE_PRIVATE)
    private fun fileSays(vararg extra: String) = "{" + (listOf("\"supporter_offer\": false") + extra).joinToString(", ") + "}"
    private val ON = "\"push_campaign\": true"
    private val INSTALL = "\"push_campaign_install_id\": true"
    private val H = 3600_000L

    @Before fun setUp() {
        app = ApplicationProvider.getApplicationContext()
        PushCampaignFlag.resetForTest()
        PushRegistration.resetForTest()
        PuzzleEvents.pushSink = { events += it }
        events.clear(); registrations = 0
        PushRegistration.uidProvider = { "uid-1" }
        PushRegistration.registerAction = { registrations++ }
        PushRegistration.clock = { 100 * H }
        // Robolectric gives every test a fresh data directory, so the preferences file below only exists if the code created it.
    }

    private fun turnOn(vararg extra: String) {
        PushCampaignFlag.applyFlagsBody(app, fileSays(ON, *extra))
        assertTrue(PushCampaignFlag.isOn(app))
    }

    private fun assertNothingStored() {
        assertTrue("events: $events", events.isEmpty())
        assertTrue("registrations: $registrations", registrations == 0)
        assertTrue("prefs: ${flagPrefs().all}", flagPrefs().all.isEmpty())
    }

    // ---- what counts as "on" ----

    @Test fun onlyTheJsonValueTrueSwitchesAnythingOn() {
        assertEquals(PushCampaignFlags(), PushCampaignFlags.parse(null))
        assertEquals(PushCampaignFlags(), PushCampaignFlags.parse("not json at all"))
        assertEquals(PushCampaignFlags(), PushCampaignFlags.parse("{}"))
        assertEquals(PushCampaignFlags(), PushCampaignFlags.parse("""{"push_campaign": false}"""))
        for (v in listOf("\"true\"", "1", "null", "\"on\"", "[true]", "{}")) {
            assertEquals(v, PushCampaignFlags(), PushCampaignFlags.parse("""{"push_campaign": $v, "push_campaign_install_id": $v}"""))
        }
        assertEquals(PushCampaignFlags(campaign = true), PushCampaignFlags.parse("""{"push_campaign": true}"""))
        assertEquals(PushCampaignFlags(campaign = true, installId = true), PushCampaignFlags.parse("""{"push_campaign": true, "push_campaign_install_id": true}"""))
    }

    @Test fun theInstallIdSwitchDoesNothingWithoutTheCampaignSwitch() {
        assertEquals(PushCampaignFlags(), PushCampaignFlags.parse("""{"push_campaign_install_id": true}"""))
        assertEquals(PushCampaignFlags(), PushCampaignFlags.parse("""{"push_campaign": false, "push_campaign_install_id": true}"""))
    }

    // ---- off: nothing stored, nothing read from the network, nothing scheduled ----

    @Test fun offIsTheDefaultAndReadingItCreatesNoFile() {
        assertFalse(PushCampaignFlag.isOn(app))
        assertEquals(PushCampaignFlags(), PushCampaignFlag.flags(app))
        assertFalse("prefs file was created", flagPrefsFile().exists())
        assertNothingStored()
    }

    @Test fun aFlagFileThatSaysNothingAboutPushStoresNothing() {
        PushCampaignFlag.applyFlagsBody(app, fileSays())
        PushCampaignFlag.applyFlagsBody(app, fileSays("\"push_campaign\": false"))
        PushCampaignFlag.applyFlagsBody(app, fileSays("\"push_campaign\": \"true\""))
        PushCampaignFlag.applyFlagsBody(app, fileSays(INSTALL))
        PushCampaignFlag.applyFlagsBody(app, null)
        PushCampaignFlag.applyFlagsBody(app, "<html>502 bad gateway</html>")
        assertFalse(PushCampaignFlag.isOn(app))
        assertFalse("prefs file was created", flagPrefsFile().exists())
        assertNothingStored()
    }

    @Test fun aFailedFetchKeepsTheLastValueButAnUnreadableAnswerFailsSafeToOff() {
        turnOn()
        PushCampaignFlag.applyFlagsBody(app, null) // no answer at all: keep what we had
        assertTrue(PushCampaignFlag.isOn(app))
        PushCampaignFlag.applyFlagsBody(app, "<html>200 from a captive portal</html>") // an answer that is not the flag file: off
        assertFalse(PushCampaignFlag.isOn(app))
    }

    @Test fun pullingTheFlagBackRemovesWhatWasStored() {
        turnOn(INSTALL)
        assertTrue(PushCampaignFlag.flags(app).installId)
        PushCampaignFlag.applyFlagsBody(app, fileSays("\"push_campaign\": false"))
        assertFalse(PushCampaignFlag.isOn(app))
        PushCampaignFlag.resetForTest() // forget memory: read it back from disk
        assertEquals(PushCampaignFlags(), PushCampaignFlag.flags(app))
        assertTrue(flagPrefs().all.isEmpty())
    }

    // ---- off: events ----

    @Test fun pushEventsAreNotMadeWhileOff() {
        PuzzleEvents.pushOpened(app, "c_launch1")
        PuzzleEvents.pushReceived(app, "c_launch1")
        assertNothingStored()
    }

    @Test fun pushEventsAreMadeWhileOn() {
        turnOn()
        PuzzleEvents.pushOpened(app, "c_launch1")
        PuzzleEvents.pushReceived(app, "c_launch1")
        assertEquals(listOf("push_opened", "push_received"), events.map { it.type })
        assertEquals(listOf("c_launch1", "c_launch1"), events.map { it.channel })
        assertEquals(listOf("app", "app"), events.map { it.puzzleType })
    }

    // ---- off: a campaign push or tap is just a push or a launch ----

    @Test fun aCampaignPushOrTapIsNotReadWhileOff() {
        var asked = 0
        val off = { asked++; false }
        assertNull(PushCampaign.accept(off, "campaign", "c_launch1", "newest_game"))
        assertEquals(1, asked)
        assertNull(PushCampaign.accept({ asked++; true }, "daily_reminder", "c_launch1", "daily"))
        assertNull(PushCampaign.accept({ asked++; true }, null, null, null))
        assertEquals("the flag is only asked about a campaign push", 1, asked)
    }

    @Test fun aCampaignPushOrTapIsReadWhileOn() {
        val open = PushCampaign.accept({ true }, "campaign", "c_launch1", "newest_game")
        assertNotNull(open)
        assertEquals("c_launch1", open!!.campaignId)
        assertEquals(PushCampaign.Target.NEWEST_GAME, open.target)
    }

    // ---- off: token registration is exactly the old one ----

    @Test fun offTheRegistrationBodyHasNoInstallIdAndNoNotificationState() {
        val fields = PushRegistration.requestFields(
            PushCampaignFlags(), "a@b.c", "uid", "tok", "de", reminderChosen = false,
            notificationsEnabled = { throw AssertionError("notification state must not be read while off") },
            installId = { throw AssertionError("the install id must not be read while off") },
        )
        assertEquals(setOf("userEmail", "userId", "fcmToken", "platform", "language"), fields.keys)
    }

    @Test fun onWithoutTheInstallIdSwitchTheBodyHasNotificationStateButNoInstallId() {
        val fields = PushRegistration.requestFields(
            PushCampaignFlags(campaign = true), "a@b.c", "uid", "tok", "de", reminderChosen = true,
            notificationsEnabled = { true },
            installId = { throw AssertionError("the install id must not be read without its own switch") },
        )
        assertEquals(setOf("userEmail", "userId", "fcmToken", "platform", "language", "notificationsEnabled", "serverDailyReminder"), fields.keys)
        assertEquals(true, fields["notificationsEnabled"])
    }

    @Test fun theInstallIdIsSentOnlyWithItsOwnSwitch() {
        val fields = PushRegistration.requestFields(
            PushCampaignFlags(campaign = true, installId = true), "a@b.c", "uid", "tok", "de", reminderChosen = false,
            notificationsEnabled = { false }, installId = { "inst-abc12345" },
        )
        assertEquals("inst-abc12345", fields["installId"])
        assertEquals(false, fields["notificationsEnabled"])
    }

    @Test fun anAnalyticsOptOutKeepsTheInstallIdOffTheRegistration() {
        val prefs = app.getSharedPreferences("puzzle_events", Context.MODE_PRIVATE)
        prefs.edit().clear().putString("install_id", "inst-abc12345").commit()
        assertEquals("inst-abc12345", PuzzleEvents.installIdForPush(app))
        prefs.edit().putBoolean("enabled", false).commit()
        assertNull(PuzzleEvents.installIdForPush(app))
        prefs.edit().clear().commit()
    }

    @Test fun offNoTimedRefreshOnlyTheOldNewAccountRule() {
        // Same account, sent 13 hours ago: the old code did nothing, so does the flag-off code.
        PushRegistration.setSentForTest("uid-1", 87 * H)
        val home = Robolectric.buildActivity(Activity::class.java).create().get()
        PushRegistration.registerIfNewAccount(home)
        PushCampaignFlag.onHomeStart(home)
        assertEquals(0, registrations)
        // Never sent in this process but the same account marker: still nothing (the old rule asks only about the account).
        PushRegistration.setSentForTest("uid-1", 0L)
        PushRegistration.registerIfNewAccount(home)
        assertEquals(0, registrations)
        // A different account: registered, as before.
        PushRegistration.setSentForTest("uid-0", 99 * H)
        PushRegistration.registerIfNewAccount(home)
        assertEquals(1, registrations)
        assertTrue("prefs: ${flagPrefs().all}", flagPrefs().all.isEmpty())
    }

    @Test fun offHomeStartDoesNothingAtAll() {
        PushRegistration.setSentForTest("uid-0", 0L)
        val home = Robolectric.buildActivity(Activity::class.java).create().get()
        PushCampaignFlag.onHomeStart(home)
        assertNothingStored()
    }

    @Test fun onTheTokenIsRefreshedFromHomeAfterTwelveHours() {
        turnOn()
        val home = Robolectric.buildActivity(Activity::class.java).create().get()
        PushRegistration.setSentForTest("uid-1", 89 * H) // 11 h ago
        PushCampaignFlag.onHomeStart(home)
        assertEquals(0, registrations)
        PushRegistration.setSentForTest("uid-1", 87 * H) // 13 h ago
        PushCampaignFlag.onHomeStart(home)
        assertEquals(1, registrations)
    }

    @Test fun theOldRuleIsTheDefaultOfTheDecision() {
        assertFalse(PushRegistration.shouldRegister(lastSentAtMs = 0L, nowMs = 50 * H, accountChanged = false, refreshEnabled = false))
        assertFalse(PushRegistration.shouldRegister(lastSentAtMs = 1L, nowMs = 1L + 13 * H, accountChanged = false, refreshEnabled = false))
        assertTrue(PushRegistration.shouldRegister(lastSentAtMs = 1L, nowMs = 2L, accountChanged = true, refreshEnabled = false))
    }

    // ---- wiring: the call sites go through the gates ----

    private val src = File("src/main/java/com/kreativekoala/riddleverse")
    private fun text(name: String) = File(src, name).readText()

    @Test fun theCallSitesUseTheGatedEntryPoints() {
        assertTrue(text("MainActivity.kt").contains("PushCampaign.accept("))
        assertTrue(text("MyFirebaseMessagingService.kt").contains("PushCampaign.accept("))
        assertTrue(text("HomeActivity.kt").contains("PushCampaignFlag.onHomeStart(this)"))
        assertTrue(text("Supporter.kt").contains("PushCampaignFlag.applyFlagsBody(c, body)"))
        // Nothing else reads a campaign push without the flag, and the events are only made through the gated functions.
        for (f in src.walkTopDown().filter { it.isFile && it.extension == "kt" && it.name != "PushCampaign.kt" }) {
            assertFalse("${f.name} reads a campaign push without the flag", f.readText().contains("PushCampaign.parse("))
        }
        val pushEventCalls = src.walkTopDown().filter { it.isFile && it.extension == "kt" && it.name != "PuzzleEvents.kt" }
            .flatMap { f -> Regex("""PuzzleEvents\.push(Opened|Received)\(([^,)]*)""").findAll(f.readText()).map { f.name to it.groupValues[2] } }.toList()
        assertTrue(pushEventCalls.isNotEmpty())
        for ((file, firstArg) in pushEventCalls) assertEquals("$file must pass a context so the flag is checked", "this", firstArg.trim())
    }
}
