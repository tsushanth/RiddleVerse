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
    }

    /** Analytics name for a result screen that skipped the ask because something else held the player's attention. */
    const val SCREEN_BUSY_EVENT = "rating_screen_busy"

    /** Busy reasons, sent as the `why` param of [SCREEN_BUSY_EVENT]. */
    const val BUSY_AD = "ad"
    const val BUSY_SIGNUP_PROMPT = "signup_prompt"
    const val BUSY_REMINDER_OFFER = "reminder_offer"

    /** First thing holding the result screen, or null when it is free for the review ask. */
    fun busyReason(showingAd: Boolean, signupPromptDue: Boolean, reminderOffered: Boolean): String? = when {
        showingAd -> BUSY_AD
        signupPromptDue -> BUSY_SIGNUP_PROMPT
        reminderOffered -> BUSY_REMINDER_OFFER
        else -> null
    }
}

/**
 * Asks (if a solve is waiting and the policy agrees) about 1.5 s after this screen is in front of the player. [busyReason]
 * returns why the screen is not free (ad, account nudge, reminder offer), or null when it is: a busy screen keeps the solve
 * waiting for the next result screen and logs [RatingMoments.SCREEN_BUSY_EVENT], so a skipped ask is visible in analytics.
 */
@Composable
fun AskForRatingWhenSettled(busyReason: () -> String?) {
    val activity = LocalContext.current as? ComponentActivity ?: return
    LaunchedEffect(activity) {
        activity.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            delay(RatingMoments.ASK_DELAY_MS)
            val busy = busyReason()
            if (busy == null) {
                AppStartup.ensureRatingKit()
                RatingKit.askIfPending(activity)
            } else {
                AnalyticsManager.getInstance()?.track(AnalyticsEvent(RatingMoments.SCREEN_BUSY_EVENT, mapOf("why" to busy)))
            }
        }
    }
}
