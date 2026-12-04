package com.kreativekoala.riddleverse

data class TrendingPuzzle(
    val puzzleType: String,
    val rank: Int,
    /** Measured recent starts, or null when no real count is available (nothing is shown then). */
    val recentStarts: Int? = null
)

/** Rules for showing a play count on the Trending row: only a real, big-enough count is ever displayed. */
object TrendingCounts {
    /** Below this a count reads as "almost nobody", so it is not shown even when it is real. */
    const val MIN_DISPLAY_COUNT = 25

    /** The count to show, or null when there is no real count or it is below [MIN_DISPLAY_COUNT]. */
    fun displayable(realCount: Int?): Int? = realCount?.takeIf { it >= MIN_DISPLAY_COUNT }

    /** Games in the order the row lists them. This order is editorial, not a measurement. */
    val EDITORIAL_ORDER = listOf("realorai", "memorysquares", "math", "colormatching", "anagram", "triangledotmemory")

    /**
     * The Trending list. [realCounts] holds measured starts per game; there is no such source in the app today, so
     * callers pass nothing and every entry has no count. When counts are supplied, games with a displayable count
     * are ranked by it (highest first) and the rest follow in editorial order without a count.
     */
    fun build(realCounts: Map<String, Int> = emptyMap()): List<TrendingPuzzle> {
        val counted = EDITORIAL_ORDER
            .mapNotNull { type -> displayable(realCounts[type])?.let { type to it } }
            .sortedByDescending { it.second }
        val uncounted = EDITORIAL_ORDER.filter { type -> counted.none { it.first == type } }
        return counted.mapIndexed { i, (type, count) -> TrendingPuzzle(type, i + 1, count) } +
            uncounted.mapIndexed { i, type -> TrendingPuzzle(type, counted.size + i + 1, null) }
    }
}
