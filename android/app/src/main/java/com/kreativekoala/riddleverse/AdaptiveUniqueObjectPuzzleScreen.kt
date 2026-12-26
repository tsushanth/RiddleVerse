// AdaptiveUniqueObjectPuzzleScreen.kt
package com.kreativekoala.riddleverse

import com.kreativekoala.riddleverse.ui.theme.*
import android.util.Log
import androidx.compose.animation.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.TrendingUp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import org.json.JSONObject
import org.json.JSONArray
import androidx.compose.ui.graphics.graphicsLayer
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.launch
import kotlin.math.ceil
import kotlin.math.sqrt
import androidx.compose.ui.res.stringResource
import kotlin.random.Random
import com.kreativekoala.riddleverse.ui.rvDifficultyLabel

@Composable
fun AdaptiveUniqueObjectPuzzleScreen(
    initialDifficulty: String = "Medium",
    timer: String,
    hearts: Int = 3,
    level: String,
    onSubmitAnswer: (Boolean) -> Unit,
    fetchNextPuzzle: (Int) -> Unit,
    onBack: () -> Unit
) {
    val TAG = "AdaptiveUniqueObject"

    // Adaptive difficulty manager
    val difficultyManager = remember { DifficultyManager() }
    var currentDifficultyLevel by remember {
        mutableStateOf(difficultyManager.selectStartLevel("uniqueObject", initialDifficulty)) // the level chosen on the start screen
    }
    var adaptationInfo by remember { mutableStateOf<DifficultyManager.AdaptiveConfig?>(null) }
    var showAdaptationNotification by remember { mutableStateOf(false) }

    // ✅ NEW: Competitive ranking state
    val currentUser = FirebaseReady.currentUser()
    var competitiveInsight by remember { mutableStateOf<CompetitiveRankingManager.CompetitiveInsight?>(null) }

    LaunchedEffect(currentDifficultyLevel) {
        if (currentUser != null) {
            try {
                val adaptiveManager = UnifiedAdaptiveManager.getInstance()
                competitiveInsight = adaptiveManager.getCompetitiveInsight(
                    userId = currentUser.uid,
                    puzzleType = "uniqueObject",
                    difficulty = currentDifficultyLevel.name
                )
            } catch (e: Exception) {
                Log.e(TAG, "Failed to load competitive insight", e)
            }
        }
    }

    // Score tracking state
    var totalScore by remember { mutableStateOf(0) }
    var attempts by remember { mutableStateOf(0) }
    var gameStartTime by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var currentHearts by remember { mutableStateOf(currentDifficultyLevel.livesAllowed) }
    var currentStreak by remember { mutableStateOf(0) }
    var gamesPlayedThisSession by remember { mutableStateOf(0) }

    // ✅ NEW: Session tracking
    var sessionStartTime by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var correctAnswers by remember { mutableStateOf(0) }
    var totalAnswers by remember { mutableStateOf(0) }

    // ✅ NEW: Session completion state
    var sessionResult by remember { mutableStateOf<AdaptiveSessionResult?>(null) }
    var gameCompleted by remember { mutableStateOf(false) }

    // Generate puzzle data based on current difficulty
    val puzzleData = remember(currentDifficultyLevel) {
        generateAdaptiveUniqueObjectPuzzle(currentDifficultyLevel)
    }

    // Game state. Answer handling is shared with the other Unique Object screen (UniqueObjectRound): the board
    // stays until the right pick or the last heart; a timer expiry costs a heart and restarts the timer.
    var round by remember(puzzleData) {
        mutableStateOf(UniqueObjectRound.start(uniqueObjectCorrectIndex(puzzleData.objects), currentHearts))
    }
    var banner by remember { mutableStateOf<UniqueObjectBanner?>(null) }
    var bannerToken by remember { mutableStateOf(0) }
    val haptics = LocalHapticFeedback.current
    val isGameActive = !round.isOver

    // Timer calculation and countdown
    val totalTimeSeconds = currentDifficultyLevel.timeLimit
    var timeRemaining by remember { mutableStateOf(totalTimeSeconds) }
    var displayTimer by remember { mutableStateOf(formatTime(totalTimeSeconds)) }

    val feedbackManager = rememberUnifiedFeedbackManager()
    val currentLevel = feedbackManager.getCurrentLevel()
    val streakInfo = feedbackManager.getStreakInfo()

    // Reset game state when difficulty changes
    LaunchedEffect(currentDifficultyLevel) {
        if (gamesPlayedThisSession > 0) {
            banner = null
            currentHearts = currentDifficultyLevel.livesAllowed
            round = UniqueObjectRound.start(uniqueObjectCorrectIndex(puzzleData.objects), currentHearts)
            gameStartTime = System.currentTimeMillis()
            timeRemaining = currentDifficultyLevel.timeLimit
            displayTimer = formatTime(currentDifficultyLevel.timeLimit)
        }
    }

    // ✅ UPDATED: Enhanced performance recording
    fun recordPerformance(isCorrect: Boolean, timeSpent: Long) {
        recordUnifiedPerformance(
            difficultyManager = difficultyManager,
            isCorrect = isCorrect,
            timeSpent = timeSpent,
            streak = currentStreak,
            livesRemaining = currentHearts,
            difficulty = currentDifficultyLevel,
            challengeComplexity = puzzleData.objects.size,
            totalScore = totalScore,
            puzzleType = "uniqueObject"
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
            challengeComplexity = puzzleData.objects.size,
            currentStreak = currentStreak,
            challengesCompleted = attempts,
            timeLimit = currentDifficultyLevel.timeLimit,
            puzzleType = "uniqueObject"
        )
    }

    fun showBanner(b: UniqueObjectBanner?) {
        banner = b
        bannerToken++
    }

    // Hand the result on exactly once per round (the feedback overlay's onComplete can fire more than once).
    fun advanceOnce() {
        val (next, claimed) = round.claimAdvance()
        round = next
        if (!claimed) return
        val solved = next.outcome == UniqueObjectRound.Outcome.SOLVED
        onSubmitAnswer(solved)
        Log.d(TAG, "🎯 Calling fetchNextPuzzle with score: $totalScore (solved=$solved, mistakes=${next.mistakes})")
        fetchNextPuzzle(totalScore)
    }

    // A miss (wrong pick or timer expiry) that leaves hearts: the board stays.
    fun onMiss(heartsLeft: Int, b: UniqueObjectBanner) {
        currentHearts = heartsLeft
        currentStreak = 0
        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
        showBanner(b)
    }

    // Last heart gone: reveal the odd one out, then the usual not-solved completion.
    fun onOutOfHearts(timeSpent: Long) {
        currentHearts = 0
        currentStreak = 0
        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
        recordPerformance(false, timeSpent)
        gameCompleted = true
        showBanner(UniqueObjectBanner.Revealed)
    }

    // Timer countdown effect. Expiry never closes the board while hearts remain: it costs a heart and restarts.
    LaunchedEffect(timeRemaining, isGameActive) {
        if (timeRemaining > 0 && isGameActive) {
            delay(1000L)
            timeRemaining--
            displayTimer = formatTime(timeRemaining)
        } else if (timeRemaining <= 0 && isGameActive) {
            val (next, event) = round.timeUp()
            round = next
            totalAnswers++
            Log.d(TAG, "⏰ Time's up: $event")
            when (event) {
                is UniqueObjectRound.Event.TimedOut -> {
                    onMiss(event.heartsLeft, UniqueObjectBanner.TimedOut(event.heartsLeft))
                    timeRemaining = totalTimeSeconds
                    displayTimer = formatTime(totalTimeSeconds)
                }
                is UniqueObjectRound.Event.OutOfHearts -> onOutOfHearts(totalTimeSeconds * 1000L)
                else -> Unit
            }
        }
    }

    // Wrong/timeout messages fade after a moment; the board itself stays.
    LaunchedEffect(bannerToken) {
        val b = banner
        if (b is UniqueObjectBanner.Wrong || b is UniqueObjectBanner.TimedOut) {
            delay(1800)
            if (banner === b) banner = null
        }
    }

    // After the last heart: let the player see the revealed answer, then show the result and move on.
    LaunchedEffect(round.outcome) {
        if (round.outcome == UniqueObjectRound.Outcome.OUT_OF_HEARTS) {
            delay(1800)
            feedbackManager.showFeedback(
                puzzleType = "uniqueObject",
                isCorrect = false,
                userAnswer = "Out of hearts",
                correctAnswer = "Object at position ${round.correctIndex}",
                timeSpent = System.currentTimeMillis() - gameStartTime,
                difficulty = currentDifficultyLevel.name,
                timeRemaining = timeRemaining,
                totalTime = totalTimeSeconds,
                onComplete = { advanceOnce() }
            )
        }
    }

    BoxWithConstraints(modifier = Modifier.fillMaxSize().background(RvCanvas)) {
        val compact = groupEIsCompact(maxWidth, maxHeight)
        val timerUrgent = displayTimer.startsWith("0:") && (displayTimer.substringAfter(":").toIntOrNull() ?: 99) <= 10

        Column(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .widthIn(max = 720.dp)
                .fillMaxSize()
                .statusBarsPadding()
                .padding(horizontal = 16.dp)
                .padding(bottom = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            if (compact) {
                GroupECompactHud(
                    timer = displayTimer,
                    onBack = onBack,
                    subtitle = "${rvDifficultyLabel(currentDifficultyLevel.name)} \u2022 ${stringResource(R.string.score_label)} $totalScore" +
                        (if (currentStreak > 0) " \u2022 \uD83D\uDD25$currentStreak" else ""),
                    lives = currentHearts,
                    urgent = timerUrgent
                )
            } else {
                // ✅ REPLACE: Use unified header instead of AdaptiveUniqueObjectTopBar
                Box(modifier = Modifier.testTag("hud_timer")) { AdaptiveUnifiedHeader(
                    level = currentLevel,
                    streakInfo = streakInfo,
                    timer = displayTimer,
                    lives = currentHearts,
                    currentDifficulty = currentDifficultyLevel,
                    score = totalScore,
                    puzzleType = "uniqueObject",
                    competitiveInsight = competitiveInsight,
                    onBack = onBack,
                    // One board per screen: no "Challenge X of Y" counter (it showed taps, e.g. "Challenge 4 of 1").
                    challengeNumber = null,
                    totalChallenges = null,
                    onPause = { /* Visual puzzles don't need pause functionality */ }, // Fixed: Optional pause
                    onHint = { /* Hints would give away the answer for visual puzzles */ } // Fixed: No hints for visual identification
                ) }
            }

            // ✅ REPLACE: Use unified adaptation notification
            UnifiedAdaptationNotification(
                adaptationInfo = adaptationInfo,
                puzzleType = "uniqueObject",
                visible = showAdaptationNotification,
                onDismiss = { showAdaptationNotification = false }
            )

            Spacer(modifier = Modifier.height(8.dp))

            // Instruction: the question the player answers, kept prominent.
            Text(
                text = puzzleData.instruction,
                color = RvInk,
                fontSize = if (compact) 16.sp else 18.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            if (!compact) {
                Text(
                    text = currentDifficultyLevel.descriptionText(),
                    color = RvInkSoft,
                    fontSize = 14.sp,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }

            Spacer(modifier = Modifier.height(8.dp))

            // Objects: laid out on a grid sized from the space available, so all of them are always on screen.
            BoxWithConstraints(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("unique_area")
                    .clip(RoundedCornerShape(16.dp))
                    .background(RvSurface)
                    .padding(8.dp)
            ) {
                val areaW = maxWidth
                val areaH = maxHeight
                val n = puzzleData.objects.size.coerceAtLeast(1)

                // Pick the column count that gives the largest square cell.
                var bestCols = 1
                var bestCell = 0.dp
                for (cols in 1..n) {
                    val rows = (n + cols - 1) / cols
                    val cell = minOf(areaW / cols, areaH / rows)
                    if (cell > bestCell) {
                        bestCell = cell
                        bestCols = cols
                    }
                }
                val cell = bestCell.coerceAtMost(140.dp)
                val rows = (n + bestCols - 1) / bestCols

                Column(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    for (r in 0 until rows) {
                        Row(horizontalArrangement = Arrangement.Center) {
                            for (c in 0 until bestCols) {
                                val index = r * bestCols + c
                                if (index >= puzzleData.objects.size) {
                                    Spacer(modifier = Modifier.size(cell))
                                    continue
                                }
                                val obj = puzzleData.objects[index]
                                Box(
                                    modifier = Modifier
                                        .size(cell)
                                        .testTag("unique_object"),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Box(modifier = Modifier.uniqueObjectMark(round.markFor(index)), contentAlignment = Alignment.Center) {
                                    AdaptiveObjectItem(
                                        uniqueObject = obj,
                                        shapeMappings = puzzleData.shapeMappings,
                                        colorMappings = puzzleData.colorMappings,
                                        isSelected = false,
                                        difficulty = currentDifficultyLevel,
                            onClick = {
                                if (round.canTap(index)) {
                                    attempts++
                                    totalAnswers++
                                    val timeSpent = System.currentTimeMillis() - gameStartTime
                                    val (next, event) = round.pick(index)
                                    round = next
                                    Log.d(TAG, "🔍 Object $index picked: $event")

                                    when (event) {
                                        is UniqueObjectRound.Event.Solved -> {
                                            correctAnswers++
                                            val score = calculateScore(true, timeSpent)
                                            totalScore += score
                                            currentStreak += 1
                                            gamesPlayedThisSession++
                                            banner = null
                                            Log.d(TAG, "✅ Correct selection! Score: +$score, Total: $totalScore")
                                            recordPerformance(true, timeSpent)
                                            gameCompleted = true
                                            feedbackManager.showFeedback(
                                                puzzleType = "uniqueObject",
                                                isCorrect = true,
                                                userAnswer = "Object at position $index",
                                                correctAnswer = "Unique object found",
                                                timeSpent = timeSpent,
                                                difficulty = currentDifficultyLevel.name,
                                                timeRemaining = timeRemaining,
                                                totalTime = totalTimeSeconds,
                                                onComplete = { advanceOnce() }
                                            )
                                        }
                                        is UniqueObjectRound.Event.Wrong ->
                                            onMiss(event.heartsLeft, UniqueObjectBanner.Wrong(event.heartsLeft))
                                        is UniqueObjectRound.Event.OutOfHearts -> onOutOfHearts(timeSpent)
                                        else -> Unit
                                    }
                                }
                            }
                                    )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Enhanced Universal Feedback Overlay
        EnhancedUniversalFeedback(feedbackManager)

        // Wrong pick / time's up / out-of-hearts message; the board stays behind it.
        UniqueObjectBannerCard(banner, modifier = Modifier.align(Alignment.BottomCenter))
    }

    // ✅ NEW: Session completion handling outside of click handlers
    if (gameCompleted) {
        UnifiedSessionCompletionHandler(
            puzzleType = "uniqueObject",
            sessionScore = totalScore,
            sessionStats = SessionStatistics(
                correctAnswers = correctAnswers,
                totalAnswers = totalAnswers,
                totalTimeSeconds = ((System.currentTimeMillis() - sessionStartTime) / 1000).toInt(),
                bestStreak = currentStreak,
                winRate = if (totalAnswers > 0) correctAnswers.toFloat() / totalAnswers else 0f,
                totalScore = totalScore, // Fixed: Use the accumulated total score
                averageTimePerPuzzle = ((System.currentTimeMillis() - sessionStartTime) / 1000).toInt(), // Fixed: Time for this puzzle session
                currentStreak = currentStreak, // Fixed: Use the current streak value
                individualTimes = listOf(((System.currentTimeMillis() - gameStartTime) / 1000).toInt()) // Fixed: List with current puzzle time
            ),
            currentDifficulty = currentDifficultyLevel
        ) { result ->
            // Stats only. Moving on happens once, from the feedback overlay (advanceOnce); advancing here as well
            // moved on before the result was shown and then completed the next puzzle a second time.
            sessionResult = result
        }
    }
}

@Composable
fun AdaptiveUniqueObjectTopBar(
    level: UserLevel,
    streakInfo: StreakInfo,
    timer: String,
    lives: Int,
    currentDifficulty: DifficultyManager.DifficultyLevel,
    onBack: () -> Unit,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        // Level and difficulty
        Column(horizontalAlignment = Alignment.Start) {
            Text(
                text = stringResource(R.string.stats_level_number, level.level),
                color = RvInk,
                fontSize = 14.sp
            )
            Text(
                text = rvDifficultyLabel(currentDifficulty.name).uppercase(),
                color = Color.Yellow,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold
            )
        }

        // Lives display with difficulty-based count
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            repeat(currentDifficulty.livesAllowed) { index ->
                Text(
                    text = if (index < lives) "❤️" else "🤍",
                    fontSize = 16.sp
                )
            }
        }

        // Timer with color coding
        Text(
            text = timer,
            color = if (timer.startsWith("0:") && timer.substring(2).toIntOrNull()?.let { it <= 10 } == true) {
                Color.Red
            } else if (timer.startsWith("0:") && timer.substring(2).toIntOrNull()?.let { it <= 30 } == true) {
                RvSun
            } else {
                RvInk
            },
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold
        )
    }
}

@Composable
fun AdaptiveObjectItem(
    uniqueObject: UniqueObject,
    shapeMappings: Map<String, String>,
    colorMappings: Map<String, String>,
    isSelected: Boolean,
    difficulty: DifficultyManager.DifficultyLevel,
    onClick: () -> Unit
) {
    val shape = shapeMappings[uniqueObject.shape.toString()] ?: "square"
    val colorName = colorMappings[uniqueObject.color.toString()] ?: "blue"
    val color = getColorFromName(colorName)

    // Adaptive object size: difficulty preference, shrunk to the cell the parent gives us.
    val preferredSize = when (difficulty.index) {
        0 -> 110.dp // Beginner - larger objects
        1 -> 100.dp // Easy
        2 -> 90.dp  // Medium
        3 -> 80.dp  // Hard
        4 -> 70.dp  // Expert - smaller objects
        else -> 100.dp
    }
    BoxWithConstraints(contentAlignment = Alignment.Center) {
    val objectSize = minOf(preferredSize, maxWidth - 4.dp, maxHeight - 4.dp).coerceAtLeast(32.dp)

    when (shape.lowercase()) {
        "circle" -> {
            Box(
                modifier = Modifier
                    .size(objectSize)
                    .background(color, CircleShape)
                    .border(
                        width = if (isSelected) 4.dp else 2.dp,
                        color = if (isSelected) RvViolet else RvInkSoft,
                        shape = CircleShape
                    )
                    .clickable { onClick() }
            )
        }
        "square" -> {
            Box(
                modifier = Modifier
                    .size(objectSize)
                    .background(color, RoundedCornerShape(8.dp))
                    .border(
                        width = if (isSelected) 4.dp else 2.dp,
                        color = if (isSelected) RvViolet else RvInkSoft,
                        shape = RoundedCornerShape(8.dp)
                    )
                    .clickable { onClick() }
            )
        }
        "triangle" -> {
            Box(
                modifier = Modifier
                    .size(objectSize)
                    .clickable { onClick() },
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(objectSize * 0.8f)
                        .background(
                            color,
                            RoundedCornerShape(topStart = 50.dp, topEnd = 8.dp, bottomStart = 8.dp, bottomEnd = 8.dp)
                        )
                        .border(
                            width = if (isSelected) 4.dp else 2.dp,
                            color = if (isSelected) RvViolet else RvInkSoft,
                            shape = RoundedCornerShape(topStart = 50.dp, topEnd = 8.dp, bottomStart = 8.dp, bottomEnd = 8.dp)
                        )
                )
            }
        }
        "diamond" -> {
            Box(
                modifier = Modifier
                    .size(objectSize)
                    .clickable { onClick() },
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(objectSize * 0.7f)
                        .background(color, RoundedCornerShape(8.dp))
                        .border(
                            width = if (isSelected) 4.dp else 2.dp,
                            color = if (isSelected) RvViolet else RvInkSoft,
                            shape = RoundedCornerShape(8.dp)
                        )
                        .graphicsLayer {
                            rotationZ = 45f
                        }
                )
            }
        }
        "hexagon" -> {
            Box(
                modifier = Modifier
                    .size(objectSize)
                    .background(color, RoundedCornerShape(16.dp))
                    .border(
                        width = if (isSelected) 4.dp else 2.dp,
                        color = if (isSelected) RvViolet else RvInkSoft,
                        shape = RoundedCornerShape(16.dp)
                    )
                    .clickable { onClick() }
            )
        }
        "star" -> {
            Box(
                modifier = Modifier
                    .size(objectSize)
                    .clickable { onClick() },
                contentAlignment = Alignment.Center
            ) {
                Text(
                    "⭐",
                    fontSize = (objectSize.value * 0.6f).sp,
                    modifier = Modifier
                        .background(
                            if (isSelected) RvViolet.copy(alpha = 0.25f) else Color.Transparent,
                            CircleShape
                        )
                        .padding(8.dp)
                )
            }
        }
        else -> {
            Box(
                modifier = Modifier
                    .size(objectSize)
                    .background(color, RoundedCornerShape(8.dp))
                    .border(
                        width = if (isSelected) 4.dp else 2.dp,
                        color = if (isSelected) RvViolet else RvInkSoft,
                        shape = RoundedCornerShape(8.dp)
                    )
                    .clickable { onClick() }
            )
        }
    }
    }
}

// Helper function to generate adaptive puzzle data
fun generateAdaptiveUniqueObjectPuzzle(difficulty: DifficultyManager.DifficultyLevel): UniqueObjectPuzzleData {
    val objectCount = when (difficulty.index) {
        0 -> 6   // Beginner
        1 -> 9   // Easy
        2 -> 12  // Medium
        3 -> 16  // Hard
        4 -> 20  // Expert
        else -> 9
    }

    val shapeRange = when (difficulty.index) {
        0 -> 3  // Basic shapes
        1 -> 4  // Add diamond
        2 -> 5  // Add hexagon
        3 -> 6  // Add star
        4 -> 6  // All shapes
        else -> 4
    }

    val colorRange = when (difficulty.index) {
        0 -> 3  // Basic colors
        1 -> 4  // Add green
        2 -> 6  // Add purple, orange
        3 -> 7  // Add pink
        4 -> 8  // All colors
        else -> 4
    }

    // Generate objects with one unique
    val objects = mutableListOf<UniqueObject>()
    val usedCombinations = mutableSetOf<String>()

    // First, create duplicate groups
    val duplicateGroupCount = (objectCount - 1) / 2
    var remainingObjects = objectCount - 1 // Reserve 1 for unique

    for (group in 1..duplicateGroupCount) {
        if (remainingObjects < 2) break

        val groupSize = if (group == duplicateGroupCount) remainingObjects else 2

        var obj: UniqueObject
        do {
            obj = UniqueObject(
                shape = Random.nextInt(shapeRange),
                color = Random.nextInt(colorRange)
            )
        } while (usedCombinations.contains("${obj.shape}-${obj.color}"))

        usedCombinations.add("${obj.shape}-${obj.color}")
        repeat(groupSize) { objects.add(obj) }
        remainingObjects -= groupSize
    }

    // Add the unique object
    var uniqueObj: UniqueObject
    do {
        uniqueObj = UniqueObject(
            shape = Random.nextInt(shapeRange),
            color = Random.nextInt(colorRange)
        )
    } while (usedCombinations.contains("${uniqueObj.shape}-${uniqueObj.color}"))

    objects.add(uniqueObj)
    objects.shuffle()

    // Create mappings
    val shapeMappings = mutableMapOf<String, String>()
    val shapeNames = listOf("circle", "square", "triangle", "diamond", "hexagon", "star")
    for (i in 0 until shapeRange) {
        shapeMappings[i.toString()] = shapeNames[i]
    }

    val colorMappings = mutableMapOf<String, String>()
    val colorNames = listOf("red", "blue", "yellow", "green", "purple", "orange", "pink", "cyan")
    for (i in 0 until colorRange) {
        colorMappings[i.toString()] = colorNames[i]
    }

    return UniqueObjectPuzzleData(
        objects = objects,
        totalObjects = objects.size,
        instruction = "Find the odd one out, and tap on it.",
        shapeMappings = shapeMappings,
        colorMappings = colorMappings,
        layout = ObjectLayout(
            rows = ceil(sqrt(objects.size.toDouble())).toInt(),
            cols = ceil(sqrt(objects.size.toDouble())).toInt(),
            totalCells = objects.size
        )
    )
}

// Helper function to check the answer
fun checkUniqueObjectAnswer(puzzleData: UniqueObjectPuzzleData, selectedIndex: Int): Boolean =
    uniqueObjectCorrectIndex(puzzleData.objects).let { it != null && it == selectedIndex }
