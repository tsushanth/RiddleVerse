package com.kreativekoala.riddleverse

import android.content.Context
import java.util.concurrent.Executors

/**
 * Android side of the winnable-first-impressions change (logic in WinnableFirstLogic.kt).
 *
 * Off by default: the percent is 0 ([BuildConfig.WINNABLE_FIRST_PERCENT] and `"winnable_first_percent": 0` in app-flags.json).
 * At 0 this file adds no behaviour: no event, no SharedPreferences write (the "winnable_first_v1" file is not even created),
 * no network call, no thread, and every decision below returns what the app does without this change (WinnableFirstOffTest
 * pins that). When raised, an install takes part when a hash of its anonymous install id falls under the percent; the others
 * are the comparison group and only report that they were not in it. No Firestore and no other remote service.
 *
 * The percent can be changed without a release through the static app-flags.json. This file does NOT fetch it: the supporter
 * flag already downloads that same file (at most every 12 hours) in [Supporter.refresh], which hands the body to
 * [applyFlagsBody]. A failed fetch keeps the last value. Debug builds can override the percent with the "debug_percent"
 * value of the [PREFS] file.
 *
 * Reads touch SharedPreferences or the stats file: call from a background thread, except [percentInMemory] and the
 * gates in [markWon] and [solveProps], which only read memory.
 */
object WinnableFirst {
    private const val PREFS = "winnable_first_v1"
    private const val K_DEBUG_PERCENT = "debug_percent"
    private const val K_WON = "won_types"
    private const val K_REMOTE = "remote_percent"
    private const val ONCE_PREFIX = "once_"

    /** The percent as last read, for code that must decide on the main thread without disk access. Build default until [warm]. */
    @Volatile private var memPercent: Int = WinnableRemote.effective(null, BuildConfig.WINNABLE_FIRST_PERCENT)

    // Seams for tests (defaults are what the app uses).
    internal var events: (puzzleType: String, label: String) -> Unit = { t, l -> PuzzleEvents.winnable(t, l) }
    internal var installId: (Context) -> String? = { PuzzleEvents.installIdOrNull(it) }
    private val bgExecutor by lazy { Executors.newSingleThreadExecutor { r -> Thread(r, "winnable-first").apply { isDaemon = true } } }
    internal var background: (Runnable) -> Unit = { r -> try { bgExecutor.execute(r) } catch (_: Throwable) { } }

    internal fun resetForTest() {
        memPercent = WinnableRemote.effective(null, BuildConfig.WINNABLE_FIRST_PERCENT)
        events = { t, l -> PuzzleEvents.winnable(t, l) }
        installId = { PuzzleEvents.installIdOrNull(it) }
        background = { r -> try { bgExecutor.execute(r) } catch (_: Throwable) { } }
    }

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun percent(c: Context): Int {
        val p = prefs(c)
        val override = if (BuildConfig.DEBUG) p.getInt(K_DEBUG_PERCENT, -1) else -1
        val result = if (override >= 0) WinnableArm.clampPercent(override) else {
            val remote = if (p.contains(K_REMOTE)) p.getInt(K_REMOTE, 0) else null
            WinnableRemote.effective(remote, BuildConfig.WINNABLE_FIRST_PERCENT)
        }
        memPercent = result
        return result
    }

    /** Memory only (no disk, safe on the main thread). Equals [percent] once [warm] has run; the build default before that. */
    fun percentInMemory(): Int = memPercent

    /** Reads the percent from disk into memory. Background thread, once at startup. Never throws. */
    fun warm(c: Context) {
        try { percent(c) } catch (_: Throwable) { }
    }

    /**
     * Called with the body of app-flags.json by the code that already downloads it ([Supporter.refresh]); null body (a failed
     * fetch) keeps the last value. Stores a value only when it differs from what the build default already gives, so with the
     * file saying 0 (or nothing) and a build default of 0 nothing is written. Never throws.
     */
    fun applyFlagsBody(c: Context, body: String?) {
        try {
            if (body == null) return
            val p = prefs(c)
            val cached = if (p.contains(K_REMOTE)) p.getInt(K_REMOTE, 0) else null
            when (val u = WinnableRemote.cacheUpdate(body, cached, BuildConfig.WINNABLE_FIRST_PERCENT)) {
                is CacheUpdate.Put -> p.edit().putInt(K_REMOTE, u.percent).apply()
                CacheUpdate.Clear -> p.edit().remove(K_REMOTE).apply()
                CacheUpdate.None -> {}
            }
            percent(c)
        } catch (_: Throwable) { }
    }

    /** True while a rollout (even a partial one) is running: the comparison group is measured only then. */
    fun experimentActive(c: Context): Boolean = percent(c) > 0

    /** This install is in the group that gets the change. False while the flag is off or before the install id exists. */
    fun isOn(c: Context): Boolean {
        val p = percent(c)
        if (p <= 0) return false
        val id = installId(c) ?: return false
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

    /**
     * A puzzle of [type] was solved (library or daily). The 4x4 starter does not count as a win at Sudoku. Called from UI code,
     * so while the flag is off this is a memory read and returns; otherwise the write runs on a background thread. Wins made
     * while the flag is off are not remembered here (library wins are still in the stats file that [wonTypes] also reads).
     */
    fun markWon(c: Context, type: String) {
        try {
            if (type == StarterPuzzle.TELEMETRY_TYPE || type == PuzzleEventsClient.APP_PUZZLE_TYPE) return
            if (memPercent <= 0) return
            val app = c.applicationContext
            background(Runnable { markWonNow(app, type) })
        } catch (_: Throwable) { }
    }

    internal fun markWonNow(c: Context, type: String) {
        try {
            val p = prefs(c)
            val cur = p.getStringSet(K_WON, emptySet()) ?: emptySet()
            if (type in cur) return
            p.edit().putStringSet(K_WON, HashSet(cur).apply { add(type) }).apply()
        } catch (_: Throwable) { }
    }

    // ---- daily puzzle -----------------------------------------------------------------------------------

    /**
     * Level of today's daily for this player. Medium (today's behaviour, nothing stored, nothing sent) while the flag is off,
     * and also before the install id exists (first launch): the group is not known yet, so nothing is pinned for the day.
     */
    fun dailyDifficulty(c: Context, day: Long, type: String): String {
        if (!experimentActive(c)) return DailyPuzzleSchedule.DIFFICULTY
        if (installId(c) == null) return DailyPuzzleSchedule.DIFFICULTY
        val p = prefs(c)
        val r = DailyDifficulty.pinned(
            day, armOn = isOn(c), hasWonGame = hasWon(c, type),
            get = { p.getString(it, null) }, put = { k, v -> p.edit().putString(k, v).apply() },
        )
        if (r.newlyServed) events(type, WinnableLabels.dailyServed(r.difficulty))
        return r.difficulty
    }

    /**
     * Extra properties for the `daily_puzzle_solved` analytics event: the level the player was served, so solve times can be
     * compared by level. Empty (the event is exactly what it was) while the flag is off or nothing was pinned for [day].
     */
    fun solveProps(c: Context, day: Long): Map<String, Any> {
        try {
            if (memPercent <= 0) return emptyMap()
            val level = DailyDifficulty.pinnedLevel(prefs(c).getString(DailyDifficulty.PIN_KEY, null), day) ?: return emptyMap()
            return mapOf("difficulty" to level.lowercase())
        } catch (_: Throwable) { return emptyMap() }
    }

    // ---- Home rows ---------------------------------------------------------------------------------------

    /**
     * The New row for this player. While the flag is off this returns [all] itself (same instance) and does nothing else.
     * Background thread.
     */
    fun newGamesRow(c: Context, all: List<GameRef>): List<GameRef> {
        try {
            if (!experimentActive(c)) return all
            noteArm(c)
            val early = isEarly(c)
            val on = isOn(c)
            val row = FirstSessionPlan.newRow(all, early, on)
            if (early) noteNewRowLead(c, on, row.firstOrNull()?.type ?: all.firstOrNull()?.type)
            return row
        } catch (_: Throwable) { return all }
    }

    /** [measuredSource]: null = not measured; true = picks from the measured list; false = today's picks for the comparison group. */
    class ForYouPicks(val picks: List<ForYouPick>, val measuredSource: Boolean?)

    /**
     * "Picked for you" for this player. While the flag is off, or for a player who is not early, this returns [legacy] itself
     * with no source and does nothing else. Background thread.
     */
    fun forYouPicks(c: Context, legacy: List<ForYouPick>, registry: List<GameRef>): ForYouPicks {
        try {
            if (!experimentActive(c) || !isEarly(c)) return ForYouPicks(legacy, null)
            val measured = isOn(c)
            val picks = if (measured) FirstSessionPlan.suggestions(registry, wonTypes(c)).ifEmpty { legacy } else legacy
            noteSuggestion(c, measured, picks.firstOrNull()?.game?.type)
            return ForYouPicks(picks, measured)
        } catch (_: Throwable) { return ForYouPicks(legacy, null) }
    }

    // ---- exposure and sources (aggregate, once per install unless noted) ----------------------------------

    /** Sends [label] for [puzzleType] the first time only. Does nothing while the flag is off. */
    fun once(c: Context, label: String, puzzleType: String) {
        try {
            if (!experimentActive(c)) return
            val p = prefs(c)
            val k = ONCE_PREFIX + label
            if (p.getBoolean(k, false)) return
            p.edit().putBoolean(k, true).apply()
            events(puzzleType, label)
        } catch (_: Throwable) { }
    }

    /** Which group this install is in, reported once while a rollout is running. */
    fun noteArm(c: Context) {
        if (!experimentActive(c)) return
        if (installId(c) == null) return
        once(c, if (isOn(c)) WinnableLabels.ARM_ON else WinnableLabels.ARM_OFF, PuzzleEventsClient.APP_PUZZLE_TYPE)
    }

    /** What the New row led with for an early player: the shortened row (on) or today's row (off). */
    fun noteNewRowLead(c: Context, on: Boolean, leadType: String?) {
        if (!experimentActive(c) || leadType == null) return
        if (installId(c) == null) return
        once(c, if (on) WinnableLabels.NEW_ROW_ON else WinnableLabels.NEW_ROW_OFF, leadType)
    }

    /** The first suggested game an early player was shown, and whether it came from the measured list. */
    fun noteSuggestion(c: Context, measured: Boolean, firstType: String?) {
        if (!experimentActive(c) || firstType == null) return
        if (installId(c) == null) return
        once(c, if (measured) WinnableLabels.SUGGEST_MEASURED else WinnableLabels.SUGGEST_LEGACY, firstType)
    }

    /** A tap on a suggested game (every tap): who tapped, from which source. */
    fun suggestionTap(measured: Boolean, type: String) {
        if (memPercent <= 0) return
        events(type, if (measured) WinnableLabels.SUGGEST_TAP_MEASURED else WinnableLabels.SUGGEST_TAP_LEGACY)
    }
}
