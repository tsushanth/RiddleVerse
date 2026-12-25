@file:Suppress("GestureBackNavigation") // pre-existing: onBackPressed override; moving it to OnBackPressedDispatcher is a separate change
package com.kreativekoala.riddleverse

import com.kreativekoala.riddleverse.ui.RvActivityTheme
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.Toast
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import com.google.firebase.auth.FirebaseAuth
import com.google.gson.Gson
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okio.IOException
import org.json.JSONObject
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.activity.compose.setContent
import android.content.Context
import androidx.compose.ui.res.stringResource
import com.kreativekoala.riddleverse.ui.theme.RiddleVerseTheme

// Enhanced data classes for different completion scenarios
sealed class CompletionType {
    data class Success(val streakDays: Int, val earnedPoints: Int) : CompletionType()
    data class NoPuzzlesFound(val puzzleType: String, val difficulty: String) : CompletionType()
    data class GenerationInProgress(val puzzleType: String, val difficulty: String) : CompletionType()
}

data class GenerationResponse(
    val success: Boolean,
    val message: String,
    val summary: GenerationSummary?
)

data class GenerationSummary(
    val requested: Int,
    val successful: Int,
    val failed: Int
)

class DailyCompletionActivity : AppCompatActivity() {
    // Store group information at class level
    private var isGroupCompletion = false
    private var sourceGroupId: String? = null
    private var sourceGroupName: String? = null
    private var groupPuzzleType: String? = null

    // Guest-first: set once per real launch (not on rotation) when this completion should nudge for an account.
    private var guestPromptDue = false

    private var offerReminder = false

    // This result gives the review ask the screen (decided once per real launch, kept across rotation).
    private var ratingFirst = false

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(KEY_RATING_FIRST, ratingFirst)
    }

    private companion object {
        const val KEY_RATING_FIRST = "ratingFirst"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val streakDays = intent.getIntExtra("streakDays", 1)
        val isCustomPuzzle = intent.getBooleanExtra("isCustomPuzzle", false)
        val customPuzzleId = intent.getStringExtra("customPuzzleId")

        // Extract session statistics and puzzle type
        val sessionStatsJson = intent.getStringExtra("sessionStats")
        val puzzleType = intent.getStringExtra("puzzleType") ?: "unknown"

        val sessionStats = try {
            if (sessionStatsJson != null) {
                Gson().fromJson(sessionStatsJson, SessionStatistics::class.java)
            } else null
        } catch (e: Exception) {
            Log.e("DailyCompletionActivity", "Failed to parse session stats", e)
            null
        }
        // PuzzleActivity passes the points it derived from the session. If an old/other caller sends none, derive
        // them from the same stats here instead of a hard-coded 100.
        val earnedPoints = if (intent.hasExtra("earnedPoints")) intent.getIntExtra("earnedPoints", 0)
        else CompletionScoring.pointsFor(sessionStats, isCustomPuzzle)

        // Extract group information
        sourceGroupId = intent.getStringExtra("sourceGroupId")
        sourceGroupName = intent.getStringExtra("sourceGroupName")
        groupPuzzleType = intent.getStringExtra("puzzleType")
        val completedCount = intent.getIntExtra("completedPuzzleCount", 0)

        Log.d("DailyCompletionActivity", "Group completion check:")
        Log.d("DailyCompletionActivity", "  sourceGroupId: $sourceGroupId")
        Log.d("DailyCompletionActivity", "  sourceGroupName: $sourceGroupName")
        Log.d("DailyCompletionActivity", "  puzzleType: $groupPuzzleType")
        Log.d("DailyCompletionActivity", "  completedCount: $completedCount")

        // Check if this is a group completion
        val hasGroupIndicators = sourceGroupId != null && sourceGroupName != null && groupPuzzleType != null
        val hasCompletedEnough = completedCount >= 5

        if (hasGroupIndicators && hasCompletedEnough) {
            Log.d("DailyCompletionActivity", "Group completion detected!")

            // Mark as group completion and update storage
            isGroupCompletion = true
            val userId = FirebaseReady.email() ?: ""

            if (sourceGroupId != null && groupPuzzleType != null) {
                GroupCompletionManager.markTypeCompleted(
                    context = this,
                    userId = userId,
                    groupId = sourceGroupId!!,
                    puzzleType = groupPuzzleType!!
                )
            }
        }

        // Determine completion type
        val completionType = when {
            intent.getBooleanExtra("noPuzzlesFound", false) -> {
                CompletionType.NoPuzzlesFound(
                    puzzleType = intent.getStringExtra("puzzleType") ?: "unknown",
                    difficulty = intent.getStringExtra("difficulty") ?: "medium"
                )
            }
            intent.getBooleanExtra("generationInProgress", false) -> {
                CompletionType.GenerationInProgress(
                    puzzleType = intent.getStringExtra("puzzleType") ?: "unknown",
                    difficulty = intent.getStringExtra("difficulty") ?: "medium"
                )
            }
            else -> {
                CompletionType.Success(
                    streakDays = streakDays,
                    earnedPoints = earnedPoints
                )
            }
        }

        // Right after a solve is when a reminder makes sense: this is where notification permission is asked.
        val solved = completionType is CompletionType.Success && (sessionStats?.correctAnswers ?: 0) > 0
        val solveCounts = savedInstanceState == null && RatingMoments.countsAsSuccess(
            isResult = completionType is CompletionType.Success,
            correctAnswers = sessionStats?.correctAnswers ?: 0,
            cutShort = intent.getBooleanExtra(RatingMoments.EXTRA_CUT_SHORT, false),
        )
        if (solveCounts) RatingMoments.recordSolve(this)
        else if (savedInstanceState == null && RatingMoments.countsForEnjoy(
                isResult = completionType is CompletionType.Success,
                cutShort = intent.getBooleanExtra(RatingMoments.EXTRA_CUT_SHORT, false),
            )
        ) RatingMoments.recordEnjoyAction(this) // a finished set with no right answer: Enjoy only, never the review ask
        // The first good results give the review ask the screen: the reminder offer and the account nudge wait (RatingMoments.MAX_YIELDS).
        ratingFirst = savedInstanceState?.getBoolean(KEY_RATING_FIRST) ?: RatingMoments.takeReminderYield(this, solveCounts)
        // Any finished set offers the daily reminder (owner 2026-12-25), not only one with a right answer.
        val finished = RatingMoments.countsForEnjoy(
            isResult = completionType is CompletionType.Success,
            cutShort = intent.getBooleanExtra(RatingMoments.EXTRA_CUT_SHORT, false),
        )
        offerReminder = finished && !ratingFirst && Retention.shouldOfferReminder(this)

        if (savedInstanceState == null && completionType is CompletionType.Success) {
            if (solved && intent.getBooleanExtra(FirstRun.EXTRA_IS_FIRST_RUN_PUZZLE, false)) Funnel.log(FunnelStep.FIRST_PUZZLE_COMPLETED)
            if (GuestGate.isGuest()) {
                val state = GuestPrefs.recordSessionCompleted(this)
                Funnel.log(FunnelStep.SESSION_COMPLETED_AS_GUEST, mapOf("completed_sessions" to state.completedSessions))
                // One ask at a time: the account nudge waits for a later session while the reminder is being offered.
                if (!offerReminder && !ratingFirst && SignupPromptPolicy.shouldShow(isGuest = true, s = state)) {
                    val shown = GuestPrefs.recordPromptShown(this)
                    guestPromptDue = true
                    Funnel.log(FunnelStep.SIGNUP_PROMPT_SHOWN, mapOf("nth" to shown.promptsShown))
                }
            }
        }

        // Show the regular completion screen with modified navigation
        showEnhancedCompletionScreen(
            completionType = completionType,
            isCustomPuzzle = isCustomPuzzle,
            customPuzzleId = customPuzzleId,
            sessionStats = sessionStats,
            puzzleType = puzzleType
        )
    }

    private fun showEnhancedCompletionScreen(
        completionType: CompletionType,
        isCustomPuzzle: Boolean,
        customPuzzleId: String?,
        sessionStats: SessionStatistics?,
        puzzleType: String
    ) {
        // Handle custom puzzle leaderboard update if needed
        if (isCustomPuzzle && customPuzzleId != null) {
            val userId = intent.getStringExtra("userId")
            val timeTaken = intent.getLongExtra("timeTaken", 0L)
            val finalScore = intent.getIntExtra("finalScore", 0)

            if (!userId.isNullOrBlank() && finalScore > 0) {
                updateCustomPuzzleLeaderboard(customPuzzleId, userId, timeTaken, finalScore)
            }
        }

        setContent {
            // Users report oversized text here. The screen is built from fixed-size cards and tiles sized in dp and
            // had no font cap (the puzzle screens cap at 1.3x, PuzzleActivity), so at large system font sizes the
            // text outgrew them. Same cap, judgment call: not verified on a device.
            RvActivityTheme(maxFontScale = 1.3f) {
              androidx.compose.foundation.layout.Box(modifier = androidx.compose.ui.Modifier.fillMaxSize()) {
                DailyCompletionScreen(
                    completionType = completionType,
                    isCustomPuzzle = isCustomPuzzle,
                    customPuzzleId = customPuzzleId,
                    sessionStats = sessionStats,
                    puzzleType = puzzleType,
                    isGroupCompletion = isGroupCompletion,
                    sourceGroupName = sourceGroupName,
                    onReturnHome = {
                        if (isGroupCompletion) {
                            navigateBackToGroup()
                        } else {
                            navigateToHome()
                        }
                    },
                    onViewLeaderboard = { puzzleId ->
                        handleViewLeaderboard(puzzleId)
                    },
                    onStartPuzzle = { puzzleTypeParam, difficulty ->
                        Log.d("StartPuzzle", "Starting puzzle: $puzzleTypeParam with difficulty: $difficulty")
                        navigateToStartPuzzle(puzzleTypeParam, difficulty)
                    },
                    offerReminder = offerReminder
                )
                // The Play review ask: only on a result with nothing else asking for the player's attention.
                AskForRatingWhenSettled(EnjoyPrompt.PLACEMENT_RESULT) { RatingMoments.busyReason(guestPromptDue, offerReminder) }
                // Gentle account nudge, a moment after the result is on screen. Always dismissible.
                var promptVisible by rememberSaveable { mutableStateOf(false) }
                LaunchedEffect(Unit) {
                    if (guestPromptDue) { kotlinx.coroutines.delay(1200); promptVisible = true }
                }
                if (promptVisible) {
                    GuestSignupPrompt(
                        modifier = androidx.compose.ui.Modifier.align(androidx.compose.ui.Alignment.BottomCenter)
                            .navigationBarsPadding(),
                        onCreateAccount = {
                            Funnel.log(FunnelStep.SIGNUP_PROMPT_ACCEPTED)
                            promptVisible = false
                            startActivity(GuestGate.signInIntent(this@DailyCompletionActivity))
                        },
                        onNotNow = {
                            Funnel.log(FunnelStep.SIGNUP_PROMPT_DISMISSED, mapOf("opted_out" to false))
                            promptVisible = false
                        },
                        onNeverAgain = {
                            Funnel.log(FunnelStep.SIGNUP_PROMPT_DISMISSED, mapOf("opted_out" to true))
                            GuestPrefs.recordPromptOptOut(this@DailyCompletionActivity)
                            promptVisible = false
                        }
                    )
                }
              }
            }
        }
    }

    private fun navigateBackToGroup() {
        Log.d("DailyCompletionActivity", "Navigating back to group: $sourceGroupName")

        val groupIntent = Intent(this, PuzzleGroupActivity::class.java).apply {
            putExtra("groupId", sourceGroupId)
            putExtra("groupName", sourceGroupName)
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        startActivity(groupIntent)
        finish()
    }

    private fun navigateToHome() {
        val intent = Intent(this, HomeActivity::class.java)
        intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
        startActivity(intent)
        finish()
    }

    private fun navigateToStartPuzzle(puzzleTypeParam: String, difficulty: String) {
        val intent = Intent(this, StartPuzzleActivity::class.java).apply {
            putExtra("puzzleType", puzzleTypeParam)
            putExtra("title", getPuzzleDisplayName(puzzleTypeParam))
        }
        startActivity(intent)
        finish()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    private fun handleViewLeaderboard(puzzleId: String) {
        Log.d("DailyCompletion", "Opening leaderboard for puzzle: $puzzleId")

        fetchPuzzleLeaderboard(
            puzzleId = puzzleId,
            onResult = { leaderboard ->
                if (leaderboard != null) {
                    Log.d("DailyCompletion", "Leaderboard fetched successfully")

                    val leaderboardIntent = Intent(this, PuzzleLeaderboardActivity::class.java).apply {
                        putExtra("puzzleId", puzzleId)
                        putExtra("puzzleName", leaderboard.puzzleName ?: getString(R.string.cat_extra_custom))
                        putExtra("puzzleCreator", leaderboard.puzzleCreator ?: getString(R.string.home_creator_unknown))
                        putExtra("totalPlayers", leaderboard.totalPlayers)
                        putExtra("userRank", leaderboard.userRank ?: 0)
                        putExtra("userScore", leaderboard.userScore ?: 0)
                        putExtra("isEmpty", leaderboard.isEmpty)
                        putExtra("userId", intent.getStringExtra("userId"))

                        if (leaderboard.statistics != null) {
                            val gson = Gson()
                            putExtra("statisticsJson", gson.toJson(leaderboard.statistics))
                        }

                        val gson = Gson()
                        putExtra("topPlayersJson", gson.toJson(leaderboard.topPlayers))
                    }
                    startActivity(leaderboardIntent)
                } else {
                    Log.e("DailyCompletion", "Failed to fetch leaderboard")
                    Toast.makeText(
                        this,
                        getString(R.string.home_toast_leaderboard_failed),
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        )
    }

    override fun onDestroy() {
        super.onDestroy()

        // Force cleanup of any MediaCodec instances
        try {
            Log.d("DailyCompletion", "Forcing MediaCodec cleanup")
            System.gc()
            System.runFinalization()
        } catch (e: Exception) {
            Log.e("DailyCompletion", "Error during MediaCodec cleanup", e)
        }
    }

    override fun onPause() {
        super.onPause()

        // Release media resources early
        try {
            // Force immediate cleanup
            System.gc()
        } catch (e: Exception) {
            Log.e("DailyCompletion", "Error during onPause cleanup", e)
        }
    }

    private fun updateCustomPuzzleLeaderboard(
        puzzleId: String,
        userId: String,
        timeTaken: Long,
        score: Int
    ) {
        val url = "https://puzzleverseai.com/update-puzzle-leaderboard"
        val client = FailureReporterInterceptor.newClient()

        val json = JSONObject().apply {
            put("puzzleId", puzzleId)
            put("userId", userId)
            put("timeTaken", timeTaken)
            put("score", score)
        }

        val requestBody = json.toString().toRequestBody("application/json".toMediaType())
        Log.d("LeaderboardUpdate", "Request body: $requestBody")

        val request = Request.Builder()
            .url(url)
            .post(requestBody)
            .build()

        client.newCall(request).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                Log.e("LeaderboardUpdate", "Failed to update custom puzzle leaderboard", e)
            }

            override fun onResponse(call: Call, response: Response) {
                val body = response.body?.string()
                if (response.isSuccessful && body != null) {
                    try {
                        val json = JSONObject(body)
                        Log.d("LeaderboardUpdate", "JSON Response: $json")

                        if (json.optBoolean("success", true)) {
                            Log.d("LeaderboardUpdate", "Custom puzzle leaderboard updated successfully")

                            // Show achievement toast on main thread
                            Handler(Looper.getMainLooper()).post {
                                Toast.makeText(
                                    this@DailyCompletionActivity,
                                    getString(R.string.done_leaderboard_score_submitted),
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        } else {
                            Log.e("LeaderboardUpdate", "Leaderboard update failed: ${json.optString("error")}")
                        }
                    } catch (e: Exception) {
                        Log.e("LeaderboardUpdate", "Error parsing leaderboard response", e)
                    }
                }
            }
        })
    }

    // Missing method implementations that are called but not defined
    private fun fetchPuzzleLeaderboard(
        puzzleId: String,
        onResult: (PuzzleLeaderboard?) -> Unit
    ) {
        val url = "https://puzzleverseai.com/api/puzzle-leaderboard/$puzzleId"
        val client = FailureReporterInterceptor.newClient()

        val request = Request.Builder()
            .url(url)
            .get()
            .build()

        client.newCall(request).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                Log.e("FetchLeaderboard", "Failed to fetch leaderboard", e)
                Handler(Looper.getMainLooper()).post {
                    onResult(null)
                }
            }

            override fun onResponse(call: Call, response: Response) {
                val body = response.body?.string()
                Handler(Looper.getMainLooper()).post {
                    if (response.isSuccessful && body != null) {
                        try {
                            val gson = Gson()
                            val leaderboard = gson.fromJson(body, PuzzleLeaderboard::class.java)
                            onResult(leaderboard)
                        } catch (e: Exception) {
                            Log.e("FetchLeaderboard", "Error parsing leaderboard response", e)
                            onResult(null)
                        }
                    } else {
                        onResult(null)
                    }
                }
            }
        })
    }

    private fun getPuzzleDisplayName(puzzleType: String): String {
        return when (puzzleType.lowercase()) {
            "riddle" -> getString(R.string.cat_riddles_title)
            "wordpuzzle" -> getString(R.string.cat_group_word_puzzles_name)
            "logic" -> getString(R.string.cat_group_logic_puzzles_name)
            "math" -> getString(R.string.done_type_math_puzzles)
            "trivia" -> getString(R.string.cat_trivia_title)
            "brainteaser" -> getString(R.string.done_type_brain_teasers)
            else -> PuzzleTypeNames.display(this, puzzleType)
        }
    }
}

@Composable
fun GroupCompletionDialog(
    puzzleType: String,
    sourceGroupName: String?,
    sourceGroupId: String,
    onContinueGroup: () -> Unit,
    onGoHome: () -> Unit
) {
    Log.d("GroupCompletionDialog", "Rendering group completion dialog")

    AlertDialog(
        onDismissRequest = { /* Don't allow dismiss */ },
        title = {
            Text(stringResource(R.string.done_group_completed_title))
        },
        text = {
            Text(
                if (sourceGroupName != null) stringResource(R.string.done_group_completed_msg_named, puzzleType, sourceGroupName)
                else stringResource(R.string.done_group_completed_msg_generic, puzzleType)
            )
        },
        confirmButton = {
            Button(onClick = onContinueGroup) {
                Text(stringResource(R.string.done_continue_group))
            }
        },
        dismissButton = {
            OutlinedButton(onClick = onGoHome) {
                Text(stringResource(R.string.home))
            }
        }
    )
}