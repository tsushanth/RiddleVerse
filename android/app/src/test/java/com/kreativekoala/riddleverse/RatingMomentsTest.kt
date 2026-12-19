package com.kreativekoala.riddleverse

import com.kreativekoala.ratingkit.RatingPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import java.util.concurrent.TimeUnit
import org.junit.Test
import java.io.File

/** Guards where the Play review ask lives: on result screens that stay, never on a screen that closes itself. */
class RatingMomentsTest {
    private val src = File("src/main/java/com/kreativekoala/riddleverse")
    private fun text(name: String) = File(src, name).readText()

    @Test fun aResultWithARightAnswerCounts() =
        assertTrue(RatingMoments.countsAsSuccess(isResult = true, correctAnswers = 1, cutShort = false))

    @Test fun nothingRightDoesNotCount() =
        assertFalse(RatingMoments.countsAsSuccess(isResult = true, correctAnswers = 0, cutShort = false))

    @Test fun aSetCutShortByAFailedFetchDoesNotCount() =
        assertFalse(RatingMoments.countsAsSuccess(isResult = true, correctAnswers = 4, cutShort = true))

    @Test fun nonResultScreensDoNotCount() =
        assertFalse(RatingMoments.countsAsSuccess(isResult = false, correctAnswers = 4, cutShort = false))

    @Test fun thePuzzleScreenNeverAsks() {
        val puzzle = text("PuzzleActivity.kt")
        assertFalse(puzzle.contains("RatingKit.trackAction"))
        assertFalse(puzzle.contains("askIfPending"))
    }

    @Test fun bothResultScreensAsk() {
        assertTrue(text("DailyCompletionScreen.kt").contains("AskForRatingWhenSettled"))
        assertTrue(text("DailyPuzzleUi.kt").contains("AskForRatingWhenSettled"))
    }

    @Test fun theFetchErrorPathMarksTheSetAsCutShort() =
        assertTrue(text("PuzzleCompletionHandler.kt").contains("endedByFetchError = true"))

    // The review ask config. With RatingKit's defaults (2 moments, 2 days) no GA moment from 20 Nov to 17 Dec became eligible.
    private val now = 1_800_000_000_000L
    private val day = TimeUnit.DAYS.toMillis(1)
    private fun decide(s: RatingPolicy.State, at: Long = now) =
        RatingPolicy.decide(s, at, RatingMoments.CONFIG, RatingPolicy.Trigger.MOMENT)

    @Test fun theFirstGoodSetOnInstallDayIsEnough() =
        assertEquals(RatingPolicy.Decision.Ask, decide(RatingPolicy.State(firstOpenAt = now - 60_000, moments = 1)))

    @Test fun noSolveNoAsk() =
        assertEquals(RatingPolicy.Decision.Wait("not_enough_moments"), decide(RatingPolicy.State(firstOpenAt = now - 60_000, moments = 0)))

    @Test fun atMostOneAskPer30Days() {
        val asked = RatingPolicy.State(firstOpenAt = now - 90 * day, moments = 1, attempts = 1, lastAttemptAt = now - 29 * day)
        assertEquals(RatingPolicy.Decision.Wait("gap"), decide(asked))
        assertEquals(RatingPolicy.Decision.Ask, decide(asked.copy(lastAttemptAt = now - 30 * day)))
        val twice = asked.copy(attempts = 2, lastAttemptAt = now - 59 * day)
        assertEquals(RatingPolicy.Decision.Wait("gap"), decide(twice))
    }

    @Test fun lifetimeCapIsKept() {
        assertTrue(RatingMoments.CONFIG.maxAttempts in 1..4)
        assertTrue(RatingMoments.CONFIG.gapsDays.all { it >= 30 })
        val capped = RatingPolicy.State(firstOpenAt = now - 400 * day, moments = 5, attempts = RatingMoments.CONFIG.maxAttempts, lastAttemptAt = now - 200 * day)
        assertEquals(RatingPolicy.Decision.Wait("max_attempts"), decide(capped))
    }

    @Test fun anErrorStillQuietsTheAsk() =
        assertEquals(RatingPolicy.Decision.Wait("recent_error"), decide(RatingPolicy.State(firstOpenAt = now - day, moments = 1, lastErrorAt = now - 60_000)))

    @Test fun startupInitPassesTheConfig() =
        assertTrue(text("AppStartup.kt").contains("config = RatingMoments.CONFIG"))

    @Test fun aFreeScreenHasNoBusyReason() =
        assertNull(RatingMoments.busyReason(showingAd = false, signupPromptDue = false, reminderOffered = false))

    @Test fun aBusyScreenSaysWhy() {
        assertEquals("ad", RatingMoments.busyReason(showingAd = true, signupPromptDue = true, reminderOffered = true))
        assertEquals("signup_prompt", RatingMoments.busyReason(showingAd = false, signupPromptDue = true, reminderOffered = true))
        assertEquals("reminder_offer", RatingMoments.busyReason(showingAd = false, signupPromptDue = false, reminderOffered = true))
    }

    // A skipped ask stays pending and Home retries it once per session.
    @Test fun nothingSkippedNothingToRetry() {
        val d = RatingMoments.DeferredAsk()
        assertFalse(d.due)
        assertFalse(d.takeRetry())
    }

    @Test fun aBusyScreenLeavesTheAskForHomeOnce() {
        val d = RatingMoments.DeferredAsk()
        d.noteBusy()
        assertTrue(d.due)
        assertTrue(d.takeRetry())
        assertFalse(d.due)
        assertFalse(d.takeRetry())
    }

    @Test fun atMostOneHomeRetryPerSession() {
        val d = RatingMoments.DeferredAsk()
        d.noteBusy()
        assertTrue(d.takeRetry())
        d.noteBusy()
        assertFalse(d.due)
        assertFalse(d.takeRetry())
    }

    @Test fun aLaterFreeResultScreenAskClearsTheRetry() {
        val d = RatingMoments.DeferredAsk()
        d.noteBusy()
        d.noteAskedOnResultScreen()
        assertFalse(d.due)
        assertFalse(d.takeRetry())
        d.noteBusy()
        assertTrue(d.takeRetry())
    }

    @Test fun repeatedBusyScreensStillGiveOneRetry() {
        val d = RatingMoments.DeferredAsk()
        d.noteBusy(); d.noteBusy(); d.noteBusy()
        assertTrue(d.takeRetry())
        assertFalse(d.takeRetry())
    }

    @Test fun homeRetriesTheSkippedAsk() {
        assertTrue(text("HomeActivity.kt").contains("retrySkippedRatingAskOnHome(this)"))
        val moments = text("RatingMoments.kt")
        assertTrue(moments.contains("deferredAsk.noteBusy()"))
        assertTrue(moments.contains("RatingKit.askIfPending(activity)"))
    }
}
