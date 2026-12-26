package com.kreativekoala.riddleverse.lifecycle

import android.content.Context
import android.os.Build
import android.util.Log
import com.kreativekoala.riddleverse.BuildConfig
import com.kreativekoala.usersignal.Answer
import com.kreativekoala.usersignal.AndroidSignalStores
import com.kreativekoala.usersignal.DenyReason
import com.kreativekoala.usersignal.DeviceInfo
import com.kreativekoala.usersignal.FormFamily
import com.kreativekoala.usersignal.Origin
import com.kreativekoala.usersignal.PromptContext
import com.kreativekoala.usersignal.PromptHandle
import com.kreativekoala.usersignal.PromptResult
import com.kreativekoala.usersignal.Signals
import com.kreativekoala.usersignal.Transports
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * App-side glue for [RiddleVerseSignals]: builds the engine, records the RevenueCat cancel survey answer, and holds the one
 * "What kept you away?" prompt the UI ([ReturnCheckInHost]) should show. Never throws; without a compiled-in endpoint and key
 * the kit's transport is a no-op and answers stay on the phone.
 */
object FeedbackSignals {
    private const val TAG = "FeedbackSignals"
    private const val PREFS = "rv_lifecycle"
    private const val KEY_LAST_SESSION_DAY = "last_session_day"

    private val _pending = MutableStateFlow<PromptHandle?>(null)
    val pending: StateFlow<PromptHandle?> = _pending.asStateFlow()

    @Volatile private var signals: Signals? = null
    @Volatile private var coldStartSeen = false
    @Volatile private var returnDue = false
    @Volatile private var uiVisible = false

    /** True once the "What kept you away?" check-in was granted, or another prompt ("Enjoying?") showed, in this process. */
    @Volatile var promptThisProcess = false
        private set

    /** Another in-app question showed this process: the check-in waits for a later session (one question per session). */
    fun noteOtherPromptShown() { promptThisProcess = true }

    private fun engine(context: Context): Signals? {
        signals?.let { return it }
        return try {
            synchronized(this) {
                signals ?: RiddleVerseSignals.create(
                    stores = AndroidSignalStores.create(context.applicationContext, "rv_usersignal"),
                    transport = Transports.create(BuildConfig.LIFECYCLE_BASE_URL, BuildConfig.LIFECYCLE_APP_KEY),
                    device = DeviceInfo(
                        appVersion = BuildConfig.VERSION_NAME + if (BuildConfig.DEBUG) "-debug" else "",
                        osSdk = Build.VERSION.SDK_INT,
                        locale = java.util.Locale.getDefault().toLanguageTag(),
                    ),
                ).also { signals = it }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "signals off: ${t.message}")
            null
        }
    }

    /** Home was created. Only the first time per process counts as a session; it decides whether the 14-day check-in is due. */
    fun onHomeCreated(context: Context) {
        if (coldStartSeen) return
        coldStartSeen = true
        val e = engine(context) ?: return
        try {
            e.onSessionStart()
            val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val gap = SessionGap(
                load = { prefs.getLong(KEY_LAST_SESSION_DAY, -1L) },
                save = { prefs.edit().putLong(KEY_LAST_SESSION_DAY, it).apply() },
            ).onColdStart(System.currentTimeMillis())
            returnDue = gap != null && gap >= RiddleVerseSignals.RETURN_AFTER_DAYS
            if (returnDue) Log.d(TAG, "return check-in due after $gap days away")
        } catch (t: Throwable) {
            Log.w(TAG, "session start failed: ${t.message}")
        }
        flushAsync()
    }

    /** Home onStart / onStop. A prompt is never raised while Home is not on screen. */
    fun onHomeVisible(visible: Boolean) {
        uiVisible = visible
        if (!visible) {
            _pending.value?.ignore()
            _pending.value = null
            _settings.value?.let { try { it.ignore() } catch (_: Throwable) {}; _settings.value = null; flushAsync() }
        }
    }

    /**
     * Asks for the "What kept you away?" prompt if it is due. The kit keeps the first 20 seconds of a session quiet, so Home calls
     * this again after a delay; a quiet or busy denial keeps it due, any other denial (already asked, snoozed, too soon) ends it.
     */
    fun maybeRequestReturn(context: Context) {
        if (!returnDue || !uiVisible || _pending.value != null || promptThisProcess) return
        val e = engine(context) ?: return
        val r = try {
            e.requestPrompt(RiddleVerseSignals.TRIGGER_RETURN, Origin.AUTOMATIC, FormFamily.RETURN, PromptContext(ctx = buildCtx()))
        } catch (_: Throwable) { return }
        when (r) {
            is PromptResult.Granted -> { returnDue = false; promptThisProcess = true; _pending.value = r.handle }
            is PromptResult.Denied -> if (r.reason !in setOf(DenyReason.SESSION_QUIET, DenyReason.NAVIGATION_QUIET, DenyReason.HOST_BUSY, DenyReason.PROMPT_ACTIVE)) {
                Log.d(TAG, "return check-in not shown: ${r.reason}")
                returnDue = false
            }
        }
    }

    /** The return dialog finished (answered, dismissed or ignored). */
    fun finished(handle: PromptHandle) {
        if (_pending.value === handle) _pending.value = null
        flushAsync()
    }

    /** RevenueCat's Customer Center: the person picked [optionId] in the cancel survey. */
    fun onCancelSurveyCompleted(context: Context, optionId: String) {
        val e = engine(context) ?: return
        try {
            val (chip, ctx) = RiddleVerseSignals.cancelAnswer(optionId, RiddleVerseSignals.buildType(BuildConfig.DEBUG))
            val r = e.requestPrompt(RiddleVerseSignals.TRIGGER_CANCEL_SURVEY, Origin.USER_REQUESTED, FormFamily.EXIT, PromptContext(ctx = ctx))
            if (r is PromptResult.Granted) {
                val res = r.handle.answer(Answer(chips = listOf(chip)))
                Log.d(TAG, "cancel survey $optionId -> $chip: $res")
            } else {
                Log.d(TAG, "cancel survey not recorded: $r")
            }
        } catch (t: Throwable) {
            Log.w(TAG, "cancel survey record failed: ${t.message}")
        }
        flushAsync()
    }

    private val _settings = MutableStateFlow<PromptHandle?>(null)
    /** The open Settings "What is not working for you?" question, shown by [SettingsFeedbackHost]. */
    val settings: StateFlow<PromptHandle?> = _settings.asStateFlow()

    /**
     * The person tapped Settings > "Send feedback". USER_REQUESTED, so the kit's show limits do not apply. The kit counts the
     * question as shown plus its outcome (answered / dismissed / ignored) under trigger `settings_row`. Never throws.
     */
    fun onSettingsRow(context: Context) {
        if (_settings.value != null) return
        val e = engine(context) ?: return
        val r = try {
            e.requestPrompt(
                RiddleVerseSignals.TRIGGER_SETTINGS, Origin.USER_REQUESTED, FormFamily.EXIT,
                PromptContext(ctx = buildCtx() + (RiddleVerseSignals.CTX_SOURCE to RiddleVerseSignals.TRIGGER_SETTINGS)),
            )
        } catch (t: Throwable) { Log.w(TAG, "settings question failed: ${t.message}"); return }
        if (r is PromptResult.Granted) {
            promptThisProcess = true
            _settings.value = r.handle
        } else {
            Log.d(TAG, "settings question not shown: $r")
        }
    }

    /** Sends the Settings answer: one chip and an optional note (trimmed; blank = none). Returns false if the kit refused it. */
    fun answerSettings(handle: PromptHandle, chip: String, note: String): Boolean {
        val res = try { handle.answer(Answer(chips = listOf(chip), note = note.trim().ifEmpty { null })) } catch (_: Throwable) { null }
        Log.d(TAG, "settings answer $chip: $res")
        val ok = res is com.kreativekoala.usersignal.AnswerResult.Ok
        if (ok) finishedSettings(handle)
        return ok
    }

    /** The Settings question closed without an answer ("Not now" or tapping outside). */
    fun dismissSettings(handle: PromptHandle) {
        try { handle.dismiss() } catch (_: Throwable) {}
        finishedSettings(handle)
    }

    private fun finishedSettings(handle: PromptHandle) {
        if (_settings.value === handle) _settings.value = null
        flushAsync()
    }

    fun buildCtx(): Map<String, String> = mapOf(RiddleVerseSignals.CTX_BUILD to RiddleVerseSignals.buildType(BuildConfig.DEBUG))

    private fun flushAsync() {
        val e = signals ?: return
        Thread { try { e.flush() } catch (_: Throwable) {} }.apply { isDaemon = true; name = "rv-signals-flush" }.start()
    }
}
