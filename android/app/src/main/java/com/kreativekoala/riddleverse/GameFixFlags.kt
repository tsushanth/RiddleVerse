package com.kreativekoala.riddleverse

/**
 * Switches for the game-completion fixes. Every flag is OFF until it is switched on, so shipping this code changes
 * nothing for players. The flags live in a small SharedPreferences file ([PrefsFlagStore]); there is no remote switch
 * yet, so turning one on for a release means changing its default in a build or adding a remote source behind [Store].
 */
object GameFixFlags {
    enum class Flag(val key: String) {
        /** Background abandon, result reported when the result card or dialog is shown, mistakes and hints on result events. */
        RESULT_TELEMETRY("result_telemetry"),
        /** Grid puzzles that can be finished by deduction alone (no guessing). */
        GRID_LOGIC_SOLVABLE("grid_logic_solvable"),
        /** Word Hive: lower goal rank for Medium and Hard. */
        WORD_HIVE_GENTLE_GOAL("word_hive_gentle_goal"),
        /** Linkup: first puzzles of an install come from the gentler part of the bank. */
        LINKUP_GENTLE_START("linkup_gentle_start"),
        /** Trail: a one-time how-to-play hint on the first board, and edge-gesture protection for the board. */
        TRAIL_FIRST_RUN_HINT("trail_first_run_hint"),
    }

    /** Read-only view of the stored switches. A missing key means off. */
    interface Store { fun get(key: String): Boolean }

    fun isOn(store: Store, flag: Flag): Boolean = try { store.get(flag.key) } catch (_: Throwable) { false }
}
