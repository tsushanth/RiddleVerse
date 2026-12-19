package com.kreativekoala.riddleverse

import android.app.Application
import android.content.ComponentName
import android.content.pm.PackageManager
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Guards the startup-ANR fix (Play Vitals, Dec 2026): nothing slow may run on the main thread while the process is
 * being bound, and a reboot must not cold-start the app when reminders are off.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class StartupAnrGuardTest {
    private val c get() = ApplicationProvider.getApplicationContext<Application>()

    @Test fun startupProvider_hasNoWorkManagerOrEmojiInitializer() {
        val info = c.packageManager.getProviderInfo(
            ComponentName(c, "androidx.startup.InitializationProvider"), PackageManager.GET_META_DATA
        )
        val keys = info.metaData?.keySet().orEmpty()
        assertFalse("WorkManager must initialise on demand: $keys", "androidx.work.WorkManagerInitializer" in keys)
        assertFalse("EmojiCompat must load off the main thread: $keys", "androidx.emoji2.text.EmojiCompatInitializer" in keys)
    }

    @Test fun firebasePerformance_isNotOnClasspath() {
        val perf = runCatching { Class.forName("com.google.firebase.perf.FirebasePerfRegistrar") }.isSuccess
        assertFalse("firebase-perf is back on the classpath: its eager init ANRs on slow phones", perf)
    }

    @Test fun application_providesWorkManagerConfiguration() {
        assertTrue(androidx.work.Configuration.Provider::class.java.isAssignableFrom(MyApplication::class.java))
    }

    @Test fun bootReceiver_followsReminderSetting() {
        val cn = ComponentName(c, DailyReminderBootReceiver::class.java)
        DailyReminder.setEnabled(c, false)
        awaitState(cn, PackageManager.COMPONENT_ENABLED_STATE_DISABLED)
        DailyReminder.setEnabled(c, true)
        awaitState(cn, PackageManager.COMPONENT_ENABLED_STATE_ENABLED)
        DailyReminder.setEnabled(c, false)
        awaitState(cn, PackageManager.COMPONENT_ENABLED_STATE_DISABLED)
    }

    private fun awaitState(cn: ComponentName, want: Int) {
        val deadline = System.currentTimeMillis() + 5_000
        while (c.packageManager.getComponentEnabledSetting(cn) != want && System.currentTimeMillis() < deadline) Thread.sleep(10)
        assertEquals(want, c.packageManager.getComponentEnabledSetting(cn))
    }
}
