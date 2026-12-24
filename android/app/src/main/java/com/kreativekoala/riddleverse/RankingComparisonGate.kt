package com.kreativekoala.riddleverse

/**
 * Decides whether the app may show a "how you compare with other players" number (a percentile, a top-N% line or
 * "better than X of N players").
 *
 * The comparison is computed from the Firestore `global_puzzle_stats` documents. Those documents start from a
 * made-up score range and a made-up player count (see CompetitiveRankingManager.createDefaultGlobalStats), keep
 * that range for good, and count every personal best as another "player". So the population behind the number is
 * neither real nor made of distinct players, and the number is hidden.
 *
 * [COMPARISON_ENABLED] is the off switch. Turn it on only after the stats are rebuilt from real, distinct players;
 * even then nothing is shown until the population has at least [MIN_REAL_PLAYERS] of them.
 */
object RankingComparisonGate {
    const val COMPARISON_ENABLED = false

    /** Fewer real players than this and a comparison says nothing, so it stays hidden. */
    const val MIN_REAL_PLAYERS = 25

    /** True when a comparison against [realPlayers] real players may be shown. */
    fun canShow(realPlayers: Int?, enabled: Boolean = COMPARISON_ENABLED): Boolean =
        enabled && realPlayers != null && realPlayers >= MIN_REAL_PLAYERS
}
