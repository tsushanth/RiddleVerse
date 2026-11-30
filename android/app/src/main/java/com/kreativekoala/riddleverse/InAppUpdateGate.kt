package com.kreativekoala.riddleverse

import java.util.TimeZone

/** Minimal key/value store so [InAppUpdateGate] is JVM-testable (SharedPreferences in production). */
interface UpdateStore {
    fun get(key: String): String?
    fun put(key: String, value: String)
}

data class UpdateSnapshot(val openDays: Int, val firstSeenMs: Long?, val lastPromptMs: Long?, val promptsForAvailable: Int)
data class RestartState(val lastOfferMs: Long?, val offers: Int)

/**
 * Bookkeeping for the in-app update prompt, on this device only. Nothing here leaves the phone.
 * Counts separate local days the app was opened (the last few are enough), when the update flow was last started and
 * how often per available version, the version a player accepted, and the restart offers.
 */
class InAppUpdateGate(
    private val store: UpdateStore,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val offsetMs: (Long) -> Long = { TimeZone.getDefault().getOffset(it).toLong() },
) {
    private companion object {
        const val DAY_MS = 24 * 3600 * 1000L
        const val MAX_DAYS_KEPT = 5
        const val K_FIRST_SEEN = "upd_first_seen"
        const val K_DAYS = "upd_days"
        const val K_LAST_PROMPT = "upd_last_prompt"
        const val K_PROMPT_VERSION = "upd_prompt_version"
        const val K_PROMPT_COUNT = "upd_prompt_count"
        const val K_ACCEPTED = "upd_accepted_version"
        const val K_PENDING = "upd_pending_version"
        const val K_RESTART_AT = "upd_restart_at"
        const val K_RESTART_VERSION = "upd_restart_version"
        const val K_RESTART_COUNT = "upd_restart_count"
    }

    private fun localDay(ms: Long): Long = Math.floorDiv(ms + offsetMs(ms), DAY_MS)
    private fun long(key: String): Long? = store.get(key)?.toLongOrNull()
    private fun int(key: String): Int = store.get(key)?.toIntOrNull() ?: 0
    private fun days(): List<Long> = store.get(K_DAYS).orEmpty().split(',').mapNotNull { it.trim().toLongOrNull() }

    /** Call once per app start. Records the first time this build ran and today's local day. */
    @Synchronized
    fun noteAppOpen() {
        val now = clock()
        if (long(K_FIRST_SEEN) == null) store.put(K_FIRST_SEEN, now.toString())
        val today = localDay(now)
        val kept = days()
        if (today !in kept) store.put(K_DAYS, (kept + today).sorted().takeLast(MAX_DAYS_KEPT).joinToString(","))
    }

    @Synchronized
    fun snapshot(availableVersion: Int): UpdateSnapshot = UpdateSnapshot(
        openDays = days().distinct().size,
        firstSeenMs = long(K_FIRST_SEEN),
        lastPromptMs = long(K_LAST_PROMPT),
        promptsForAvailable = if (int(K_PROMPT_VERSION) == availableVersion) int(K_PROMPT_COUNT) else 0,
    )

    /** Called BEFORE Play is asked, so a crash or a slow dialog can never produce a second prompt. */
    @Synchronized
    fun recordPrompt(availableVersion: Int) {
        val same = int(K_PROMPT_VERSION) == availableVersion
        store.put(K_PROMPT_COUNT, ((if (same) int(K_PROMPT_COUNT) else 0) + 1).toString())
        store.put(K_PROMPT_VERSION, availableVersion.toString())
        store.put(K_LAST_PROMPT, clock().toString())
    }

    /**
     * Marks that Play's dialog was requested for [availableVersion]. Stored on the device because the app can be killed
     * while the dialog is open; the player's answer then reaches the next process, which still needs to know which
     * version it was for.
     */
    @Synchronized
    fun recordPending(availableVersion: Int) { store.put(K_PENDING, availableVersion.toString()) }

    /** The version of the dialog that is waiting for an answer, or 0. Reading it spends it: one answer, one report. */
    @Synchronized
    fun takePending(): Int {
        val v = int(K_PENDING)
        if (v != 0) store.put(K_PENDING, "0")
        return v
    }

    @Synchronized
    fun recordAccepted(availableVersion: Int) { store.put(K_ACCEPTED, availableVersion.toString()) }

    /** True once, the first time this build is at or above a version the player accepted. */
    @Synchronized
    fun takeCompleted(currentVersion: Int): Boolean {
        val accepted = int(K_ACCEPTED)
        if (accepted <= 0 || currentVersion < accepted) return false
        store.put(K_ACCEPTED, "0")
        return true
    }

    @Synchronized
    fun restartState(downloadedVersion: Int): RestartState =
        RestartState(long(K_RESTART_AT), if (int(K_RESTART_VERSION) == downloadedVersion) int(K_RESTART_COUNT) else 0)

    @Synchronized
    fun recordRestartOffered(downloadedVersion: Int) {
        val same = int(K_RESTART_VERSION) == downloadedVersion
        store.put(K_RESTART_COUNT, ((if (same) int(K_RESTART_COUNT) else 0) + 1).toString())
        store.put(K_RESTART_VERSION, downloadedVersion.toString())
        store.put(K_RESTART_AT, clock().toString())
    }
}
