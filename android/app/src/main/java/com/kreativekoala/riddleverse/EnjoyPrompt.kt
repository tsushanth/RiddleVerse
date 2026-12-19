package com.kreativekoala.riddleverse

import android.app.Activity
import com.kreativekoala.enjoy.Enjoy
import com.kreativekoala.riddleverse.lifecycle.FeedbackSignals

/**
 * App glue for "Enjoying RiddleVerse?" (RatingKit-Android `:enjoy`). The module owns eligibility (3 good sets on 3 different
 * days, or 5 in total; once per install; never after an answer or two dismissals) and keeps apart from the Play review ask and
 * the WhatsNew card. This adds RiddleVerse's own "What kept you away?" check-in: one question per session either way.
 *
 * Called only from the calm moment of [AskForRatingWhenSettled] (result screens with no ad, account nudge or reminder offer)
 * and the Home retry, always after `RatingKit.askIfPending`. The answer never decides whether Play's review card shows.
 * Answers go to https://kreativekoala.llc/api/feedback (HttpSink) with package, version, locale, answer and the optional text.
 */
object EnjoyPrompt {
    fun maybeShow(activity: Activity) {
        if (FeedbackSignals.promptThisProcess) return
        if (Enjoy.maybeShow(activity)) FeedbackSignals.noteOtherPromptShown()
    }

    /** The module sends string params; `has_text` goes to analytics as a boolean. Never carries the typed text. */
    fun analyticsParams(params: Map<String, String>): Map<String, Any> =
        params.mapValues { (k, v) -> if (k == "has_text") v.toBoolean() else v }
}
