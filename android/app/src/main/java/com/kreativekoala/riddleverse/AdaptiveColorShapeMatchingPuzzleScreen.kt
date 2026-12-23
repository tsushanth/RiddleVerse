// AdaptiveColorShapeMatchingPuzzleScreen.kt
package com.kreativekoala.riddleverse

import com.kreativekoala.riddleverse.ui.theme.*
import android.util.Log
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.TrendingUp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.sp
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.delay
import kotlin.random.Random
import com.kreativekoala.riddleverse.ui.rvDifficultyLabel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdaptiveColorShapeMatchingPuzzleScreen(
    initialDifficulty: String = "Medium",
    timer: String = "2:00",
    hearts: Int = 3,
    level: String = "1/5",
    onGameComplete: (Boolean, Int) -> Unit,
    onBack: () -> Unit
) {
    val TAG = "AdaptiveColorShape"

    var showHint by remember { mutableStateOf(false) }

    // Adaptive difficulty manager
    val difficultyManager = remember { DifficultyManager() }
    var currentDifficultyLevel by remember {
        mutableStateOf(difficultyManager.selectStartLevel("colorShapeMatching", initialDifficulty)) // the level chosen on the start screen
    }
    var adaptationInfo by remember { mutableStateOf<DifficultyManager.AdaptiveConfig?>(null) }
    var showAdaptationNotification by remember { mutableStateOf(false) }

    // ✅ NEW: Competitive ranking state
    val currentUser = FirebaseAuth.getInstance().currentUser
    var competitiveInsight by remember { mutableStateOf<CompetitiveRankingManager.CompetitiveInsight?>(null) }

    // Load competitive insight
    LaunchedEffect(currentDifficultyLevel) {
        if (currentUser != null) {
            try {
                val adaptiveManager = UnifiedAdaptiveManager.getInstance()
                competitiveInsight = adaptiveManager.getCompetitiveInsight(
                    userId = currentUser.uid,
                    puzzleType = "colorShapeMatching",
                    difficulty = currentDifficultyLevel.name
                )
            } catch (e: Exception) {
                Log.e(TAG, "Failed to load competitive insight", e)
            }
        }
    }


    // Generate adaptive configuration
    val adaptiveConfig = remember(currentDifficultyLevel) {
        generateAdaptiveColorShapeConfig(currentDifficultyLevel)
    }

    var timeLeft by remember { mutableStateOf(currentDifficultyLevel.timeLimit) }
    val clockCarryMs = remember { longArrayOf(0L) } // running time not yet taken off timeLeft
    var isPaused by remember { mutableStateOf(false) }
    var currentHearts by remember { mutableStateOf(currentDifficultyLevel.livesAllowed) }
    var gameCompleted by remember { mutableStateOf(false) }
    var gameStarted by remember { mutableStateOf(true) }
    var showFeedback by remember { mutableStateOf(false) }
    // What the last answer was, so the feedback card can say what happened (210: the card used to be empty).
    var lastAnswer by remember { mutableStateOf<ColorMatchAnswer?>(null) }
    // Per-game telemetry (210): wrong answers, and how many of them followed the ink instead of the word.
    var wrongAnswers by remember { mutableStateOf(0) }
    var inkTrapMisses by remember { mutableStateOf(0) }
    val reportResult = LocalPuzzleResult.current
    var resultReported by remember { mutableStateOf(false) }
    var currentStreak by remember { mutableStateOf(0) }
    var gamesPlayedThisSession by remember { mutableStateOf(0) }

    // Game state
    val recentMatches = remember { mutableListOf<Boolean>() } // earlier answers' kinds, for the 3-in-a-row cap
    var currentChallenge by remember {
        mutableStateOf(generateAdaptiveChallenge(adaptiveConfig).also { recentMatches.add(it.isCorrectMatch) })
    }
    var challengeNumber by remember { mutableStateOf(1) }
    var totalScore by remember { mutableStateOf(0) }
    var challengeStartTime by remember { mutableLongStateOf(System.currentTimeMillis()) }

    var sessionStartTime by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var correctAnswers by remember { mutableStateOf(0) }
    var totalAnswers by remember { mutableStateOf(0) }

    /** Ends the game: reports the result once, the moment it is known (with wrong answers and ink traps), then hands over. */
    fun finishGame(success: Boolean) {
        if (!resultReported) {
            resultReported = true
            reportResult(success, totalScore, wrongAnswers, colorMatchInkTrapReason(inkTrapMisses))
        }
        onGameComplete(success, totalScore)
    }



    val feedbackManager = rememberUnifiedFeedbackManager()
    val currentLevel = feedbackManager.getCurrentLevel()
    val streakInfo = feedbackManager.getStreakInfo()

    val totalChallenges = adaptiveConfig.totalChallenges

    val haptics = LocalHapticFeedback.current
    // Reset game state when difficulty changes
    LaunchedEffect(currentDifficultyLevel) {
        if (gamesPlayedThisSession > 0) {
            val newConfig = generateAdaptiveColorShapeConfig(currentDifficultyLevel)
            recentMatches.clear()
            currentChallenge = generateAdaptiveChallenge(newConfig).also { recentMatches.add(it.isCorrectMatch) }
            challengeNumber = 1
            currentHearts = currentDifficultyLevel.livesAllowed
            timeLeft = currentDifficultyLevel.timeLimit
            challengeStartTime = System.currentTimeMillis()
        }
    }

    fun recordPerformance(isCorrect: Boolean, timeSpent: Long) {
        recordUnifiedPerformance(
            difficultyManager = difficultyManager,
            isCorrect = isCorrect,
            timeSpent = timeSpent,
            streak = currentStreak,
            livesRemaining = currentHearts,
            difficulty = currentDifficultyLevel,
            challengeComplexity = adaptiveConfig.complexityLevel,
            totalScore = totalScore,
            puzzleType = "colorShapeMatching"
        ) { config ->
            adaptationInfo = config
            if (config.confidenceScore > 0.5f) {
                // Keep this game's level: swapping it here regenerated the puzzle mid-game (AdaptiveDifficultyLock).
                showAdaptationNotification = SHOW_ADAPTATION_NOTICES
            }
        }
    }

    // ✅ UPDATED: Use unified score calculation
    fun calculateScore(isCorrect: Boolean, timeSpent: Long): Int {
        return calculateUnifiedAdaptiveScore(
            isCorrect = isCorrect,
            timeSpent = timeSpent,
            difficulty = currentDifficultyLevel,
            challengeComplexity = adaptiveConfig.complexityLevel,
            currentStreak = currentStreak,
            challengesCompleted = challengeNumber,
            timeLimit = currentDifficultyLevel.timeLimit,
            puzzleType = "colorShapeMatching"
        )
    }

    // Enhanced score calculation for adaptive difficulty
    fun calculateAdaptiveColorShapeScore(
        isCorrect: Boolean,
        timeSpent: Long,
        difficulty: DifficultyManager.DifficultyLevel,
        challengeComplexity: Int,
        currentStreak: Int,
        challengesCompleted: Int
    ): Int {
        if (!isCorrect) return 0

        val basePoints = difficulty.basePoints

        // Complexity multiplier based on challenge type
        val complexityMultiplier = 1f + (challengeComplexity - 1) * 0.2f

        // Speed bonus
        val expectedTime = currentDifficultyLevel.timeLimit / totalChallenges.toFloat()
        val timeSpentSeconds = timeSpent / 1000f
        val speedBonus = when {
            timeSpentSeconds <= expectedTime * 0.3f -> (basePoints * 0.3f).toInt()
            timeSpentSeconds <= expectedTime * 0.5f -> (basePoints * 0.2f).toInt()
            timeSpentSeconds <= expectedTime * 0.7f -> (basePoints * 0.1f).toInt()
            else -> 0
        }

        // Streak bonus
        val streakMultiplier = 1f + (currentStreak * 0.1f)

        // Visual processing bonus
        val visualBonus = (basePoints * 0.2f * difficulty.complexityMultiplier).toInt()

        val finalScore = ((basePoints * complexityMultiplier * streakMultiplier).toInt() +
                speedBonus + visualBonus)

        Log.d(TAG, "🏆 Adaptive color shape score:")
        Log.d(TAG, "  Difficulty: ${difficulty.name}")
        Log.d(TAG, "  Complexity: $challengeComplexity")
        Log.d(TAG, "  Final score: $finalScore")

        return maxOf(finalScore, basePoints / 4)
    }

    // Record performance for adaptive difficulty
    fun recordAdaptivePerformance(
        difficultyManager: DifficultyManager,
        isCorrect: Boolean,
        timeSpent: Long,
        streak: Int,
        livesRemaining: Int,
        difficulty: DifficultyManager.DifficultyLevel,
        challengeComplexity: Int,
        onAdaptation: (DifficultyManager.AdaptiveConfig) -> Unit
    ) {
        val performance = DifficultyManager.PlayerPerformance(
            accuracy = if (isCorrect) 1f else 0f,
            averageTime = timeSpent / 1000f,
            streakLength = streak,
            livesRemaining = livesRemaining,
            gameScore = totalScore,
            difficulty = difficulty.name,
            puzzleType = "colorShapeMatching"
        )

        val adaptiveConfig = difficultyManager.recordPerformance(performance)
        onAdaptation(adaptiveConfig)
    }

    fun handleAnswer(userAnsweredYes: Boolean) {
        val timeSpent = System.currentTimeMillis() - challengeStartTime
        val isCorrect = isColorMatchAnswerRight(currentChallenge, userAnsweredYes)

        val answer = ColorMatchAnswer.of(currentChallenge, userAnsweredYes)
        lastAnswer = answer

        totalAnswers++
        if (isCorrect) {
            correctAnswers++
            currentStreak++
            val score = calculateScore(isCorrect, timeSpent)
            totalScore += score
        } else {
            currentStreak = 0
            currentHearts = maxOf(0, currentHearts - 1)
            wrongAnswers++
            if (answer.inkTrap) inkTrapMisses++
        }

        recordPerformance(isCorrect, timeSpent)
        showFeedback = true
    }

    var sessionResult by remember { mutableStateOf<AdaptiveSessionResult?>(null) }

    if (challengeNumber > totalChallenges || currentHearts <= 0) {
        UnifiedSessionCompletionHandler(
            puzzleType = "colorShapeMatching",
            sessionScore = totalScore,
            sessionStats = SessionStatistics(
                correctAnswers = correctAnswers,
                totalAnswers = totalAnswers,
                totalTimeSeconds = ((System.currentTimeMillis() - sessionStartTime) / 1000).toInt(),
                bestStreak = currentStreak,
                winRate = if (totalAnswers > 0) correctAnswers.toFloat() / totalAnswers else 0f,
                totalScore = totalScore,
                averageTimePerPuzzle = ((System.currentTimeMillis() - sessionStartTime) / 1000).toInt()/5,
                currentStreak = currentStreak,
                individualTimes = emptyList()
            ),
            currentDifficulty = currentDifficultyLevel
        ) { result ->
            sessionResult = result
            finishGame(challengeNumber > totalChallenges)
        }
    }



    // Auto-advance effect after showing feedback
    LaunchedEffect(showFeedback) {
        if (showFeedback) {
            // A wrong answer stays up longer (2.5 s) so its explanation can be read (210).
            delay(colorMatchFeedbackMs(lastAnswer?.correct != false))
            showFeedback = false

            if (currentHearts == 0) {
                gameCompleted = true
                finishGame(false)
            } else if (challengeNumber >= totalChallenges) {
                gameCompleted = true
                finishGame(true)
            } else {
                challengeNumber++
                currentChallenge = generateAdaptiveChallenge(adaptiveConfig, recentMatches)
                    .also { recentMatches.add(it.isCorrectMatch) }
                challengeStartTime = System.currentTimeMillis()
            }
        }
    }

    // Timer countdown. It stops during the answer feedback (1.5 s, or 2.5 s after a wrong answer): on Expert, 20 feedback pauses alone were the whole
    // 30 s, so the level could not be finished (fixed in 206).
    LaunchedEffect(gameStarted, isPaused, gameCompleted, showFeedback) {
        if (colorMatchClockRuns(gameStarted, isPaused, gameCompleted, showFeedback)) {
            // Tick in 100 ms steps and keep the part-second across restarts, so pausing for
            // feedback after each answer never throws running time away.
            while (timeLeft > 0) {
                delay(COLOR_MATCH_TICK_MS)
                val (carry, seconds) = advanceColorMatchClock(clockCarryMs[0], COLOR_MATCH_TICK_MS)
                clockCarryMs[0] = carry
                if (seconds > 0) timeLeft = maxOf(0, timeLeft - seconds)
            }
            if (timeLeft == 0) {
                // Time's up - record poor performance
                recordAdaptivePerformance(
                    difficultyManager = difficultyManager,
                    isCorrect = false,
                    timeSpent = currentDifficultyLevel.timeLimit * 1000L,
                    streak = 0,
                    livesRemaining = 0,
                    difficulty = currentDifficultyLevel,
                    challengeComplexity = adaptiveConfig.complexityLevel
                ) { config ->
                    adaptationInfo = config
                    if (config.confidenceScore > 0.5f) {
                        // Keep this game's level: swapping it here regenerated the puzzle mid-game (AdaptiveDifficultyLock).
                        showAdaptationNotification = SHOW_ADAPTATION_NOTICES
                    }
                }

                gameCompleted = true
                finishGame(false)
            }
        }
    }

    // Fits every phone (210): everything above the answer row scrolls, and the YES/NO row (or the feedback card) is
    // pinned at the bottom, so large fonts, split screen and short phones can never push the buttons off screen.
    // The shape box also shrinks on short windows.
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(RvSurface)
    ) {
    val shapeBox = colorMatchShapeBoxDp(maxHeight.value).dp
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
    Column(
        modifier = Modifier
            .weight(1f)
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        // Enhanced header with adaptive difficulty info
        AdaptiveUnifiedHeader(
            level = currentLevel,
            streakInfo = streakInfo,
            timer = String.format("%02d:%02d", timeLeft / 60, timeLeft % 60),
            lives = currentHearts,
            currentDifficulty = currentDifficultyLevel,
            score = totalScore,
            puzzleType = "colorShapeMatching",
            challengeNumber = challengeNumber,
            totalChallenges = totalChallenges,
            competitiveInsight = competitiveInsight,
            onBack = onBack,
            onPause = { isPaused = !isPaused },
            onHint = {
                showHint = !showHint
                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            }
        )

        Spacer(modifier = Modifier.height(20.dp))

        UnifiedAdaptationNotification(
            adaptationInfo = adaptationInfo,
            puzzleType = "colorShapeMatching",
            visible = showAdaptationNotification,
            onDismiss = { showAdaptationNotification = false }
        )

        // Adaptive difficulty notification
        AnimatedVisibility(
            visible = showAdaptationNotification,
            enter = slideInVertically() + fadeIn(),
            exit = slideOutVertically() + fadeOut()
        ) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(
                    containerColor = RvSky.copy(alpha = 0.9f)
                )
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        Icons.Default.TrendingUp,
                        contentDescription = stringResource(R.string.difficulty_advanced),
                        tint = RvInk,
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Visual Challenge Adapted!",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = RvInk
                        )
                        Text(
                            text = adaptationInfo?.adjustmentReason.asString(),
                            fontSize = 10.sp,
                            color = RvInkSoft.copy(alpha = 0.9f)
                        )
                    }
                    IconButton(
                        onClick = { showAdaptationNotification = false },
                        modifier = Modifier.size(20.dp)
                    ) {
                        Icon(
                            Icons.Default.Close,
                            contentDescription = stringResource(R.string.close),
                            tint = RvInk,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // Progress indicator
        LinearProgressIndicator(
            progress = challengeNumber.toFloat() / totalChallenges,
            modifier = Modifier
                .fillMaxWidth()
                .height(4.dp)
                .clip(RoundedCornerShape(2.dp)),
            color = RvSuccess,
            trackColor = RvOutline
        )

        Spacer(modifier = Modifier.height(if (shapeBox < 200.dp) 16.dp else 32.dp))

        // Instructions: the real rule, plus the reminder that the ink is a decoy (210)
        Text(
            text = stringResource(R.string.csm_question),
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
            color = RvInk
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = stringResource(R.string.csm_reminder),
            fontSize = 14.sp,
            textAlign = TextAlign.Center,
            color = RvInkSoft
        )

        Spacer(modifier = Modifier.height(if (shapeBox < 200.dp) 16.dp else 32.dp))

        // Color name text (if present)
        currentChallenge.colorNameText?.let { colorText ->
            Text(
                text = colorText,
                fontSize = 32.sp,
                fontWeight = FontWeight.Bold,
                color = currentChallenge.colorNameFontColor,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(24.dp))
        }

        // Shape display (200 dp on tall windows, smaller on short ones)
        Box(
            modifier = Modifier
                .size(shapeBox)
                .background(RvSurfaceRaised, RoundedCornerShape(16.dp))
                .padding(shapeBox * 0.16f),
            contentAlignment = Alignment.Center
        ) {
            ShapeDisplay(
                shapeType = currentChallenge.shapeType,
                color = currentChallenge.shapeColor,
                modifier = Modifier.size(shapeBox * 0.6f)
            )
        }

        Spacer(modifier = Modifier.height(16.dp))
    }

        // Answer buttons
        if (!showFeedback) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly
            ) {
                // No button
                Button(
                    onClick = { handleAnswer(false) },
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 60.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = RvError
                    ),
                    shape = RoundedCornerShape(30.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center
                    ) {
                        Text("✗", fontSize = 24.sp, color = RvInk)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = stringResource(R.string.csm_no),
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            color = RvInk
                        )
                    }
                }

                Spacer(modifier = Modifier.width(16.dp))

                // Yes button
                Button(
                    onClick = { handleAnswer(true) },
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 60.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = RvSuccess
                    ),
                    shape = RoundedCornerShape(30.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center
                    ) {
                        Text("✓", fontSize = 24.sp, color = RvInk)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = stringResource(R.string.yes),
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            color = RvInk
                        )
                    }
                }
            }
        }

        // Feedback display: says what happened (210)
        if (showFeedback) {
            val answer = lastAnswer
            val feedbackColor = if (answer?.correct != false) RvSuccess else RvError
            val feedbackMessage = when {
                answer == null || answer.correct -> stringResource(R.string.csm_correct)
                else -> {
                    val explain = stringResource(
                        R.string.csm_wrong_explain,
                        answer.word,
                        answer.shapeColorName,
                        stringResource(if (answer.rightAnswerYes) R.string.yes else R.string.csm_no)
                    )
                    if (answer.inkTrap) explain + "\n" + stringResource(R.string.csm_ink_hint) else explain
                }
            }
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 100.dp),
                colors = CardDefaults.cardColors(
                    containerColor = feedbackColor.copy(alpha = 0.1f)
                ),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Text(
                        text = feedbackMessage,
                        fontSize = if (answer?.correct != false) 18.sp else 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = feedbackColor,
                        textAlign = TextAlign.Center
                    )

                    Text(
                        text = stringResource(R.string.xa_score_value, totalScore),
                        fontSize = 14.sp,
                        color = RvInkSoft
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))
    }
    }
}

@Composable
fun AdaptiveColorShapeTopBar(
    level: UserLevel,
    streakInfo: StreakInfo,
    timer: String,
    lives: Int,
    currentDifficulty: DifficultyManager.DifficultyLevel,
    score: Int,
    challengeNumber: Int,
    totalChallenges: Int,
    onBack: () -> Unit,
    onPause: () -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth().statusBarsPadding(),
        colors = CardDefaults.cardColors(containerColor = RvSurfaceRaised),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        shape = RoundedCornerShape(16.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp)
        ) {
            // Top row: Back button, Level, Hearts
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(
                    onClick = onBack,
                    modifier = Modifier
                        .size(40.dp)
                        .background(RvSurface, CircleShape)
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = stringResource(R.string.back),
                        tint = RvInk,
                        modifier = Modifier.size(20.dp)
                    )
                }

                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = stringResource(R.string.stats_level_number, level.level),
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = RvInk,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        text = "Challenge $challengeNumber of $totalChallenges",
                        fontSize = 12.sp,
                        color = RvInkSoft
                    )
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    repeat(currentDifficulty.livesAllowed) { index ->
                        Text(
                            text = if (index < lives) "❤️" else "🤍",
                            fontSize = 16.sp
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Bottom row: Difficulty, Timer, and Score
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = rvDifficultyLabel(currentDifficulty.name),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = RvSky
                )

                Text(
                    text = timer,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (timer.startsWith("00:") && timer.substring(3).toIntOrNull()?.let { it <= 30 } == true) {
                        Color.Red
                    } else {
                        RvInk
                    }
                )

                Text(
                    text = stringResource(R.string.xa_score_value, score),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = RvSuccess
                )
            }
        }
    }
}

// Configuration data class
data class AdaptiveColorShapeConfig(
    val totalChallenges: Int,
    val complexityLevel: Int,
    val colorDistractorChance: Float,
    val name: String
)

/** The Color Shape Match countdown runs only while a challenge is waiting for an answer. */
internal const val COLOR_MATCH_TICK_MS = 100L

/** Adds running time to the part-second carry; returns the new carry and the whole seconds to take off the clock. */
internal fun advanceColorMatchClock(carryMs: Long, elapsedMs: Long): Pair<Long, Int> {
    val total = carryMs + elapsedMs
    return Pair(total % 1000L, (total / 1000L).toInt())
}

internal fun colorMatchClockRuns(gameStarted: Boolean, isPaused: Boolean, gameCompleted: Boolean, showingFeedback: Boolean): Boolean =
    gameStarted && !isPaused && !gameCompleted && !showingFeedback

// Generate adaptive configuration
fun generateAdaptiveColorShapeConfig(difficulty: DifficultyManager.DifficultyLevel): AdaptiveColorShapeConfig {
    return when (difficulty.index) {
        0 -> AdaptiveColorShapeConfig( // Beginner
            totalChallenges = 8,
            complexityLevel = 1,
            colorDistractorChance = 0.3f,
            name = "Beginner"
        )
        1 -> AdaptiveColorShapeConfig( // Easy
            totalChallenges = 10,
            complexityLevel = 2,
            colorDistractorChance = 0.4f,
            name = "Easy"
        )
        2 -> AdaptiveColorShapeConfig( // Medium
            totalChallenges = 12,
            complexityLevel = 3,
            colorDistractorChance = 0.5f,
            name = "Medium"
        )
        3 -> AdaptiveColorShapeConfig( // Hard
            totalChallenges = 15,
            complexityLevel = 4,
            colorDistractorChance = 0.6f,
            name = "Hard"
        )
        4 -> AdaptiveColorShapeConfig( // Expert
            totalChallenges = 20,
            complexityLevel = 5,
            colorDistractorChance = 0.7f,
            name = "Expert"
        )
        else -> AdaptiveColorShapeConfig(
            totalChallenges = 12,
            complexityLevel = 3,
            colorDistractorChance = 0.5f,
            name = "Medium"
        )
    }
}

// Challenge generation (same design as the web's colorMatchLogic.js, PR #348)

/** The game's colours and the names shown for them. */
internal val COLOR_MATCH_COLORS: List<Pair<Color, String>> = listOf(
    Color.Red to "RED",
    Color.Blue to "BLUE",
    Color.Green to "GREEN",
    Color.Yellow to "YELLOW",
    Color.Magenta to "PURPLE",
    RvSun to "ORANGE",
    Color(0xFFFFC0CB) to "PINK",
    Color(0xFF8B4513) to "BROWN"
)

/** Colours that are easy to confuse with each one; used for the harder no-match words at higher levels. */
internal val COLOR_MATCH_SIMILAR: Map<String, List<String>> = mapOf(
    "RED" to listOf("ORANGE", "PINK", "BROWN"),
    "BLUE" to listOf("PURPLE", "GREEN"),
    "GREEN" to listOf("YELLOW", "BLUE"),
    "YELLOW" to listOf("ORANGE", "GREEN"),
    "PURPLE" to listOf("PINK", "BLUE"),
    "ORANGE" to listOf("YELLOW", "RED", "BROWN"),
    "PINK" to listOf("PURPLE", "RED"),
    "BROWN" to listOf("ORANGE", "RED")
)

/** At most this many YES (or NO) answers in a row, so a short game never turns into all matches or all no-matches. */
internal const val COLOR_MATCH_MAX_RUN = 3

/**
 * One answer, for the feedback card and telemetry. [inkTrap]: the answer was wrong and matches what the INK says
 * (the ink matched the shape but the word did not, or the reverse), i.e. the player went by the ink.
 */
internal data class ColorMatchAnswer(
    val correct: Boolean,
    val rightAnswerYes: Boolean,
    val word: String,
    val shapeColorName: String,
    val inkTrap: Boolean
) {
    companion object {
        fun of(challenge: ColorShapeChallenge, saidYes: Boolean): ColorMatchAnswer {
            val correct = isColorMatchAnswerRight(challenge, saidYes)
            val inkMatchesShape = challenge.colorNameFontColor == challenge.shapeColor
            return ColorMatchAnswer(
                correct = correct,
                rightAnswerYes = challenge.isCorrectMatch,
                word = challenge.colorNameText.orEmpty(),
                shapeColorName = colorMatchName(challenge.shapeColor),
                inkTrap = !correct && inkMatchesShape != challenge.isCorrectMatch
            )
        }
    }
}

/** The on-screen name of one of the game's colours (the same words the game shows). */
internal fun colorMatchName(color: Color): String = COLOR_MATCH_COLORS.firstOrNull { it.first == color }?.second.orEmpty()

/** Feedback time: 1.5 s after a right answer, 2.5 s after a wrong one so the explanation can be read. */
internal fun colorMatchFeedbackMs(correct: Boolean): Long = if (correct) 1500L else 2500L

/** Shape box side in dp for a window [heightDp] tall: 200 on tall windows, down to 96 on very short ones. */
internal fun colorMatchShapeBoxDp(heightDp: Float): Float = (heightDp * 0.28f).coerceIn(96f, 200f)

/**
 * Reason code on the game's complete/fail event: "ink_trap_N" when N (1..99) wrong answers followed the ink colour
 * instead of the word, null when none did. A fixed format, never free text.
 */
internal fun colorMatchInkTrapReason(inkTrapMisses: Int): String? =
    if (inkTrapMisses <= 0) null else "ink_trap_${inkTrapMisses.coerceAtMost(99)}"

/** YES is right exactly when the word names the shape's colour; the word's ink does not matter. */
internal fun isColorMatchAnswerRight(challenge: ColorShapeChallenge, saidYes: Boolean): Boolean =
    saidYes == challenge.isCorrectMatch

fun generateAdaptiveChallenge(
    config: AdaptiveColorShapeConfig,
    recent: List<Boolean> = emptyList(),
    random: Random = Random.Default
): ColorShapeChallenge = generateColorMatchChallenge(config.complexityLevel, recent, random)

/**
 * One challenge. Every level is about half matches and half no-matches, picked at random (this used to make only
 * matches on Beginner/Easy and about 2/3 matches above). [recent] holds earlier isCorrectMatch values; after
 * [COLOR_MATCH_MAX_RUN] of the same answer the other kind is forced.
 *
 * Difficulty rises with the complexity level (1 Beginner .. 5 Expert):
 *  - 1: a match is the word in its own colour; a no-match word is written in its own (different) colour.
 *  - 2: inks start to vary (half of the matches use another ink).
 *  - 3: matches always use another ink (Stroop); half of the no-match words are a similar hue (RED vs ORANGE).
 *  - 4 / 5: 70% / 90% of no-match words are a similar hue, often written in the shape's own colour, so the ink
 *    looks right while the word is wrong.
 */
internal fun generateColorMatchChallenge(
    complexityLevel: Int,
    recent: List<Boolean>,
    random: Random
): ColorShapeChallenge {
    val cx = complexityLevel.coerceIn(1, 5)
    val colors = COLOR_MATCH_COLORS
    val (shapeColor, shapeName) = colors[random.nextInt(colors.size)]
    val shapes = ShapeType.values()
    val shapeType = shapes[random.nextInt(shapes.size)]
    val others = colors.filter { it.second != shapeName }
    fun <T> List<T>.pick(): T = this[random.nextInt(size)]

    var isMatch = random.nextDouble() < 0.5
    val tail = recent.takeLast(COLOR_MATCH_MAX_RUN)
    if (tail.size == COLOR_MATCH_MAX_RUN && tail.all { it == tail[0] }) isMatch = !tail[0]

    if (isMatch) {
        val otherInk = cx >= 3 || (cx == 2 && random.nextDouble() < 0.5)
        return ColorShapeChallenge(
            shapeColor = shapeColor,
            shapeType = shapeType,
            colorNameText = shapeName,
            colorNameFontColor = if (otherInk) others.pick().first else shapeColor,
            isCorrectMatch = true
        )
    }

    val similarChance = doubleArrayOf(0.0, 0.0, 0.0, 0.5, 0.7, 0.9)[cx]
    val word = if (random.nextDouble() < similarChance) {
        val name = COLOR_MATCH_SIMILAR.getValue(shapeName).pick()
        colors.first { it.second == name }
    } else {
        others.pick()
    }
    val ink = when (cx) {
        1 -> word.first // word and ink agree, both clearly another colour
        2 -> if (random.nextDouble() < 0.5) word.first else colors.pick().first
        3 -> colors.pick().first
        // Stroop lure: the ink matches the shape while the word is wrong
        else -> if (random.nextDouble() < (if (cx == 4) 0.5 else 0.7)) shapeColor else colors.pick().first
    }
    return ColorShapeChallenge(
        shapeColor = shapeColor,
        shapeType = shapeType,
        colorNameText = word.second,
        colorNameFontColor = ink,
        isCorrectMatch = false
    )
}
