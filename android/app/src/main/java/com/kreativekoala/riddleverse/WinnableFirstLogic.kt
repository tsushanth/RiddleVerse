package com.kreativekoala.riddleverse

import java.security.MessageDigest

// Winnable first impressions: pure, Android-free logic. Everything here is behind WinnableFirst.percent(), which is 0
// (off) in every build until it is raised on purpose. See WinnableFirst.kt for the Android side.

/**
 * What the telemetry says about one game: attempts and finishes over all difficulties (Android, one device that makes
 * half of all starts left out, Test Lab left out), the number of distinct players, and the same for the very first puzzle
 * a new install met (before the 4x4 starter puzzle existed).
 */
data class GameFinishStat(
    val starts: Int,
    val completes: Int,
    val players: Int,
    val firstStarts: Int = 0,
    val firstCompletes: Int = 0,
)

object FirstSessionStats {
    /** Snapshot of puzzle_events, 2026-10-13 .. 2026-11-29. Refresh it when the numbers move; the logic does not change. */
    const val SNAPSHOT_DATE = "2026-11-29"

    /** Fewest attempts before a rate says anything. */
    const val MIN_SAMPLE = 8
    /** A game needs this many players before it may be called unfinishable (one person's bad luck is not evidence). */
    const val MIN_PLAYERS_TO_BLOCK = 3
    /** ... and this many before it may lead (one player's 36 wins in a memory game is not a pattern). */
    const val MIN_PLAYERS_TO_LEAD = 5
    /** Under this finish rate a game never leads a first session. */
    const val LEAD_MIN_RATE = 0.10

    private const val PRIOR_RATE = 0.3
    private const val PRIOR_WEIGHT = 4.0

    val BY_TYPE: Map<String, GameFinishStat> = mapOf(
        // Finished often enough to lead
        "riddles" to GameFinishStat(25, 16, 8),
        "wordguess" to GameFinishStat(39, 19, 20, firstStarts = 3, firstCompletes = 1),
        "wordladder" to GameFinishStat(37, 18, 14, firstStarts = 4, firstCompletes = 0),
        "anagram" to GameFinishStat(102, 20, 68, firstStarts = 25, firstCompletes = 7),
        "math" to GameFinishStat(71, 38, 15),
        "memorysquares" to GameFinishStat(48, 39, 6),
        "crowns" to GameFinishStat(49, 10, 24),
        "memorypreviouspair" to GameFinishStat(11, 4, 5),
        "memoryprevioussingle" to GameFinishStat(21, 3, 12),
        "colormatching" to GameFinishStat(16, 2, 5),
        // Too few players to lead (finished, but a handful of people)
        "synonyms" to GameFinishStat(11, 8, 3),
        "letterballoons" to GameFinishStat(12, 6, 3),
        "symmetry" to GameFinishStat(8, 5, 2),
        "average" to GameFinishStat(9, 3, 4),
        "dualcard" to GameFinishStat(8, 3, 4),
        // Almost never finished, or the first puzzle of a new install that nobody finished
        "trail" to GameFinishStat(133, 17, 63, firstStarts = 33, firstCompletes = 0),
        "sudoku" to GameFinishStat(49, 14, 22, firstStarts = 9, firstCompletes = 0),
        "signgrid" to GameFinishStat(31, 0, 13, firstStarts = 4, firstCompletes = 0),
        "wordhive" to GameFinishStat(19, 0, 12),
        "linkup" to GameFinishStat(16, 0, 10),
        "pixellogic" to GameFinishStat(35, 1, 13),
        "binarygrid" to GameFinishStat(9, 0, 6),
        "conduit" to GameFinishStat(23, 1, 5),
        "crateshift" to GameFinishStat(24, 2, 5),
        "tubetint" to GameFinishStat(31, 3, 8),
        "numbersequence" to GameFinishStat(9, 0, 3),
        // piecepack (22 starts, 0 finished) and safesweep (15, 0) came from 2 players each: not enough to block.
    )

    fun statOf(type: String): GameFinishStat? = BY_TYPE[type]

    /** (finishes + 1.2) / (attempts + 4): a small prior so 1 of 1 does not outrank 16 of 25. */
    fun smoothedRate(s: GameFinishStat): Double = (s.completes + PRIOR_RATE * PRIOR_WEIGHT) / (s.starts + PRIOR_WEIGHT)

    /** Measured as not finishable: under 10% over enough attempts, or under 10% of first puzzles of new installs. */
    fun isBlocked(type: String): Boolean {
        val s = BY_TYPE[type] ?: return false
        val overall = s.starts >= MIN_SAMPLE && s.players >= MIN_PLAYERS_TO_BLOCK && s.completes < LEAD_MIN_RATE * s.starts
        val firstPuzzle = s.firstStarts >= MIN_SAMPLE && s.firstCompletes < LEAD_MIN_RATE * s.firstStarts
        return overall || firstPuzzle
    }

    /** Measured, from enough attempts and players, and finished at least one time in ten. */
    fun canLead(type: String): Boolean {
        val s = BY_TYPE[type] ?: return false
        return !isBlocked(type) && s.starts >= MIN_SAMPLE && s.players >= MIN_PLAYERS_TO_LEAD && s.completes >= LEAD_MIN_RATE * s.starts
    }

    fun rateOf(type: String): Double = BY_TYPE[type]?.let { smoothedRate(it) } ?: 0.0
}

/**
 * The share of installs in the group can be changed without a release: the static file the supporter flag already uses
 * (puzzleverseai.com/app-flags.json, from web/frontend/public/app-flags.json) may carry `"winnable_first_percent": N`.
 * Absent, unreadable or not a number means "no value": the build default (0) applies. Plain text parsing on purpose, so it
 * behaves the same in JVM tests as on the device.
 */
object WinnableRemote {
    const val KEY = "winnable_first_percent"
    private val NUMBER = Regex("\"" + KEY + "\"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)\\s*[,}]")

    fun parsePercent(json: String?): Int? {
        val m = NUMBER.find(json ?: return null) ?: return null
        val n = m.groupValues[1].toDoubleOrNull() ?: return null
        return WinnableArm.clampPercent(n.toInt())
    }

    /** The cached file value if there is one, else the build default. */
    fun effective(remote: Int?, buildDefault: Int): Int = WinnableArm.clampPercent(remote ?: buildDefault)

    /**
     * What to do with the cached value after a fetch of the file ([body] null = the fetch failed). A value equal to the build
     * default is not worth storing (the build default gives the same percent), so with the file at 0 and a build default of 0
     * nothing is ever written. [effective] of the result is always the file's value, or the build default if the file has none.
     */
    fun cacheUpdate(body: String?, cached: Int?, buildDefault: Int): CacheUpdate {
        if (body == null) return CacheUpdate.None
        val v = parsePercent(body)
        val want = if (v == null || v == WinnableArm.clampPercent(buildDefault)) null else v
        return when {
            want == cached -> CacheUpdate.None
            want == null -> CacheUpdate.Clear
            else -> CacheUpdate.Put(want)
        }
    }
}

sealed class CacheUpdate {
    object None : CacheUpdate()
    object Clear : CacheUpdate()
    data class Put(val percent: Int) : CacheUpdate()
}

/** Staged exposure by a hash of the anonymous install id: the same install always lands in the same place. */
object WinnableArm {
    private const val SALT = "winnable_first_v1"

    fun clampPercent(p: Int): Int = p.coerceIn(0, 100)

    /** 0..99, uniform, stable for an install id. */
    fun bucket(installId: String): Int {
        val d = MessageDigest.getInstance("SHA-256").digest("$SALT:$installId".toByteArray(Charsets.UTF_8))
        val n = ((d[0].toLong() and 0xff) shl 24) or ((d[1].toLong() and 0xff) shl 16) or ((d[2].toLong() and 0xff) shl 8) or (d[3].toLong() and 0xff)
        return (n % 100).toInt()
    }

    /** Raising [percent] only ever adds installs; 0 is off for everyone. */
    fun inArm(installId: String, percent: Int): Boolean {
        val p = clampPercent(percent)
        return p > 0 && (p >= 100 || bucket(installId) < p)
    }
}

data class PinnedDifficulty(val difficulty: String, val newlyServed: Boolean)

object DailyDifficulty {
    const val EASY = "Easy"
    const val MEDIUM = DailyPuzzleSchedule.DIFFICULTY

    /** Easy for a game the player has never won, Medium after the first win (and for everyone while the flag is off). Never Hard. */
    fun pick(armOn: Boolean, hasWonGame: Boolean): String = if (armOn && !hasWonGame) EASY else MEDIUM

    /** One stored value, "<day>:<level>": only today's level matters, so the store never grows. */
    const val PIN_KEY = "daily_pin"

    /** The level in a stored pin when it was made for [day]; null for another day or anything unexpected. */
    fun pinnedLevel(stored: String?, day: Long): String? {
        val parts = stored?.split(":") ?: return null
        if (parts.size != 2 || parts[0] != day.toString()) return null
        return parts[1].takeIf { it == EASY || it == MEDIUM }
    }

    /**
     * The level served is decided once per day and kept, so a player who wins a game of the same type in between
     * reopens the same board, not a different one. [newlyServed] is true on the call that decided it.
     */
    fun pinned(day: Long, armOn: Boolean, hasWonGame: Boolean, get: (String) -> String?, put: (String, String) -> Unit): PinnedDifficulty {
        val stored = pinnedLevel(get(PIN_KEY), day)
        if (stored != null) return PinnedDifficulty(stored, false)
        val d = pick(armOn, hasWonGame)
        put(PIN_KEY, "$day:$d")
        return PinnedDifficulty(d, true)
    }
}

object FirstSessionPlan {
    /** A player with fewer wins than this is still in the first impressions. */
    const val EARLY_WINS = 3
    /** The shortened New row. */
    const val NEW_ROW_MAX = 6

    fun isEarlyPlayer(totalWins: Int): Boolean = totalWins < EARLY_WINS

    /**
     * Measured finishers first (best smoothed finish rate first), then games nobody has enough data on (their original
     * order), then the games measured as unfinishable, which are left out unless [dropBlocked] is false.
     */
    fun orderNewRow(games: List<GameRef>, dropBlocked: Boolean = true): List<GameRef> {
        val leaders = games.filter { FirstSessionStats.canLead(it.type) }.sortedByDescending { FirstSessionStats.rateOf(it.type) }
        val blocked = games.filter { FirstSessionStats.isBlocked(it.type) }
        val middle = games.filter { it !in leaders && it !in blocked }
        return leaders + middle + (if (dropBlocked) emptyList() else blocked)
    }

    /** The New row for this player: unchanged unless the flag is on for the install and the player is still new. */
    fun newRow(games: List<GameRef>, early: Boolean, armOn: Boolean): List<GameRef> =
        if (!armOn || !early) games else orderNewRow(games).take(NEW_ROW_MAX)

    /**
     * Quick-start picks from measured finishers. Games the player has not won yet come first. Math and Memory stay out
     * (existing triage rule); the starter list from [ForYouRanking.COLD_START] fills what is left, minus anything measured as
     * unfinishable.
     */
    fun suggestions(all: List<GameRef>, wonTypes: Set<String>, limit: Int = ForYouRanking.DEFAULT_LIMIT): List<ForYouPick> {
        val usable = all.filter { !ForYouRanking.isTriaged(it) && !FirstSessionStats.isBlocked(it.type) }
        val byType = usable.associateBy { it.type }
        val measured = usable.filter { FirstSessionStats.canLead(it.type) }
            .sortedWith(compareBy<GameRef> { it.type in wonTypes }.thenByDescending { FirstSessionStats.rateOf(it.type) })
        val order = LinkedHashSet<String>()
        measured.forEach { order.add(it.type) }
        ForYouRanking.COLD_START.filter { it in byType }.forEach { order.add(it) }
        return order.take(limit).map { ForYouPick(byType.getValue(it), ForYouReason.QUICK_START) }
    }
}

/** The `channel` labels of the `winnable` event (server rule: [a-z0-9_]{1,24}). */
object WinnableLabels {
    const val ARM_ON = "arm_on"
    const val ARM_OFF = "arm_off"
    const val NEW_ROW_ON = "newrow_on"
    const val NEW_ROW_OFF = "newrow_off"
    const val SUGGEST_MEASURED = "sug_measured"
    const val SUGGEST_LEGACY = "sug_legacy"
    const val SUGGEST_TAP_MEASURED = "sug_tap_measured"
    const val SUGGEST_TAP_LEGACY = "sug_tap_legacy"

    fun dailyServed(difficulty: String): String = "daily_" + difficulty.lowercase()
}
