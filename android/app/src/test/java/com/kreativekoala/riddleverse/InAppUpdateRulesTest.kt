package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class InAppUpdateRulesTest {
    private val day = 24 * 3600 * 1000L
    private val now = 1_000 * day

    /** A player who qualifies for a flexible prompt; each test changes one thing. */
    private fun inputs(
        flags: UpdateFlags = UpdateFlags(enabled = true),
        current: Int = 188,
        available: Int = 190,
        staleness: Int? = 5,
        flexible: Boolean = true,
        inProgress: Boolean = false,
        openDays: Int = 3,
        firstSeen: Long? = now - 10 * day,
        last: Long? = null,
        prompts: Int = 0,
    ) = UpdateInputs(flags, current, available, staleness, flexible, inProgress, openDays, firstSeen, now, last, prompts)

    private fun skip(i: UpdateInputs) = (InAppUpdateRules.decide(i) as UpdateDecision.Skip).reason

    @Test fun qualifyingPlayerGetsTheFlexibleFlow() {
        assertEquals(UpdateDecision.Start, InAppUpdateRules.decide(inputs()))
    }

    @Test fun flagOffNeverStarts() {
        assertEquals(SkipReason.FLAG_OFF, skip(inputs(flags = UpdateFlags())))
        assertFalse(UpdateFlags().enabled)
    }

    @Test fun nothingNewerMeansNoPrompt() {
        assertEquals(SkipReason.NO_UPDATE, skip(inputs(available = 188)))
        assertEquals(SkipReason.NO_UPDATE, skip(inputs(available = 0)))
    }

    @Test fun neverOnFirstLaunch() {
        assertEquals(SkipReason.TOO_NEW, skip(inputs(openDays = 1)))
        assertEquals(SkipReason.TOO_NEW, skip(inputs(openDays = 0)))
        assertEquals(SkipReason.TOO_NEW, skip(inputs(firstSeen = null)))
        // Two separate days, but the build has been seen for under 24 hours.
        assertEquals(SkipReason.TOO_NEW, skip(inputs(openDays = 2, firstSeen = now - 6 * 3600 * 1000L)))
        assertTrue(InAppUpdateRules.decide(inputs(openDays = 2, firstSeen = now - day)) is UpdateDecision.Start)
    }

    @Test fun atMostOncePerSevenDays() {
        assertEquals(SkipReason.COOLDOWN, skip(inputs(last = now - 6 * day)))
        assertEquals(SkipReason.COOLDOWN, skip(inputs(last = now - 1)))
        assertTrue(InAppUpdateRules.decide(inputs(last = now - 7 * day)) is UpdateDecision.Start)
    }

    @Test fun capPerAvailableVersion() {
        assertEquals(SkipReason.CAP, skip(inputs(prompts = 3)))
        assertTrue(InAppUpdateRules.decide(inputs(prompts = 2, last = now - 8 * day)) is UpdateDecision.Start)
    }

    @Test fun brandNewReleaseWaitsForPlayAutoUpdate() {
        assertEquals(SkipReason.TOO_FRESH, skip(inputs(staleness = 0)))
        assertEquals(SkipReason.TOO_FRESH, skip(inputs(staleness = null)))
        assertEquals(SkipReason.TOO_FRESH, skip(inputs(staleness = 1)))
        assertTrue(InAppUpdateRules.decide(inputs(staleness = 2)) is UpdateDecision.Start)
    }

    @Test fun flexibleNotAllowedMeansSkip() {
        assertEquals(SkipReason.NOT_ALLOWED, skip(inputs(flexible = false)))
    }

    @Test fun anUpdateAlreadyRunningIsLeftAlone() {
        assertEquals(SkipReason.IN_PROGRESS, skip(inputs(inProgress = true)))
    }

    @Test fun aCriticalVersionKeyIsIgnored() {
        // There is no immediate flow: the old `update_critical_min_version` key changes nothing.
        val withKey = UpdateFlags.parse("""{"in_app_update":true,"update_critical_min_version":190}""")
        assertEquals(UpdateFlags(true), withKey)
        assertEquals(SkipReason.TOO_FRESH, skip(inputs(flags = withKey, staleness = 0)))
        assertEquals(SkipReason.COOLDOWN, skip(inputs(flags = withKey, last = now - 3600 * 1000L)))
        assertEquals(SkipReason.CAP, skip(inputs(flags = withKey, prompts = 3, last = now - 8 * day)))
    }

    @Test fun restartIsOfferedOnlyWhenDownloadedAndNotRecently() {
        val on = UpdateFlags(enabled = true)
        assertTrue(InAppUpdateRules.shouldOfferRestart(on, downloaded = true, lastOfferMs = null, offers = 0, nowMs = now))
        assertFalse(InAppUpdateRules.shouldOfferRestart(on, downloaded = false, lastOfferMs = null, offers = 0, nowMs = now))
        assertFalse(InAppUpdateRules.shouldOfferRestart(UpdateFlags(), downloaded = true, lastOfferMs = null, offers = 0, nowMs = now))
        assertFalse(InAppUpdateRules.shouldOfferRestart(on, downloaded = true, lastOfferMs = now - 3600 * 1000L, offers = 1, nowMs = now))
        assertTrue(InAppUpdateRules.shouldOfferRestart(on, downloaded = true, lastOfferMs = now - day, offers = 1, nowMs = now))
        assertFalse(InAppUpdateRules.shouldOfferRestart(on, downloaded = true, lastOfferMs = now - 5 * day, offers = 3, nowMs = now))
    }

    @Test fun flagFileParsing() {
        assertEquals(UpdateFlags(true), UpdateFlags.parse("""{"supporter_offer":false,"in_app_update":true}"""))
        assertEquals(UpdateFlags(false), UpdateFlags.parse("""{"supporter_offer":true}"""))
        assertEquals(UpdateFlags(true), UpdateFlags.parse("""{"in_app_update":true}"""))
        assertEquals(UpdateFlags(), UpdateFlags.parse(null))
        assertEquals(UpdateFlags(), UpdateFlags.parse("not json"))
        assertEquals(UpdateFlags(), UpdateFlags.parse("""{"in_app_update":"yes"}"""))
    }
}
