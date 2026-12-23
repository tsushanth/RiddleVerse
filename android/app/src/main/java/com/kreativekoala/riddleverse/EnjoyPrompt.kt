package com.kreativekoala.riddleverse

import android.app.Activity
import com.kreativekoala.enjoy.Enjoy
import com.kreativekoala.riddleverse.lifecycle.FeedbackSignals

/**
 * App glue for "Enjoying RiddleVerse?" (RatingKit-Android `:enjoy`). The module owns eligibility: after any finished set or
 * first daily solve from the first one ([RatingMoments.recordSolve] / [RatingMoments.recordEnjoyAction]), only in a session that
 * recorded one, at most once per session; Yes waits 14 days, No 3 days, a dismissal only until the next session. It keeps apart
 * from the Play review ask and the WhatsNew card. This adds RiddleVerse's own "What kept you away?" check-in: one question per
 * session either way.
 *
 * Called only from the calm moment of [AskForRatingWhenSettled] (result screens with no account nudge or reminder offer)
 * and the Home retry, always after `RatingKit.askIfPending`. The answer never decides whether Play's review card shows.
 * Answers go to https://kreativekoala.llc/api/feedback (HttpSink) with package, version, locale, answer and the optional text.
 */
object EnjoyPrompt {
    /** Where the question was offered (sent with every event and answer). */
    const val PLACEMENT_RESULT = "result_screen"
    const val PLACEMENT_DAILY_RESULT = "daily_result"
    const val PLACEMENT_HOME = "home"

    fun maybeShow(activity: Activity, placement: String) {
        if (FeedbackSignals.promptThisProcess) return
        if (Enjoy.maybeShow(activity, placement)) FeedbackSignals.noteOtherPromptShown()
    }

    /** The module sends string params; `has_text` goes to analytics as a boolean. Never carries the typed text. */
    fun analyticsParams(params: Map<String, String>): Map<String, Any> =
        params.mapValues { (k, v) -> if (k == "has_text") v.toBoolean() else v }
}
