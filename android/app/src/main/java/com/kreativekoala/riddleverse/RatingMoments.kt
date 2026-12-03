package com.kreativekoala.riddleverse

import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.kreativekoala.ratingkit.RatingKit
import kotlinx.coroutines.delay

/**
 * Where a solve counts towards the Play review ask. The solve is recorded as soon as the result is built, and the ask
 * happens on the result screen that stays: never from the puzzle screen, which closes itself as soon as a set ends.
 */
object RatingMoments {
    const val ASK_DELAY_MS = 1_500L

    /** Intent extra: the set ended because the next puzzle could not be fetched. */
    const val EXTRA_CUT_SHORT = "ratingSessionCutShort"

    /** A finished set counts only with at least one right answer and when it did not end on a failure. */
    fun countsAsSuccess(isResult: Boolean, correctAnswers: Int, cutShort: Boolean): Boolean =
        isResult && correctAnswers > 0 && !cutShort

    fun recordSolve(context: Context) {
        AppStartup.ensureRatingKit()
        RatingKit.recordSuccess(context)
    }
}

/**
 * Asks (if a solve is waiting and the policy agrees) about 1.5 s after this screen is in front of the player. [screenFree]
 * says no while something else is asking for attention (ad, account nudge, reminder offer): the solve then waits for the
 * next result screen.
 */
@Composable
fun AskForRatingWhenSettled(screenFree: () -> Boolean) {
    val activity = LocalContext.current as? ComponentActivity ?: return
    LaunchedEffect(activity) {
        activity.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            delay(RatingMoments.ASK_DELAY_MS)
            if (screenFree()) {
                AppStartup.ensureRatingKit()
                RatingKit.askIfPending(activity)
            }
        }
    }
}
