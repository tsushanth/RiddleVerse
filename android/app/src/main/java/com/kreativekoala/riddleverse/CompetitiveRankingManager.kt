package com.kreativekoala.riddleverse

import android.content.Context
import androidx.annotation.StringRes
import android.util.Log
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.floor

/**
 * Manages competitive ranking using simple Firebase metrics
 * Stores only essential data: score ranges and percentile calculations
 */
class CompetitiveRankingManager private constructor() {

    companion object {
        @Volatile
        private var INSTANCE: CompetitiveRankingManager? = null

        fun getInstance(): CompetitiveRankingManager {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: CompetitiveRankingManager().also { INSTANCE = it }
            }
        }

        private const val COLLECTION_GLOBAL_STATS = "global_puzzle_stats"
        private const val COLLECTION_USER_RANKINGS = "user_rankings"
        private const val TAG = "CompetitiveRanking"
        /** The completion screen shows a spinner while this runs: Firestore gets this long, then the ranking card is simply skipped. */
        const val RANKING_TIMEOUT_MS = 5_000L
    }

    // Resolved on each use, never in the constructor: FirestoreGate only lets calls through once FirebaseReady has Firestore.
    private val firestore: FirebaseFirestore get() = FirebaseReady.firestore() ?: throw IllegalStateException("Firestore not ready")

    // Data classes for ranking system
    data class GlobalPuzzleStats(
        val puzzleType: String = "",
        val difficulty: String = "",
        val minScore: Int = 0,
        val maxScore: Int = 0,
        val percentileBreakpoints: Map<String, Int> = emptyMap(), // "25" -> 150, "50" -> 300, etc.
        val totalPlayers: Int = 0,
        val lastUpdated: Long = System.currentTimeMillis()
    )

    data class UserRankingData(
        val userId: String = "",
        val puzzleType: String = "",
        val difficulty: String = "",
        val bestScore: Int = 0,
        val currentPercentile: Int = 0, // 0-100
        val lastUpdated: Long = System.currentTimeMillis()
    )

    data class RankingImprovement(
        val oldPercentile: Int,
        val newPercentile: Int,
        val percentileGain: Int,
        val rankingMessage: StatsText,
        val showAnimation: Boolean
    ) {
        val improved: Boolean get() = newPercentile > oldPercentile
    }

    data class CompetitiveInsight(
        val currentPercentile: Int,
        val totalPlayers: Int,
        val scoreToNextPercentile: Int?,
        val nextPercentileTarget: Int,
        val competitiveMessage: StatsText,
        val performanceLevel: PerformanceLevel
    )

    enum class PerformanceLevel(@StringRes val labelRes: Int, val emoji: String) {
        BEGINNER(R.string.xa_difficulty_beginner, "🌱"),
        DEVELOPING(R.string.stats_level_developing, "📈"),
        SKILLED(R.string.stats_level_skilled, "⭐"),
        ADVANCED(R.string.common_difficulty_advanced, "🏆"),
        EXPERT(R.string.common_difficulty_expert, "👑"),
        ELITE(R.string.stats_level_elite, "💎")
    }

    /**
     * Submit user's session score and get ranking improvement data
     */
    suspend fun submitScoreAndGetImprovement(
        userId: String,
        puzzleType: String,
        difficulty: String,
        sessionScore: Int
    ): RankingImprovement? = withContext(Dispatchers.IO) {
        // Rankings are optional: a deadline and the breaker keep the completion screen from waiting on Firestore
        // (used-up quota, offline, slow), and any failure just means no ranking card.
        FirestoreGate.read(RANKING_TIMEOUT_MS) {
            Log.d(TAG, "🎯 Submitting score: $sessionScore for $puzzleType ($difficulty)")

            // Get current user ranking
            val currentRanking = getUserRanking(userId, puzzleType, difficulty)
            val oldPercentile = currentRanking?.currentPercentile ?: 0
            val oldBestScore = currentRanking?.bestScore ?: 0

            // Only update if this is a new best score
            if (sessionScore <= oldBestScore) {
                Log.d(TAG, "💭 Score $sessionScore not better than best $oldBestScore, no ranking update")
                return@read null
            }

            // Get global stats to calculate percentile
            val globalStats = getGlobalStats(puzzleType, difficulty)
            val newPercentile = calculatePercentile(sessionScore, globalStats)

            // Update user ranking
            updateUserRanking(userId, puzzleType, difficulty, sessionScore, newPercentile)

            // Update global stats with new score
            updateGlobalStats(puzzleType, difficulty, sessionScore)

            val percentileGain = newPercentile - oldPercentile

            Log.d(TAG, "📈 Ranking update: $oldPercentile% -> $newPercentile% (+$percentileGain)")

            // The score and ranking above are still stored, but a comparison against the stored stats is not shown
            // unless it is allowed (the stats population is seeded, not real: see RankingComparisonGate).
            if (!RankingComparisonGate.canShow(globalStats?.totalPlayers)) return@read null

            RankingImprovement(
                oldPercentile = oldPercentile,
                newPercentile = newPercentile,
                percentileGain = percentileGain,
                rankingMessage = generateRankingMessage(oldPercentile, newPercentile, percentileGain),
                showAnimation = percentileGain >= 5 // Show animation for 5%+ improvement
            )
        }
    }

    /**
     * Get competitive insights for current user performance
     */
    suspend fun getCompetitiveInsight(
        userId: String,
        puzzleType: String,
        difficulty: String
    ): CompetitiveInsight? = withContext(Dispatchers.IO) {
        FirestoreGate.read(RANKING_TIMEOUT_MS) {
            val userRanking = getUserRanking(userId, puzzleType, difficulty)
            val globalStats = getGlobalStats(puzzleType, difficulty)

            if (userRanking == null || globalStats == null) {
                return@read null
            }

            // No percentile / "better than X of N players" unless the comparison is allowed (see RankingComparisonGate).
            if (!RankingComparisonGate.canShow(globalStats.totalPlayers)) return@read null

            val currentPercentile = userRanking.currentPercentile
            val nextPercentileTarget = getNextPercentileTarget(currentPercentile)
            val scoreToNextPercentile = getScoreForPercentile(nextPercentileTarget, globalStats)

            CompetitiveInsight(
                currentPercentile = currentPercentile,
                totalPlayers = globalStats.totalPlayers,
                scoreToNextPercentile = scoreToNextPercentile?.let { it - userRanking.bestScore }?.takeIf { it > 0 },
                nextPercentileTarget = nextPercentileTarget,
                competitiveMessage = generateCompetitiveMessage(currentPercentile, globalStats.totalPlayers),
                performanceLevel = getPerformanceLevel(currentPercentile)
            )
        }
    }

    /**
     * Get user's current ranking data
     */
    private suspend fun getUserRanking(
        userId: String,
        puzzleType: String,
        difficulty: String
    ): UserRankingData? = withContext(Dispatchers.IO) {
        // No catch here: a failure must reach FirestoreGate.read, which opens the breaker and ends the whole attempt.
        val docId = "${userId}_${puzzleType}_${difficulty}"
        val doc = firestore.collection(COLLECTION_USER_RANKINGS)
            .document(docId)
            .get()
            .await()

        if (doc.exists()) {
            doc.toObject(UserRankingData::class.java)
        } else {
            null
        }
    }

    /**
     * Update user's ranking data
     */
    private suspend fun updateUserRanking(
        userId: String,
        puzzleType: String,
        difficulty: String,
        newBestScore: Int,
        newPercentile: Int
    ) = withContext(Dispatchers.IO) {
        if (!FirestoreGate.allows()) return@withContext
        try {
            val docId = "${userId}_${puzzleType}_${difficulty}"
            val rankingData = UserRankingData(
                userId = userId,
                puzzleType = puzzleType,
                difficulty = difficulty,
                bestScore = newBestScore,
                currentPercentile = newPercentile,
                lastUpdated = System.currentTimeMillis()
            )

            // Not awaited: a write only completes when the server acknowledges it, which never happens offline or over quota.
            // A set() IS queued on disk by the SDK (persistence is on) and retried; the screen does not wait, and the gate hears how it ended.
            FirestoreGate.watch(firestore.collection(COLLECTION_USER_RANKINGS)
                .document(docId)
                .set(rankingData))

            Log.d(TAG, "✅ Queued user ranking update: $newPercentile percentile")

        } catch (e: Exception) {
            Log.e(TAG, "❌ Failed to update user ranking", e)
        }
    }

    /**
     * Get global statistics for puzzle type/difficulty
     */
    private suspend fun getGlobalStats(
        puzzleType: String,
        difficulty: String
    ): GlobalPuzzleStats? = withContext(Dispatchers.IO) {
        val docId = "${puzzleType}_${difficulty}"
        val doc = firestore.collection(COLLECTION_GLOBAL_STATS)
            .document(docId)
            .get()
            .await()

        if (doc.exists()) {
            doc.toObject(GlobalPuzzleStats::class.java)
        } else {
            // Create initial stats if none exist
            createInitialGlobalStats(puzzleType, difficulty)
        }
    }

    /**
     * Update global statistics with new score
     */
    private suspend fun updateGlobalStats(
        puzzleType: String,
        difficulty: String,
        newScore: Int
    ) = withContext(Dispatchers.IO) {
        if (!FirestoreGate.allows()) return@withContext
        try {
            val docId = "${puzzleType}_${difficulty}"
            val docRef = firestore.collection(COLLECTION_GLOBAL_STATS).document(docId)

            // Not awaited: a transaction needs the server, so offline it would hold the screen. Unlike set(), a transaction is NOT queued
            // on disk and retried by the SDK: offline or over quota it fails and this global-stats update is simply dropped, which is
            // harmless (the stats are an approximation built from many players).
            FirestoreGate.watch(firestore.runTransaction { transaction ->
                val snapshot = transaction.get(docRef)
                val currentStats = if (snapshot.exists()) {
                    snapshot.toObject(GlobalPuzzleStats::class.java) ?: createDefaultGlobalStats(puzzleType, difficulty)
                } else {
                    createDefaultGlobalStats(puzzleType, difficulty)
                }

                // Update min/max scores
                val newMinScore = minOf(currentStats.minScore.takeIf { it > 0 } ?: newScore, newScore)
                val newMaxScore = maxOf(currentStats.maxScore, newScore)
                val newTotalPlayers = currentStats.totalPlayers + 1

                // Recalculate percentile breakpoints (simplified - in production you'd want more sophisticated calculation)
                val scoreRange = newMaxScore - newMinScore
                val newPercentileBreakpoints = mapOf(
                    "10" to newMinScore + (scoreRange * 0.1).toInt(),
                    "25" to newMinScore + (scoreRange * 0.25).toInt(),
                    "50" to newMinScore + (scoreRange * 0.5).toInt(),
                    "75" to newMinScore + (scoreRange * 0.75).toInt(),
                    "90" to newMinScore + (scoreRange * 0.9).toInt(),
                    "95" to newMinScore + (scoreRange * 0.95).toInt()
                )

                val updatedStats = currentStats.copy(
                    minScore = newMinScore,
                    maxScore = newMaxScore,
                    totalPlayers = newTotalPlayers,
                    percentileBreakpoints = newPercentileBreakpoints,
                    lastUpdated = System.currentTimeMillis()
                )

                transaction.set(docRef, updatedStats)
            })

            Log.d(TAG, "✅ Queued global stats update with score: $newScore")

        } catch (e: Exception) {
            Log.e(TAG, "❌ Failed to update global stats", e)
        }
    }

    /**
     * Calculate percentile based on score and global stats
     */
    private fun calculatePercentile(score: Int, globalStats: GlobalPuzzleStats?): Int {
        if (globalStats == null) return 50 // Default to median

        val breakpoints = globalStats.percentileBreakpoints

        return when {
            score >= breakpoints["95"] ?: Int.MAX_VALUE -> 95 + ((score - (breakpoints["95"] ?: 0)) * 5 / maxOf(1, globalStats.maxScore - (breakpoints["95"] ?: 0))).coerceAtMost(5)
            score >= breakpoints["90"] ?: Int.MAX_VALUE -> 90 + ((score - (breakpoints["90"] ?: 0)) * 5 / maxOf(1, (breakpoints["95"] ?: 0) - (breakpoints["90"] ?: 0))).coerceAtMost(5)
            score >= breakpoints["75"] ?: Int.MAX_VALUE -> 75 + ((score - (breakpoints["75"] ?: 0)) * 15 / maxOf(1, (breakpoints["90"] ?: 0) - (breakpoints["75"] ?: 0))).coerceAtMost(15)
            score >= breakpoints["50"] ?: Int.MAX_VALUE -> 50 + ((score - (breakpoints["50"] ?: 0)) * 25 / maxOf(1, (breakpoints["75"] ?: 0) - (breakpoints["50"] ?: 0))).coerceAtMost(25)
            score >= breakpoints["25"] ?: Int.MAX_VALUE -> 25 + ((score - (breakpoints["25"] ?: 0)) * 25 / maxOf(1, (breakpoints["50"] ?: 0) - (breakpoints["25"] ?: 0))).coerceAtMost(25)
            score >= breakpoints["10"] ?: Int.MAX_VALUE -> 10 + ((score - (breakpoints["10"] ?: 0)) * 15 / maxOf(1, (breakpoints["25"] ?: 0) - (breakpoints["10"] ?: 0))).coerceAtMost(15)
            else -> maxOf(1, (score - globalStats.minScore) * 10 / maxOf(1, (breakpoints["10"] ?: 0) - globalStats.minScore))
        }.coerceIn(1, 100)
    }

    /**
     * Get score needed for specific percentile
     */
    private fun getScoreForPercentile(percentile: Int, globalStats: GlobalPuzzleStats?): Int? {
        if (globalStats == null) return null

        val breakpoints = globalStats.percentileBreakpoints

        return when {
            percentile >= 95 -> breakpoints["95"]
            percentile >= 90 -> breakpoints["90"]
            percentile >= 75 -> breakpoints["75"]
            percentile >= 50 -> breakpoints["50"]
            percentile >= 25 -> breakpoints["25"]
            percentile >= 10 -> breakpoints["10"]
            else -> globalStats.minScore
        }
    }

    /**
     * Helper functions
     */
    private fun getNextPercentileTarget(currentPercentile: Int): Int {
        return when {
            currentPercentile < 10 -> 10
            currentPercentile < 25 -> 25
            currentPercentile < 50 -> 50
            currentPercentile < 75 -> 75
            currentPercentile < 90 -> 90
            currentPercentile < 95 -> 95
            else -> 99
        }
    }

    private fun getPerformanceLevel(percentile: Int): PerformanceLevel {
        return when {
            percentile >= 95 -> PerformanceLevel.ELITE
            percentile >= 85 -> PerformanceLevel.EXPERT
            percentile >= 70 -> PerformanceLevel.ADVANCED
            percentile >= 50 -> PerformanceLevel.SKILLED
            percentile >= 25 -> PerformanceLevel.DEVELOPING
            else -> PerformanceLevel.BEGINNER
        }
    }

    private fun generateRankingMessage(oldPercentile: Int, newPercentile: Int, gain: Int): StatsText {
        return when {
            gain >= 20 -> StatsText(R.string.stats_rank_msg_incredible, listOf(100 - newPercentile))
            gain >= 10 -> StatsText(R.plurals.stats_rank_msg_amazing, listOf(gain), quantity = gain)
            gain >= 5 -> StatsText(R.string.stats_rank_msg_nice_progress)
            gain > 0 -> StatsText(R.string.stats_rank_msg_small_steady)
            else -> StatsText(R.string.stats_rank_msg_maintained, listOf(newPercentile))
        }
    }

    private fun generateCompetitiveMessage(percentile: Int, totalPlayers: Int): StatsText {
        val playersBelow = ((percentile / 100.0) * totalPlayers).toInt()

        return when {
            percentile >= 95 -> StatsText(R.plurals.stats_competitive_elite, listOf(playersBelow, totalPlayers), quantity = totalPlayers)
            percentile >= 85 -> StatsText(R.plurals.stats_competitive_expert, listOf(playersBelow), quantity = playersBelow)
            percentile >= 70 -> StatsText(R.plurals.stats_competitive_advanced, listOf(playersBelow), quantity = playersBelow)
            percentile >= 50 -> StatsText(R.plurals.stats_competitive_above_average, listOf(playersBelow), quantity = playersBelow)
            percentile >= 25 -> StatsText(R.plurals.stats_competitive_room_to_grow, listOf(totalPlayers - playersBelow), quantity = totalPlayers - playersBelow)
            else -> StatsText(R.string.stats_competitive_just_starting)
        }
    }

    private fun createInitialGlobalStats(puzzleType: String, difficulty: String): GlobalPuzzleStats {
        return createDefaultGlobalStats(puzzleType, difficulty).also { stats ->
            // Save to Firebase
            val docId = "${puzzleType}_${difficulty}"
            if (FirestoreGate.allows()) FirestoreGate.watch(firestore.collection(COLLECTION_GLOBAL_STATS)
                .document(docId)
                .set(stats))
        }
    }

    private fun createDefaultGlobalStats(puzzleType: String, difficulty: String): GlobalPuzzleStats {
        // Default stats based on puzzle type and difficulty
        val (minScore, maxScore) = when (difficulty.lowercase()) {
            "easy" -> 50 to 500
            "medium" -> 100 to 800
            "hard" -> 200 to 1200
            else -> 100 to 600
        }

        val scoreRange = maxScore - minScore

        return GlobalPuzzleStats(
            puzzleType = puzzleType,
            difficulty = difficulty,
            minScore = minScore,
            maxScore = maxScore,
            percentileBreakpoints = mapOf(
                "10" to minScore + (scoreRange * 0.1).toInt(),
                "25" to minScore + (scoreRange * 0.25).toInt(),
                "50" to minScore + (scoreRange * 0.5).toInt(),
                "75" to minScore + (scoreRange * 0.75).toInt(),
                "90" to minScore + (scoreRange * 0.9).toInt(),
                "95" to minScore + (scoreRange * 0.95).toInt()
            ),
            totalPlayers = 1,
            lastUpdated = System.currentTimeMillis()
        )
    }
}