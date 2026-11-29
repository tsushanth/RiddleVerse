package com.kreativekoala.riddleverse

import android.content.Context
import okhttp3.Request

/**
 * Android side of the winnable-first-impressions change (logic in WinnableFirstLogic.kt).
 *
 * Off by default: the percent is 0 ([BuildConfig.WINNABLE_FIRST_PERCENT] and `"winnable_first_percent": 0` in app-flags.json),
 * and with 0 nothing here changes behaviour or sends an event. When raised, an install takes part when a hash of its anonymous
 * install id falls under the percent; the others are the comparison group and only report that they were not in it.
 * The percent can be changed without a release through the static app-flags.json the supporter flag already reads
 * (cached, refreshed at most every 12 hours, a failed fetch keeps the last value). Debug builds can override it with the
 * "debug_percent" value of the [PREFS] file. No Firestore and no other remote service.
 *
 * Every read here touches SharedPreferences or the stats file: call from a background thread.
 */
object WinnableFirst {
    private const val PREFS = "winnable_first_v1"
    private const val K_DEBUG_PERCENT = "debug_percent"
    private const val K_WON = "won_types"
    private const val K_REMOTE = "remote_percent"
    private const val K_REMOTE_AT = "remote_at"
    private const val FLAG_URL = "https://puzzleverseai.com/app-flags.json"
    private const val FLAG_TTL_MS = 12 * 3600 * 1000L
    private const val ONCE_PREFIX = "once_"

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun percent(c: Context): Int {
        val p = prefs(c)
        val override = if (BuildConfig.DEBUG) p.getInt(K_DEBUG_PERCENT, -1) else -1
        if (override >= 0) return WinnableArm.clampPercent(override)
        val remote = if (p.contains(K_REMOTE)) p.getInt(K_REMOTE, 0) else null
        return WinnableRemote.effective(remote, BuildConfig.WINNABLE_FIRST_PERCENT)
    }

    /** Refreshes the cached percent from app-flags.json (at most every 12 h). Background thread only. Never throws. */
    fun refreshRemote(c: Context) {
        try {
            val p = prefs(c)
            if (System.currentTimeMillis() - p.getLong(K_REMOTE_AT, 0L) <= FLAG_TTL_MS) return
            val body = try {
                HttpClientProvider.client.newCall(Request.Builder().url(FLAG_URL).build()).execute().use {
                    if (it.isSuccessful) it.body?.string() else null
                }
            } catch (_: Throwable) { null }
            // A failed fetch keeps the last value (the time still moves, so a dead endpoint is not hammered). A readable file
            // without the key clears the cached value, so the build default applies again.
            if (body != null) {
                val v = WinnableRemote.parsePercent(body)
                p.edit().apply { if (v != null) putInt(K_REMOTE, v) else remove(K_REMOTE) }.apply()
            }
            p.edit().putLong(K_REMOTE_AT, System.currentTimeMillis()).apply()
        } catch (_: Throwable) { }
    }

    /** True while a rollout (even a partial one) is running: the comparison group is measured only then. */
    fun experimentActive(c: Context): Boolean = percent(c) > 0

    /** This install is in the group that gets the change. False while the flag is off or before the install id exists. */
    fun isOn(c: Context): Boolean {
        val p = percent(c)
        if (p <= 0) return false
        val id = PuzzleEvents.installIdOrNull(c) ?: return false
        return WinnableArm.inArm(id, p)
    }

    // ---- what the player has won -------------------------------------------------------------------------

    fun wonTypes(c: Context): Set<String> {
        val own = prefs(c).getStringSet(K_WON, emptySet()) ?: emptySet()
        val fromStats = try {
            UserStatsManager.getInstance(c).getAllUserStats().filterValues { it.wins > 0 }.keys
        } catch (_: Throwable) { emptySet() }
        return own + fromStats
    }

    fun hasWon(c: Context, type: String): Boolean = type in wonTypes(c)

    fun totalWins(c: Context): Int = try {
        val fromStats = UserStatsManager.getInstance(c).getAllUserStats().values.sumOf { it.wins }
        maxOf(fromStats, (prefs(c).getStringSet(K_WON, emptySet()) ?: emptySet()).size)
    } catch (_: Throwable) { 0 }

    fun isEarly(c: Context): Boolean = FirstSessionPlan.isEarlyPlayer(totalWins(c))

    /** A puzzle of [type] was solved (library or daily). The 4x4 starter does not count as a win at Sudoku. */
    fun markWon(c: Context, type: String) {
        try {
            if (type == StarterPuzzle.TELEMETRY_TYPE || type == PuzzleEventsClient.APP_PUZZLE_TYPE) return
            val p = prefs(c)
            val cur = p.getStringSet(K_WON, emptySet()) ?: emptySet()
            if (type in cur) return
            p.edit().putStringSet(K_WON, HashSet(cur).apply { add(type) }).apply()
        } catch (_: Throwable) { }
    }

    // ---- daily puzzle -----------------------------------------------------------------------------------

    /** Level of today's daily for this player. Medium (today's behaviour, nothing stored, nothing sent) while the flag is off. */
    fun dailyDifficulty(c: Context, day: Long, type: String): String {
        if (!experimentActive(c)) return DailyPuzzleSchedule.DIFFICULTY
        val p = prefs(c)
        val r = DailyDifficulty.pinned(
            day, armOn = isOn(c), hasWonGame = hasWon(c, type),
            get = { p.getString(it, null) }, put = { k, v -> p.edit().putString(k, v).apply() },
        )
        if (r.newlyServed) PuzzleEvents.winnable(type, WinnableLabels.dailyServed(r.difficulty))
        return r.difficulty
    }

    // ---- exposure and sources (aggregate, once per install unless noted) ----------------------------------

    /** Sends [label] for [puzzleType] the first time only. */
    fun once(c: Context, label: String, puzzleType: String) {
        try {
            val p = prefs(c)
            val k = ONCE_PREFIX + label
            if (p.getBoolean(k, false)) return
            p.edit().putBoolean(k, true).apply()
            PuzzleEvents.winnable(puzzleType, label)
        } catch (_: Throwable) { }
    }

    /** Which group this install is in, reported once while a rollout is running. */
    fun noteArm(c: Context) {
        if (!experimentActive(c)) return
        if (PuzzleEvents.installIdOrNull(c) == null) return
        once(c, if (isOn(c)) WinnableLabels.ARM_ON else WinnableLabels.ARM_OFF, PuzzleEventsClient.APP_PUZZLE_TYPE)
    }

    /** What the New row led with for an early player: the shortened row (on) or today's row (off). */
    fun noteNewRowLead(c: Context, on: Boolean, leadType: String?) {
        if (!experimentActive(c) || leadType == null) return
        if (PuzzleEvents.installIdOrNull(c) == null) return
        once(c, if (on) WinnableLabels.NEW_ROW_ON else WinnableLabels.NEW_ROW_OFF, leadType)
    }

    /** The first suggested game an early player was shown, and whether it came from the measured list. */
    fun noteSuggestion(c: Context, measured: Boolean, firstType: String?) {
        if (!experimentActive(c) || firstType == null) return
        if (PuzzleEvents.installIdOrNull(c) == null) return
        once(c, if (measured) WinnableLabels.SUGGEST_MEASURED else WinnableLabels.SUGGEST_LEGACY, firstType)
    }

    /** A tap on a suggested game (every tap): who tapped, from which source. */
    fun suggestionTap(measured: Boolean, type: String) {
        PuzzleEvents.winnable(type, if (measured) WinnableLabels.SUGGEST_TAP_MEASURED else WinnableLabels.SUGGEST_TAP_LEGACY)
    }
}
