package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotifEventsTest {
    @Test fun labelsAreShortLowercaseWordsOnly() {
        assertEquals("daily_reminder", NotifEvents.cleanLabel(NotifEvents.KIND_DAILY_REMINDER))
        assertNull(NotifEvents.cleanLabel("Today's puzzle is ready"))
        assertNull(NotifEvents.cleanLabel(null))
        assertNull(NotifEvents.cleanLabel("x".repeat(25)))
    }

    @Test fun anyFinishedSetOffersTheReminderButNotACutShortOne() {
        // The reminder offer follows countsForEnjoy: a finished set with no right answer still counts (owner 2026-12-25).
        assertTrue(RatingMoments.countsForEnjoy(isResult = true, cutShort = false))
        assertFalse(RatingMoments.countsForEnjoy(isResult = true, cutShort = true))
        assertFalse(RatingMoments.countsForEnjoy(isResult = false, cutShort = false))
    }
}
