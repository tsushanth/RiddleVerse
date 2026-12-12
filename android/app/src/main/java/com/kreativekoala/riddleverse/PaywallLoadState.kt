package com.kreativekoala.riddleverse

/** What the subscription paywall should show while its RevenueCat packages load. */
internal enum class PaywallLoad { LOADING, READY, UNAVAILABLE }

/** How long the paywall waits for packages before it offers a retry instead of a spinner. */
internal const val PAYWALL_LOAD_TIMEOUT_MS = 10_000L

/**
 * READY as soon as there is at least one package. Otherwise LOADING until the offerings request has answered
 * (empty, no current offering, or an error) or [timedOut]; after that UNAVAILABLE, which the UI shows as a retry state.
 */
internal fun paywallLoadState(packageCount: Int, loadFinished: Boolean, timedOut: Boolean): PaywallLoad = when {
    packageCount > 0 -> PaywallLoad.READY
    loadFinished || timedOut -> PaywallLoad.UNAVAILABLE
    else -> PaywallLoad.LOADING
}
