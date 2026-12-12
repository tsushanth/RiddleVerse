package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Test

/** The Upgrade paywall never spins forever and never composes with no packages. */
class PaywallLoadStateTest {
    @Test fun packagesPresentIsReadyWhateverElse() {
        assertEquals(PaywallLoad.READY, paywallLoadState(2, loadFinished = false, timedOut = false))
        assertEquals(PaywallLoad.READY, paywallLoadState(1, loadFinished = true, timedOut = true))
    }

    @Test fun noPackagesYetIsLoading() {
        assertEquals(PaywallLoad.LOADING, paywallLoadState(0, loadFinished = false, timedOut = false))
    }

    @Test fun answeredWithNoPackagesIsUnavailable() {
        // offerings error, no current offering, or an empty current offering
        assertEquals(PaywallLoad.UNAVAILABLE, paywallLoadState(0, loadFinished = true, timedOut = false))
    }

    @Test fun noAnswerWithinTheTimeoutIsUnavailable() {
        assertEquals(PaywallLoad.UNAVAILABLE, paywallLoadState(0, loadFinished = false, timedOut = true))
    }
}
