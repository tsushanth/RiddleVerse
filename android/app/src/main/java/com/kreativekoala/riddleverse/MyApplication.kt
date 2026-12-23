package com.kreativekoala.riddleverse

import android.app.Activity
import android.app.Application
import android.app.ActivityManager
import android.content.Context
import android.content.ContentValues.TAG
import android.util.Log
import com.google.firebase.FirebaseApp
import timber.log.Timber
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.StrictMode
import java.util.concurrent.atomic.AtomicBoolean
import com.google.android.gms.security.ProviderInstaller
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreSettings
import com.google.firebase.messaging.FirebaseMessaging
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

        // Plant Timber early for logging (the background inits below log through it)
        Timber.plant(Timber.DebugTree())

        // Only cheap, non-I/O work stays on the main thread: the crash handler must be installed before anything can crash
        // (its pending-report read already runs on its own worker thread).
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
        com.kreativekoala.enjoy.Enjoy.init(this, com.kreativekoala.enjoy.Enjoy.Config(appName = getString(R.string.app_name), replyEmail = "support@kreativekoala.llc"))
        // The ONE Enjoy listener (a second setEventListener call would replace it): app analytics plus the id-free
        // daily counters (feedback/RatingCounters.kt, app_lifecycle.prompt_counters).
        com.kreativekoala.riddleverse.feedback.RatingCounters.init(this)
        com.kreativekoala.enjoy.Enjoy.setEventListener { name, params ->
            AnalyticsManager.getInstance()?.track(AnalyticsEvent(name, EnjoyPrompt.analyticsParams(params)))
            com.kreativekoala.riddleverse.feedback.RatingCounters.onEnjoy(name, params)
        }

        // FirebaseInitProvider has already initialised the default app before Application.onCreate, so this is a no-op
        // safety net, not the real init.
        FirebaseApp.initializeApp(this)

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

        // Register activity lifecycle callbacks for cleanup
        registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
            override fun onActivityStarted(activity: Activity) {}
            override fun onActivityResumed(activity: Activity) {}
            override fun onActivityPaused(activity: Activity) {}
            override fun onActivityStopped(activity: Activity) {}
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}

            override fun onActivityDestroyed(activity: Activity) {
                Log.d("BinderCleanup", "Activity destroyed: ${activity.javaClass.simpleName}")
                forceBinderCleanup()
            }
        })

        // Defer heavy initializations to background thread
        CoroutineScope(Dispatchers.Default).launch {
            try {
                // CRITICAL FIX: Only initialize Firestore and Analytics in main process
                if (isMainProcess()) {
                    Log.d(TAG, "Main process detected - initializing Firestore and Analytics")

                    // Initialize Firestore with offline persistence ONLY in main process
                    try {
                        val settings = FirebaseFirestoreSettings.Builder()
                            .setPersistenceEnabled(true)
                            .build()
                        FirebaseFirestore.getInstance().firestoreSettings = settings
                        Log.d(TAG, "✅ Firestore initialized with offline persistence")
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to initialize Firestore: ${e.message}")
                        // Fall back to Firestore without offline persistence
                        try {
                            val fallbackSettings = FirebaseFirestoreSettings.Builder()
                                .setPersistenceEnabled(false)
                                .build()
                            FirebaseFirestore.getInstance().firestoreSettings = fallbackSettings
                            Log.d(TAG, "✅ Firestore initialized without offline persistence (fallback)")
                        } catch (fallbackError: Exception) {
                            Log.e(TAG, "Failed to initialize Firestore even without persistence: ${fallbackError.message}")
                        }
                    }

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

    private val cleanupRunning = AtomicBoolean(false)
    private val cleanupThread: Handler by lazy {
        Handler(HandlerThread("binder-cleanup", android.os.Process.THREAD_PRIORITY_BACKGROUND).also { it.start() }.looper)
    }

    /**
     * Same work as before, never on the caller's (main) thread: the activity-destroy and low-memory callbacks used to
     * stall the UI with a process-list IPC, two forced GCs, finalizers and a 100 ms sleep.
     *
     * Notes for reviewers:
     *  - `clearPersistence()` returns a failed Task (IllegalStateException) while Firestore is running, and nothing in this
     *    app terminates Firestore, so today it is a no-op that only produces a logged failure. If Firestore were ever
     *    terminated it WOULD wipe the offline cache on every activity destroy. It is kept (behaviour preserved) but its
     *    failure is observed so it cannot surface as an unhandled task exception.
     *  - The forced GC itself is of doubtful value (the runtime collects on its own); it is kept, off-main, and coalesced:
     *    a destroy burst triggers one cleanup, not one per activity.
     */
    private fun forceBinderCleanup() {
        if (!cleanupRunning.compareAndSet(false, true)) return
        try {
            cleanupThread.post {
                try {
                    // Only clear Firestore cache in main process
                    if (isMainProcess()) {
                        FirebaseFirestore.getInstance().clearPersistence()
                            .addOnFailureListener { Log.d("BinderCleanup", "clearPersistence skipped: ${it.message}") }
                    }

                    // Force garbage collection (the 100 ms sleep between the two passes is gone: it only delayed the thread)
                    System.gc()
                    System.runFinalization()
                    System.gc()

                    Log.d("BinderCleanup", "Forced comprehensive binder cleanup")
                } catch (e: Throwable) {
                    Log.e("BinderCleanup", "Error during forced cleanup", e)
                } finally {
                    cleanupRunning.set(false)
                }
            }
        } catch (e: Throwable) {
            cleanupRunning.set(false)
        }
    }

    override fun onLowMemory() {
        super.onLowMemory()
        forceBinderCleanup()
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
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (!task.isSuccessful) {
                Log.w(TAG, "Fetching FCM registration token failed", task.exception)
                return@addOnCompleteListener
            }

            Log.d(TAG, "FCM token fetched")
        }
    }
}