package com.kreativekoala.riddleverse

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * Android wiring for [PuzzleEventsClient]: schedules flushes (15 s after the first queued event,
 * immediately at 20 events, and when the app goes to background). Every entry point is
 * fire-and-forget and swallows all errors. Nothing is persisted except the random install id.
 *
 * Privacy: the app has no analytics opt-out setting today. [setEnabled] (SharedPreferences
 * "puzzle_events"/"enabled", default true) is the switch to wire to one if it is ever added.
 */
object PuzzleEvents {
    private const val ENDPOINT = "https://puzzleverseai.com/api/puzzle-events"
    private const val PREFS = "puzzle_events"
    private const val FLUSH_INTERVAL_MS = 15_000L
    /** With the result_telemetry flag on: how long the app must stay in the background before open puzzles are reported as abandoned. */
    private const val BACKGROUND_GRACE_MS = 45_000L
    /** Puzzles open for less than this are not reported when the app goes to the background (a stray open). */
    private const val BACKGROUND_MIN_OPEN_MS = 3_000L

    private val io = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "puzzle-events").apply { isDaemon = true } }
    private val http by lazy {
        OkHttpClient.Builder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(8, TimeUnit.SECONDS)
            .callTimeout(12, TimeUnit.SECONDS).build()
    }
    private val tracker = PuzzleSessionTracker()
    @Volatile private var client: PuzzleEventsClient? = null
    @Volatile private var appCtx: Context? = null
    @Volatile private var enabledFlag = true
    /** result_telemetry flag, read once on [io] in [initClient] so no preferences file is touched on the main thread. */
    @Volatile private var resultTelemetry = false
    private var pending: ScheduledFuture<*>? = null
    private var backgroundCheck: ScheduledFuture<*>? = null
    private var startedActivities = 0

    /**
     * Main thread: only stores the context and registers the lifecycle hook (no I/O). The SharedPreferences read/write and the
     * client construction run on [io] (a cold-start ANR sample was blocked here); everything that uses [client] is also
     * posted to [io], so it always runs after this and no early event is lost.
     */
    fun init(app: Application) {
        try {
            if (appCtx != null) return
            appCtx = app.applicationContext
            app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
                override fun onActivityCreated(a: Activity, b: Bundle?) {}
                override fun onActivityStarted(a: Activity) { synchronized(this@PuzzleEvents) { startedActivities++ } }
                override fun onActivityResumed(a: Activity) {}
                override fun onActivityPaused(a: Activity) {}
                override fun onActivityStopped(a: Activity) {
                    val none = synchronized(this@PuzzleEvents) { startedActivities = (startedActivities - 1).coerceAtLeast(0); startedActivities == 0 }
                    if (none) {
                        if (client != null) flushSoon(0) else try { io.execute { flushSoon(0) } } catch (_: Throwable) { }
                        scheduleBackgroundCheck()
                    }
                }
                override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
                override fun onActivityDestroyed(a: Activity) {}
            })
            io.execute { try { initClient(app) } catch (_: Throwable) { } }
        } catch (_: Throwable) { }
    }

    /** Runs on [io]. */
    private fun initClient(app: Application) {
        if (client != null) return
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        enabledFlag = prefs.getBoolean("enabled", true)
        resultTelemetry = PrefsFlagStore.isOn(app, GameFixFlags.Flag.RESULT_TELEMETRY)
        var id = prefs.getString("install_id", null)
        if (id.isNullOrEmpty()) { id = UUID.randomUUID().toString(); prefs.edit().putString("install_id", id).apply() }
        // Set on Firebase Test Lab devices, which also run Play's pre-launch checks: the server labels those events.
        val testLab = try { android.provider.Settings.System.getString(app.contentResolver, "firebase.test.lab") == "true" } catch (_: Throwable) { false }
        client = PuzzleEventsClient(
            installId = id, appVersion = BuildConfig.VERSION_NAME, testLab = testLab,
            send = { body, token -> post(body, token) },
            tokenProvider = { null }, // events are anonymous: no account id is attached (privacy)
            enabled = { enabledFlag }
        )
    }

    fun setEnabled(enabled: Boolean) {
        enabledFlag = enabled
        try { appCtx?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.putBoolean("enabled", enabled)?.apply() } catch (_: Throwable) { }
    }

    /** Puzzle screen composed: emits `start` once per puzzle id. */
    fun puzzleShown(puzzle: Puzzle?, fallbackType: String?) = guarded {
        val (key, type, diff) = describe(puzzle, fallbackType) ?: return@guarded
        appCtx?.let { StarterOffer.markPuzzleShown(it) }
        tracker.start(key, type, diff)?.let { emit(it) }
        Funnel.log("first_puzzle_started")
    }

    /**
     * `complete` or `fail`. Reported when a word game shows its result, and again through PuzzleCompletionHandler on
     * Continue (which is the only report for the other games); the second report of one result is dropped.
     */
    fun puzzleFinished(puzzle: Puzzle?, fallbackType: String?, success: Boolean, score: Int) = guarded {
        InAppUpdate.noteGameEnded() // a calm moment for the optional update prompt, taken up when Home is back in front
        val (key, type, diff) = describe(puzzle, fallbackType) ?: return@guarded
        val event = tracker.finish(key, type, diff, success, score) ?: return@guarded
        emit(event)
        if (success) Funnel.log("first_puzzle_completed")
    }

    /** Puzzle screen left; emits `abandon` if it was not completed. Skipped on rotation. */
    fun puzzleLeft(puzzle: Puzzle?, fallbackType: String?, configChange: Boolean) = guarded {
        if (configChange) return@guarded
        val (key, _, _) = describe(puzzle, fallbackType) ?: return@guarded
        tracker.abandon(key)?.let { emit(it) }
    }

    /**
     * Mistakes, hints and moves so far in the puzzle that is open (attached to its result or abandon). Only recorded with the
     * result_telemetry flag on. Counts only: nothing the player typed.
     */
    fun noteDetail(mistakes: Int? = null, hints: Int? = null, moves: Int? = null) = guarded {
        if (!resultTelemetry) return@guarded
        tracker.noteDetail(mistakes, hints, moves)
    }

    /**
     * With the result_telemetry flag on: when the app stays in the background for [BACKGROUND_GRACE_MS] with puzzles still
     * open, each gets one `abandon` (and the queue is flushed at once). Without it, a puzzle left that way is never reported
     * if the system ends the process, which is what shows up as a start with no result.
     */
    internal fun scheduleBackgroundCheck() {
        try {
            if (!resultTelemetry) return
            synchronized(this) {
                backgroundCheck?.cancel(false)
                backgroundCheck = io.schedule({ try { reportBackgroundedPuzzles() } catch (_: Throwable) { } }, BACKGROUND_GRACE_MS, TimeUnit.MILLISECONDS)
            }
        } catch (_: Throwable) { }
    }

    /** Runs on [io]. */
    private fun reportBackgroundedPuzzles() {
        if (synchronized(this) { startedActivities } > 0) return   // the player came back
        val c = client ?: return
        val events = tracker.backgrounded(BACKGROUND_MIN_OPEN_MS)
        if (events.isEmpty()) return
        events.forEach { c.enqueue(it) }
        flushSoon(0)
    }

    /** A share sheet was opened for [puzzleType] (or a custom game, passed as "custom"). [channel] = telegram, whatsapp or other. */
    fun shareSent(puzzleType: String?, channel: String) = guarded {
        emit(PuzzleEvent("share_sent", puzzleType ?: "custom", null, PuzzleEventsClient.newId(), ts = System.currentTimeMillis(), channel = channel))
    }

    /** The app was opened from a link: [target] = a puzzle type, or "app"; [channel] = the link's src (share, telegram, auth, ...). */
    fun deepLinkOpen(target: String?, channel: String) = guarded {
        emit(PuzzleEvent("deeplink_open", target ?: "app", null, PuzzleEventsClient.newId(), ts = System.currentTimeMillis(), channel = channel))
    }

    /** A Telegram promo (banner, result card, daily card, settings row) was tapped. [surface] is the label of the place. */
    fun telegramCta(surface: String) = guarded {
        emit(PuzzleEvent("telegram_cta", "app", null, PuzzleEventsClient.newId(), ts = System.currentTimeMillis(), channel = surface))
    }

    /** Handled exception around puzzle generation. Pass only a short message, never user content. */
    fun error(puzzleType: String?, difficulty: String?, message: String?) = guarded {
        val sid = PuzzleEventsClient.newId()
        emit(PuzzleEvent("error", puzzleType ?: return@guarded, difficulty, sid, errorMessage = message, ts = System.currentTimeMillis()))
    }

    private fun describe(p: Puzzle?, fallback: String?): Triple<String, String, String?>? {
        val raw = if (StarterPuzzle.isStarter(p)) StarterPuzzle.TELEMETRY_TYPE else p?.puzzleType ?: fallback
        val type = PuzzleEventsClient.sanitizePuzzleType(raw) ?: return null
        return Triple(p?.puzzleId ?: type, type, PuzzleEventsClient.sanitizeDifficulty(p?.difficulty))
    }

    /** Used by [Funnel]: same queue, endpoint and install id as puzzle events. */
    internal fun emitFunnel(e: PuzzleEvent) = guarded { emit(e) }

    /** Queued on [io], behind [initClient], so an event raised during startup is kept instead of dropped. */
    private fun emit(e: PuzzleEvent) {
        try {
            io.execute {
                try {
                    val c = client ?: return@execute
                    val full = c.enqueue(e)
                    flushSoon(if (full) 0 else FLUSH_INTERVAL_MS)
                } catch (_: Throwable) { }
            }
        } catch (_: Throwable) { }
    }

    @Synchronized
    private fun flushSoon(delayMs: Long) {
        val c = client ?: return
        val p = pending
        if (delayMs > 0 && p != null && !p.isDone) return   // a flush is already scheduled
        p?.cancel(false)
        pending = try {
            io.schedule({ try { c.flush() } catch (_: Throwable) { }; reschedule() }, delayMs, TimeUnit.MILLISECONDS)
        } catch (_: Throwable) { null }
    }

    private fun reschedule() {
        val c = client ?: return
        if (c.size > 0) flushSoon(maxOf(FLUSH_INTERVAL_MS, 1_000L))
    }

    private fun post(body: String, token: String?): Int {
        val rb = Request.Builder().url(ENDPOINT).post(body.toRequestBody("application/json".toMediaType()))
        if (!token.isNullOrEmpty()) rb.header("Authorization", "Bearer $token")
        http.newCall(rb.build()).execute().use {
            if (BuildConfig.DEBUG) android.util.Log.d("PuzzleEvents", "POST ${it.code} body=${body.take(600)}")
            return it.code
        }
    }

    // ---- seams for unit tests (ResultTelemetryOffTest); the app never calls these ----

    /** Installs [c] as the client and sets the result_telemetry switch, without the Application hook or the network. */
    internal fun installForTest(c: PuzzleEventsClient, resultTelemetryOn: Boolean) { client = c; resultTelemetry = resultTelemetryOn }

    /** Waits until everything queued on [io] so far has run. */
    internal fun drainForTest() { io.submit { }.get(5, TimeUnit.SECONDS) }

    /** Cancels a waiting background check, so a test does not leave a 45 second timer on the shared executor. */
    internal fun cancelBackgroundCheckForTest() { synchronized(this) { backgroundCheck?.cancel(false); backgroundCheck = null } }

    /** True while a background check is waiting to run. */
    internal fun backgroundCheckPending(): Boolean = synchronized(this) { backgroundCheck?.isDone == false }

    private inline fun guarded(block: () -> Unit) { try { block() } catch (_: Throwable) { } }
}
