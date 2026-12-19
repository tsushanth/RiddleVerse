package com.kreativekoala.riddleverse

import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.kreativekoala.ratingkit.RatingKit
import com.kreativekoala.ratingkit.RatingPolicy
import kotlinx.coroutines.delay

/**
 * Where a solve counts towards the Play review ask. The solve is recorded as soon as the result is built, and the ask
 * happens on the result screen that stays: never from the puzzle screen, which closes itself as soon as a set ends.
 */
object RatingMoments {
    const val ASK_DELAY_MS = 1_500L

    /**
     * The first good set is the moment: no second solve or waiting day needed (same as MeetingMind, the one app whose asks
     * reached Play). RatingKit's defaults (2 moments, 2 days) never let a solve through here: most players solve on their
     * install day, a waiting solve expires after 48 h, and the first result screens are taken by the reminder offer and the
     * account nudge. Caps stay: 3 asks per install, 30 then 60 days apart, nothing within 2 h of an error.
     */
    val CONFIG = RatingPolicy.Config(minMoments = 1, minDaysSinceFirstOpen = 0, gapsDays = listOf(30, 60))

    /** Intent extra: the set ended because the next puzzle could not be fetched. */
    const val EXTRA_CUT_SHORT = "ratingSessionCutShort"

    /** A finished set counts only with at least one right answer and when it did not end on a failure. */
    fun countsAsSuccess(isResult: Boolean, correctAnswers: Int, cutShort: Boolean): Boolean =
        isResult && correctAnswers > 0 && !cutShort

    fun recordSolve(context: Context) {
        AppStartup.ensureRatingKit()
        RatingKit.recordSuccess(context)
        // Same success moment counts towards "Enjoying RiddleVerse?" (3 sets on 3 days, or 5 sets).
        com.kreativekoala.enjoy.Enjoy.recordSuccess(context)
    }

    /** Analytics name for a result screen that skipped the ask because something else held the player's attention. */
    const val SCREEN_BUSY_EVENT = "rating_screen_busy"

    /** Busy reasons, sent as the `why` param of [SCREEN_BUSY_EVENT]. */
    const val BUSY_SIGNUP_PROMPT = "signup_prompt"
    const val BUSY_REMINDER_OFFER = "reminder_offer"

    /** First thing holding the result screen, or null when it is free for the review ask. */
    fun busyReason(signupPromptDue: Boolean, reminderOffered: Boolean): String? = when {
        signupPromptDue -> BUSY_SIGNUP_PROMPT
        reminderOffered -> BUSY_REMINDER_OFFER
        else -> null
    }

    /** Analytics name for the one retry per session on Home of an ask that a busy result screen skipped. */
    const val HOME_RETRY_EVENT = "rating_home_retry"

    /** This process's skipped ask, retried at the next calm Home resume. */
    val deferredAsk = DeferredAsk()

    /**
     * Remembers that a result screen skipped the review ask because something else held the player's attention, so Home can
     * retry it once the overlay is gone. In process only: after a cold start the stored solve still waits for the next result
     * screen as before. At most one retry per process. Whether to really ask stays with RatingKit (its gates, caps and the
     * 48 h limit on a waiting solve all still apply). Main thread.
     */
    class DeferredAsk {
        private var deferred = false
        private var retried = false

        /** A result screen was busy: the ask stays pending for Home. */
        fun noteBusy() { if (!retried) deferred = true }

        /** A free result screen asked: nothing left for Home to retry. */
        fun noteAskedOnResultScreen() { deferred = false }

        /** True when Home should schedule a retry: something was skipped and this session's retry is unused. */
        val due: Boolean get() = deferred && !retried

        /** Home is calm now: true exactly once per process when a skipped ask is waiting (then call askIfPending). */
        fun takeRetry(): Boolean {
            if (!due) return false
            deferred = false
            retried = true
            return true
        }
    }
}

/**
 * Home resumed. If a result screen skipped the ask this session, retry it once, [RatingMoments.ASK_DELAY_MS] after Home is in
 * front and only while Home is calm: still resumed and holding window focus (no dialog, Play sheet or check-in over it).
 * A Home that is not calm keeps the retry for its next resume.
 */
fun retrySkippedRatingAskOnHome(activity: ComponentActivity) {
    if (!RatingMoments.deferredAsk.due) return
    activity.window.decorView.postDelayed({
        val calm = !activity.isFinishing && activity.hasWindowFocus() &&
            activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
        if (calm && RatingMoments.deferredAsk.takeRetry()) {
            AnalyticsManager.getInstance()?.track(AnalyticsEvent(RatingMoments.HOME_RETRY_EVENT, emptyMap()))
            AppStartup.ensureRatingKit()
            RatingKit.askIfPending(activity)
            EnjoyPrompt.maybeShow(activity, EnjoyPrompt.PLACEMENT_HOME)
        }
    }, RatingMoments.ASK_DELAY_MS)
}

/**
 * Asks (if a solve is waiting and the policy agrees) about 1.5 s after this screen is in front of the player. [busyReason]
 * returns why the screen is not free (ad, account nudge, reminder offer), or null when it is: a busy screen keeps the solve
 * waiting and logs [RatingMoments.SCREEN_BUSY_EVENT], so a skipped ask is visible in analytics. The skipped ask is retried
 * once this session on the next calm Home resume ([retrySkippedRatingAskOnHome]), or on the next free result screen.
 * A free screen then offers "Enjoying RiddleVerse?" ([EnjoyPrompt], recorded as [enjoyPlacement]), which stays away when
 * the review flow was requested.
 */
@Composable
fun AskForRatingWhenSettled(enjoyPlacement: String, busyReason: () -> String?) {
    val activity = LocalContext.current as? ComponentActivity ?: return
    LaunchedEffect(activity) {
        activity.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            delay(RatingMoments.ASK_DELAY_MS)
            val busy = busyReason()
            if (busy == null) {
                RatingMoments.deferredAsk.noteAskedOnResultScreen()
                AppStartup.ensureRatingKit()
                RatingKit.askIfPending(activity)
                // Same calm moment, after the review ask: shows only if the review flow was not requested this session.
                EnjoyPrompt.maybeShow(activity, enjoyPlacement)
            } else {
                RatingMoments.deferredAsk.noteBusy()
                AnalyticsManager.getInstance()?.track(AnalyticsEvent(RatingMoments.SCREEN_BUSY_EVENT, mapOf("why" to busy)))
            }
        }
    }
}
