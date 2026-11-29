package com.kreativekoala.riddleverse

import org.json.JSONObject

enum class SkipReason { FLAG_OFF, NO_UPDATE, IN_PROGRESS, TOO_NEW, COOLDOWN, CAP, TOO_FRESH, NOT_ALLOWED }

sealed class UpdateDecision {
    /** Start Google Play's flexible update flow. */
    object Start : UpdateDecision()
    data class Skip(val reason: SkipReason) : UpdateDecision()
}

/**
 * Remote switch, read from the same flag file as the supporter offer (app-flags.json). Anything unexpected means OFF.
 */
data class UpdateFlags(val enabled: Boolean = false) {
    companion object {
        const val KEY_ENABLED = "in_app_update"

        fun parse(json: String?): UpdateFlags = try {
            if (json == null) UpdateFlags() else {
                val o = JSONObject(json)
                UpdateFlags(o.opt(KEY_ENABLED) == true)
            }
        } catch (_: Throwable) { UpdateFlags() }
    }
}

/** Everything [InAppUpdateRules.decide] looks at. Plain values, so the rules are JVM-testable. */
data class UpdateInputs(
    val flags: UpdateFlags,
    val currentVersion: Int,
    val availableVersion: Int,
    /** Days since the available version reached this device's Play listing; null = unknown or just released. */
    val stalenessDays: Int?,
    val flexibleAllowed: Boolean,
    val updateInProgress: Boolean,
    /** Separate local days this build has been opened on. */
    val openDays: Int,
    val firstSeenMs: Long?,
    val nowMs: Long,
    val lastPromptMs: Long?,
    /** How many times the update flow has been started for [availableVersion]. */
    val promptsForAvailable: Int,
)

/**
 * When the Play in-app update flow may start. Called only at a calm moment (back on Home after a puzzle ended).
 *
 * Only the flexible flow is used: never on first launch (two separate open days AND at least 24 hours on this build),
 * at most once per 7 days, at most 3 times per available version, and not in the first 2 days after a release so Play's
 * own automatic update gets the first chance.
 */
object InAppUpdateRules {
    private const val DAY_MS = 24 * 3600 * 1000L
    const val MIN_OPEN_DAYS = 2
    const val MIN_SEEN_MS = DAY_MS
    const val COOLDOWN_MS = 7 * DAY_MS
    const val MAX_PROMPTS_PER_VERSION = 3
    const val MIN_STALENESS_DAYS = 2
    const val RESTART_COOLDOWN_MS = DAY_MS
    const val MAX_RESTART_OFFERS = 3

    fun decide(i: UpdateInputs): UpdateDecision {
        fun skip(r: SkipReason) = UpdateDecision.Skip(r)
        if (!i.flags.enabled) return skip(SkipReason.FLAG_OFF)
        if (i.availableVersion <= i.currentVersion) return skip(SkipReason.NO_UPDATE)
        if (i.updateInProgress) return skip(SkipReason.IN_PROGRESS)
        if (i.openDays < MIN_OPEN_DAYS || i.firstSeenMs == null || i.nowMs - i.firstSeenMs < MIN_SEEN_MS) return skip(SkipReason.TOO_NEW)
        val since = i.lastPromptMs?.let { i.nowMs - it }

        if (!i.flexibleAllowed) return skip(SkipReason.NOT_ALLOWED)
        if (since != null && since < COOLDOWN_MS) return skip(SkipReason.COOLDOWN)
        if (i.promptsForAvailable >= MAX_PROMPTS_PER_VERSION) return skip(SkipReason.CAP)
        if ((i.stalenessDays ?: 0) < MIN_STALENESS_DAYS) return skip(SkipReason.TOO_FRESH)
        return UpdateDecision.Start
    }

    /** The "update ready, restart?" offer after a flexible download finished: at most once a day, 3 times per version. */
    fun shouldOfferRestart(flags: UpdateFlags, downloaded: Boolean, lastOfferMs: Long?, offers: Int, nowMs: Long): Boolean =
        flags.enabled && downloaded && offers < MAX_RESTART_OFFERS && (lastOfferMs == null || nowMs - lastOfferMs >= RESTART_COOLDOWN_MS)
}
