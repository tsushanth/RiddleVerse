package com.kreativekoala.riddleverse

import android.app.Application
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.kreativekoala.ratingkit.RatingEvent
import com.kreativekoala.ratingkit.RatingEvent.BlockReason
import com.kreativekoala.ratingkit.RatingEvent.Source
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The first good results give the Play review ask the screen. Since October 14 of 16 skipped asks were the reminder offer,
 * which held the very first result. The offer (and the account nudge) now wait until RatingKit settled the ask, at most twice.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class RatingFirstTest {
    private val ctx: Context = ApplicationProvider.getApplicationContext()
    private val src = File("src/main/java/com/kreativekoala/riddleverse")
    private fun text(name: String) = File(src, name).readText()

    @Before fun clear() { ctx.getSharedPreferences("rating_moments", Context.MODE_PRIVATE).edit().clear().commit() }

    @Test fun firstGoodResultYieldsTheScreenToTheAsk() =
        assertTrue(RatingMoments.takeReminderYield(ctx, solveJustRecorded = true))

    @Test fun noSolveNoYield() =
        assertFalse(RatingMoments.takeReminderYield(ctx, solveJustRecorded = false))

    @Test fun yieldsAreCappedSoTheReminderIsNeverStarved() {
        repeat(RatingMoments.MAX_YIELDS) { assertTrue(RatingMoments.takeReminderYield(ctx, true)) }
        assertFalse(RatingMoments.takeReminderYield(ctx, true))
    }

    @Test fun anAskSettlesIt() {
        assertTrue(RatingMoments.settlesAsk(RatingEvent.AskAttempted(Source.TRACK_ACTION, 1)))
        assertTrue(RatingMoments.settlesAsk(RatingEvent.FlowResult(Source.TRACK_ACTION, 1500, true)))
        RatingMoments.markAskSettled(ctx)
        assertFalse(RatingMoments.takeReminderYield(ctx, true))
    }

    @Test fun cooldownMaxAttemptsAndRetryLaterSettleIt() {
        for (r in listOf(BlockReason.COOLDOWN, BlockReason.MAX_ATTEMPTS, BlockReason.RETRY_LATER)) {
            assertTrue(RatingMoments.settlesAsk(RatingEvent.Blocked(Source.TRACK_ACTION, r)))
        }
        RatingMoments.markAskSettled(ctx)
        assertFalse(RatingMoments.takeReminderYield(ctx, true))
    }

    @Test fun aGateOrAnErrorDoesNotSettleIt() {
        for (r in listOf(BlockReason.ASK_GATE, BlockReason.RECENT_ERROR, BlockReason.ACTIVITY_FINISHING)) {
            assertFalse(RatingMoments.settlesAsk(RatingEvent.Blocked(Source.TRACK_ACTION, r)))
        }
        assertFalse(RatingMoments.settlesAsk(RatingEvent.MomentRecorded(Source.TRACK_ACTION, 1)))
        assertFalse(RatingMoments.settlesAsk(RatingEvent.Eligible(Source.TRACK_ACTION)))
    }

    @Test fun resultScreensHoldTheOffersBackWhenTheAskGoesFirst() {
        val completion = text("DailyCompletionScreen.kt")
        assertTrue(completion.contains("offerReminder = finished && !ratingFirst && Retention.shouldOfferReminder(this)"))
        assertTrue(completion.contains("!offerReminder && !ratingFirst && SignupPromptPolicy.shouldShow("))
        val daily = text("DailyPuzzleUi.kt")
        assertTrue(daily.contains("if (!ratingFirst) ReminderOfferCard()"))
        assertTrue(daily.contains("!ratingFirst && Retention.shouldOfferReminder(context)"))
    }

    @Test fun theListenerFeedsTheSettledFlagOffTheMainThread() {
        assertTrue(text("AppStartup.kt").contains("RatingMoments.onRatingEvent(application, e)"))
        assertTrue(text("RatingMoments.kt").contains("AppStartup.post { markAskSettled(app) }"))
        assertTrue(text("AppStartup.kt").contains("\"rating_moments\","))
    }

    @Test fun enjoyStillComesOnlyAfterTheAsk() {
        val moments = text("RatingMoments.kt")
        val ask = moments.indexOf("RatingKit.askIfPending(activity)\n                // Same calm moment")
        val enjoy = moments.indexOf("EnjoyPrompt.maybeShow(activity, enjoyPlacement)")
        assertTrue(ask in 0 until enjoy)
    }
}
