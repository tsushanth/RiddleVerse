package com.kreativekoala.riddleverse

import android.content.Context
import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener

/**
 * Reads the Play install referrer once, on a new install's first launches, and reports one aggregate install_referrer event when it
 * is a shared-game link (see [InstallReferrerParser]). Joined to the funnel's first_open on install_id this attributes new installs
 * to shared games. Nothing is stored beyond a "done" flag; the game id in the referrer is not sent. OFF unless
 * BuildConfig.SHARE_LOOP_ENABLED. Never throws, never blocks: the Play service call is asynchronous.
 */
object InstallReferrerReader {
    private const val PREFS = "install_referrer_state"
    private const val K_DONE = "done"
    /** Same rule as the funnel: an install older than this when the reader first runs is an update, not a new install. */
    private const val NEW_INSTALL_MS = FunnelState.LEGACY_AFTER_MS

    /** Pure decision, unit tested: read the referrer only for a recent install that has not been read yet. */
    internal fun shouldRead(enabled: Boolean, alreadyDone: Boolean, installTimeMs: Long, nowMs: Long): Boolean =
        enabled && !alreadyDone && nowMs - installTimeMs <= NEW_INSTALL_MS

    fun readOnce(context: Context, installTimeMs: Long) {
        try {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            if (!shouldRead(BuildConfig.SHARE_LOOP_ENABLED, prefs.getBoolean(K_DONE, false), installTimeMs, System.currentTimeMillis())) return
            val client = InstallReferrerClient.newBuilder(context).build()
            client.startConnection(object : InstallReferrerStateListener {
                override fun onInstallReferrerSetupFinished(responseCode: Int) {
                    try {
                        when (responseCode) {
                            InstallReferrerClient.InstallReferrerResponse.OK -> {
                                InstallReferrerParser.parse(client.installReferrer.installReferrer)?.let { PuzzleEvents.installReferrer(it.channel) }
                                prefs.edit().putBoolean(K_DONE, true).apply()
                            }
                            // Not available on this device: do not ask again. SERVICE_UNAVAILABLE / DISCONNECTED: try on the next launch.
                            InstallReferrerClient.InstallReferrerResponse.FEATURE_NOT_SUPPORTED -> prefs.edit().putBoolean(K_DONE, true).apply()
                            else -> Unit
                        }
                    } catch (_: Throwable) {
                    } finally {
                        try { client.endConnection() } catch (_: Throwable) { }
                    }
                }
                override fun onInstallReferrerServiceDisconnected() {}
            })
        } catch (_: Throwable) { }
    }
}
