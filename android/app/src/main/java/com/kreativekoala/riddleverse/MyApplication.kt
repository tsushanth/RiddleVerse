package com.kreativekoala.riddleverse

import android.app.Application
import android.app.ActivityManager
import android.content.Context
import android.content.ContentValues.TAG
import android.util.Log
import timber.log.Timber
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import android.os.StrictMode
import com.google.android.gms.security.ProviderInstaller
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class MyApplication : Application(), androidx.work.Configuration.Provider {
    companion object {
        private const val TAG = "MyApplication"
        const val NOTIFICATION_CHANNEL_ID = "puzzle_notifications"
        private const val TEST_CHANNEL_ID = "test_notifications" // i18n-ok
    }

    override fun onCreate() {
        super.onCreate()
        // Debug builds only: log every disk read/write on the main thread so cold-start regressions show up in logcat
        // (tag StrictMode). The app's own BuildConfig, not Firebase's (the Firebase one is always false here).
        if (com.kreativekoala.riddleverse.BuildConfig.DEBUG) {
            StrictMode.setThreadPolicy(
                StrictMode.ThreadPolicy.Builder().detectDiskReads().detectDiskWrites().penaltyLog().build()
            )
        }

        // Firebase first, on the "rv-startup" thread (FirebaseInitProvider is removed from the manifest: it ran on the main
        // thread while the process was being bound). Everything Firebase goes through FirebaseReady, which tolerates a
        // Firebase that is slow or never comes up.
        FirebaseReady.start(this, AppStartup.executor)

        // Debug builds only: DebugTree builds a stack trace for every log line (seen in a v200 startup ANR, Timber.<clinit>).
        if (com.kreativekoala.riddleverse.BuildConfig.DEBUG) Timber.plant(Timber.DebugTree())

        // Only cheap, non-I/O work stays on the main thread: the crash handler must be installed before anything can crash
        // (its pending-report read already runs on its own worker thread).
        // Device facts on every UserSignalKit answer and counter (robot filtering, owner 2026-12-25). Evaluated on the sender's thread.
        com.kreativekoala.usersignal.WireExtras.supplier = { com.kreativekoala.ratingkit.DeviceTags.fields(this) }
        FailureReporter.init(this, "riddleverse", "afr_2380403b6807a34c833fa412468daee3", com.kreativekoala.riddleverse.BuildConfig.VERSION_NAME)

        // These register their lifecycle hooks here (so the first activity start is seen) but do their SharedPreferences /
        // package-manager work on their own worker threads, queued in order.
        FirstGames.init(this) // local counters for the easier first games (Android 210)
        PuzzleEvents.init(this)
        Funnel.init(this)
        Retention.init(this)
        // Play in-app update prompt: OFF unless the remote flag is on; its work runs on its own thread.
        InAppUpdate.init(this)
        // "Update available / What's new" card (RatingKit-Android :whatsnew): one background feed fetch, silent on failure.
        com.kreativekoala.whatsnew.WhatsNew.init(this, com.kreativekoala.whatsnew.WhatsNew.Config(notificationSmallIcon = R.drawable.ic_notification))
        com.kreativekoala.whatsnew.WhatsNew.setEventListener { name, params ->
            if (name == "whatsnew_shown" && params["kind"] == "update") InAppUpdate.noteUpdateCardShown()
            AnalyticsManager.getInstance()?.track(AnalyticsEvent(name, params))
        }
        // "Enjoying RiddleVerse?" (RatingKit-Android :enjoy): feedback only, never decides whether Play's review card shows.
        com.kreativekoala.enjoy.Enjoy.init(this, com.kreativekoala.enjoy.Enjoy.Config(appName = getString(R.string.app_name)))
        // The ONE Enjoy listener (a second setEventListener call would replace it): app analytics plus the id-free
        // daily counters (feedback/RatingCounters.kt, app_lifecycle.prompt_counters).
        com.kreativekoala.riddleverse.feedback.RatingCounters.init(this)
        com.kreativekoala.enjoy.Enjoy.setEventListener { name, params ->
            AnalyticsManager.getInstance()?.track(AnalyticsEvent(name, EnjoyPrompt.analyticsParams(params)))
            com.kreativekoala.riddleverse.feedback.RatingCounters.onEnjoy(name, params)
        }

        // Configure RevenueCat on a background thread (it was the top ANR cause on the main thread here).
        // Every SDK call goes through RevenueCatBootstrap, which waits for configure to finish.
        RevenueCatBootstrap.start(this)

        // ExperimentManager (PaywallKit), RatingKit and the TikTok SDK are initialised on the "rv-startup" thread.
        // Consumers go through AppStartup.ensure*() / AppStartup.post {} so first use can never see an uninitialised SDK.
        AppStartup.start(this)

        // EmojiCompat used to load from androidx.startup on the main thread during process start (a startup ANR on old,
        // slow phones, even for BOOT_COMPLETED). Its initializer is removed in the manifest; it loads here, off the main
        // thread. Text drawn before it finishes uses the system emoji font, as on any phone where loading fails.
        Thread({ initEmojiCompat() }, "rv-emoji").apply { isDaemon = true; priority = Thread.MIN_PRIORITY }.start()


        // Defer heavy initializations to background thread
        CoroutineScope(Dispatchers.Default).launch {
            try {
                // CRITICAL FIX: Only initialize Firestore and Analytics in main process
                if (isMainProcess()) {
                    Log.d(TAG, "Main process detected - initializing Analytics")

                    // Firestore settings are applied by FirebaseReady on the startup thread, before Firestore may be used.
                    // Initialize Analytics Manager ONLY in main process
                    try {
                        Log.d(TAG, "Initializing Analytics Manager...")
                        AnalyticsManager.initialize(this@MyApplication)
                        Log.d(TAG, "✅ Analytics Manager initialized successfully")
                    } catch (e: Exception) {
                        Log.e(TAG, "❌ Failed to initialize Analytics Manager", e)
                    }
                } else {
                    Log.d(TAG, "Secondary process detected - skipping Firestore and Analytics initialization")
                }

                // Initialize Google Play Services on background thread
                initializeGooglePlayServices()

                // Create notification channels (can be done in background)
                createNotificationChannels()

                // Initialize FCM (can be deferred)
                initializeFCM()

                Timber.d("Application initialized successfully")
            } catch (e: Exception) {
                Timber.e(e, "Application initialization failed")
            }
        }
    }


    /** WorkManager initialises on first use instead of from androidx.startup (see the manifest): no WorkDatabase work while
     *  the process is being bound. */
    // WorkManager 2.7.x (pulled in by Glance) declares this as a Java method; from 2.9 it is a Kotlin property.
    override fun getWorkManagerConfiguration(): androidx.work.Configuration = androidx.work.Configuration.Builder().build()

    private fun initEmojiCompat() {
        try {
            val config = androidx.emoji2.text.DefaultEmojiCompatConfig.create(this) ?: return
            androidx.emoji2.text.EmojiCompat.init(config.setMetadataLoadStrategy(androidx.emoji2.text.EmojiCompat.LOAD_STRATEGY_DEFAULT))
        } catch (t: Throwable) {
            Timber.w(t, "EmojiCompat init failed")
        }
    }

    private fun initializeGooglePlayServices() {
        // Already running in background thread from onCreate
        try {
            ProviderInstaller.installIfNeeded(this@MyApplication)
            Log.d(TAG, "✅ Google Play Services security provider initialized")
        } catch (e: Exception) {
            Log.w(TAG, "⚠️ Failed to install Google Play Services security provider: ${e.message}")
        }
    }

    /**
     * Check if this is the main application process
     */
    private fun isMainProcess(): Boolean {
        return try {
            val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val processes = am.runningAppProcesses
            val mainProcessName = packageName
            val myPid = android.os.Process.myPid()

            val currentProcess = processes?.find { it.pid == myPid }
            val isMain = currentProcess?.processName == mainProcessName

            Log.d(TAG, "Process check - Current: ${currentProcess?.processName}, Main: $mainProcessName, IsMain: $isMain")
            isMain
        } catch (e: Exception) {
            Log.e(TAG, "Error checking process: ${e.message}")
            true // Default to true if we can't determine
        }
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val debug = com.kreativekoala.riddleverse.BuildConfig.DEBUG
            val channels = listOfNotNull(
                NotificationChannel(
                    NOTIFICATION_CHANNEL_ID,
                    DailyReminder.localized(this@MyApplication).getString(R.string.xb_channel_daily_puzzles_name),
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = DailyReminder.localized(this@MyApplication).getString(R.string.xb_channel_daily_puzzles_desc)
                    enableLights(true)
                    enableVibration(true)
                    setShowBadge(true)
                },
                // Debug-only: release players should not see the English test channel.
                if (debug) NotificationChannel(
                    TEST_CHANNEL_ID,
                    "Test Notifications",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "Test notifications"
                    enableLights(true)
                    enableVibration(true)
                } else null
            )

            val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            // Older releases created the test channel on every install; remove it on upgrade.
            if (!debug) notificationManager.deleteNotificationChannel(TEST_CHANNEL_ID)
            channels.forEach { channel ->
                notificationManager.createNotificationChannel(channel)
                Log.d(TAG, "Created notification channel: ${channel.id}")
            }
        }
    }

    private fun initializeFCM() {
        val messaging = FirebaseReady.messaging() ?: return // Firebase unavailable: no push token this run
        messaging.token.addOnCompleteListener { task ->
            if (!task.isSuccessful) {
                Log.w(TAG, "Fetching FCM registration token failed", task.exception)
                return@addOnCompleteListener
            }

            Log.d(TAG, "FCM token fetched")
        }
    }
}