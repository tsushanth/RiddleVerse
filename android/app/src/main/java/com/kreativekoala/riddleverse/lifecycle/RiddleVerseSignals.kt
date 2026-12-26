package com.kreativekoala.riddleverse.lifecycle

import com.kreativekoala.usersignal.Clock
import com.kreativekoala.usersignal.DeviceInfo
import com.kreativekoala.usersignal.FieldMode
import com.kreativekoala.usersignal.FormConfig
import com.kreativekoala.usersignal.FormFamily
import com.kreativekoala.usersignal.HostState
import com.kreativekoala.usersignal.Localized
import com.kreativekoala.usersignal.NotBusy
import com.kreativekoala.usersignal.Option
import com.kreativekoala.usersignal.Question
import com.kreativekoala.usersignal.QuestionType
import com.kreativekoala.usersignal.SignalConfig
import com.kreativekoala.usersignal.SignalEngine
import com.kreativekoala.usersignal.SignalStores
import com.kreativekoala.usersignal.Signals
import com.kreativekoala.usersignal.SystemClock
import com.kreativekoala.usersignal.Transport

/**
 * RiddleVerse's feedback forms for UserSignalKit, sent to the shared lifecycle store (Supabase `app_lifecycle.feedback`,
 * through the `lifecycle` Edge Function, app id `riddleverse`). Same shape as ReadAloud's `ReadAloudSignals`.
 *
 * Privacy: no install id is sent (`sendSigId = false`), no account or device id. A row holds the chosen option id, the app
 * version, the Android SDK level, the language and the build type. Free text is accepted only by the Settings question
 * (its optional "Anything else?" box, from 217); the other two forms keep notes off.
 *
 * Three forms:
 *  - `exit_cancel_survey`: the RevenueCat Customer Center cancel survey (RevenueCat shows the survey; we only record the
 *    option the person picked, because RevenueCat keeps no readable copy of these answers).
 *  - `return_after_gap`: "Welcome back. What kept you away?" on the first open after 14+ days away (our own dialog).
 *  - `exit_settings`: "What is not working for you?" from the Settings "Send feedback" row (trigger `settings_row`), with an
 *    optional note. The kit counts it (shown, then answered / dismissed / ignored) in `app_lifecycle.prompt_counters`.
 */
object RiddleVerseSignals {
    const val APP = "riddleverse"

    const val TRIGGER_CANCEL_SURVEY = "cancel_survey"
    const val TRIGGER_RETURN = "return_after_inactivity"
    const val TRIGGER_SETTINGS = "settings_row"

    const val FORM_CANCEL = "exit_cancel_survey"
    const val FORM_RETURN = "return_after_gap"
    const val FORM_SETTINGS = "exit_settings"

    /** Days away before the "welcome back" question may appear on the next open. */
    const val RETURN_AFTER_DAYS = 14L

    /** ctx keys: `build` = release/debug (filter test rows out), `title` = the survey option's English title, `rc_option` = an unknown RevenueCat option id. */
    const val CTX_BUILD = "build"
    const val CTX_TITLE = "title"
    const val CTX_RC_OPTION = "rc_option"
    /** ctx `source` on Settings answers: where the question was opened ("settings_row"). */
    const val CTX_SOURCE = "source"

    /** Chip used when RevenueCat sends an option id this build does not know (the dashboard survey was edited). */
    const val OPTION_OTHER = "other"

    /**
     * The cancel survey options configured in the RevenueCat dashboard (project proj83f86ab8, Customer Center, path CANCEL),
     * with their English titles. The ids are stored as-is so they can be joined to the dashboard config.
     */
    val CANCEL_OPTIONS: Map<String, String> = linkedMapOf(
        "cancel_survey_too_expensive" to "Too expensive",
        "cancel_survey_usage" to "Don't use the app",
        "cancel_survey_mistake" to "Bought by mistake",
    )

    /** Option ids of the "What kept you away?" question (same ids as ReadAloud's, so answers compare across apps). */
    val RETURN_OPTIONS: List<String> = listOf("was_broken", "forgot", "other_app", "busy")

    /** Option ids of the Settings question, in display order (labels in res/values/strings_feedback_row.xml). */
    val SETTINGS_OPTIONS: List<String> = listOf("too_hard", "too_easy", "not_enough_new", "hints", "too_many_popups", "something_broke", "other")

    private fun chips(id: String, prompt: String, options: List<Pair<String, String>>) = Question(
        id = id, type = QuestionType.CHIPS, prompt = Localized.en(prompt),
        options = options.map { (oid, label) -> Option(oid, Localized.en(label)) },
    )

    fun config(): SignalConfig = SignalConfig(
        app = APP,
        forms = listOf(
            FormConfig(
                id = FORM_CANCEL, family = FormFamily.EXIT, triggers = setOf(TRIGGER_CANCEL_SURVEY),
                questions = listOf(
                    chips(
                        "cancel_reason", "Why do you want to manage your subscription?",
                        CANCEL_OPTIONS.toList() + (OPTION_OTHER to "Something else"),
                    )
                ),
                // The person opened the survey themselves (USER_REQUESTED), so show limits do not apply to it.
                maxShows = 3, note = FieldMode.OFF,
            ),
            FormConfig(
                id = FORM_RETURN, family = FormFamily.RETURN, triggers = setOf(TRIGGER_RETURN),
                questions = listOf(
                    chips(
                        "kept_away", "Welcome back. What kept you away?",
                        listOf(
                            "was_broken" to "It was not working well", "forgot" to "I forgot about it",
                            "other_app" to "I played something else", "busy" to "Just busy",
                        ),
                    )
                ),
                maxShows = 1, note = FieldMode.OFF,
            ),
            FormConfig(
                id = FORM_SETTINGS, family = FormFamily.EXIT, triggers = setOf(TRIGGER_SETTINGS),
                questions = listOf(
                    chips(
                        "not_working", "What is not working for you?",
                        listOf(
                            "too_hard" to "Puzzles are too hard", "too_easy" to "Puzzles are too easy",
                            "not_enough_new" to "Not enough new puzzles", "hints" to "Hints", "too_many_popups" to "Too many pop-ups",
                            "something_broke" to "Something broke", "other" to "Something else",
                        ),
                    )
                ),
                // Opened from Settings by the person (USER_REQUESTED). The optional box is the only free text RiddleVerse sends.
                maxShows = 3, note = FieldMode.OPTIONAL,
            ),
        ),
        funnelSteps = emptyList(),
        ctxKeys = listOf(CTX_BUILD, CTX_TITLE, CTX_RC_OPTION, CTX_SOURCE),
        sendSigId = false,
        noteAllowed = true, // per form: only FORM_SETTINGS has note = OPTIONAL
    )

    /** The chip and ctx to record for a RevenueCat survey option id. Unknown ids become [OPTION_OTHER] with the raw id in ctx. */
    fun cancelAnswer(rcOptionId: String, buildType: String): Pair<String, Map<String, String>> {
        val title = CANCEL_OPTIONS[rcOptionId]
        return if (title != null) {
            rcOptionId to mapOf(CTX_BUILD to buildType, CTX_TITLE to title)
        } else {
            OPTION_OTHER to mapOf(CTX_BUILD to buildType, CTX_RC_OPTION to rcOptionId)
        }
    }

    fun buildType(debug: Boolean): String = if (debug) "debug" else "release"

    /** Everything injectable so the JVM tests drive time and transport. */
    fun create(
        stores: SignalStores,
        transport: Transport,
        device: DeviceInfo,
        host: HostState = NotBusy,
        clock: Clock = SystemClock,
    ): Signals = SignalEngine(config = config(), stores = stores, transport = transport, clock = clock, host = host, device = device)
}

/** Counts days between cold starts, on the phone only (nothing here is sent). Pure so it is tested on the JVM. */
class SessionGap(private val load: () -> Long, private val save: (Long) -> Unit) {
    /** Call once per cold start. Returns whole days since the previous cold start, or null on the first one ever. */
    fun onColdStart(nowMs: Long): Long? {
        val today = Math.floorDiv(nowMs, 86_400_000L)
        val prev = load()
        save(today)
        return if (prev < 0) null else (today - prev).coerceAtLeast(0)
    }
}
