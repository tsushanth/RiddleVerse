package com.kreativekoala.riddleverse

import androidx.lifecycle.lifecycleScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.verticalScroll
import com.kreativekoala.riddleverse.ui.RvActivityTheme
import android.annotation.TargetApi
import androidx.annotation.StringRes
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Login
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowRight
import androidx.compose.material.icons.automirrored.filled.ArrowLeft
import androidx.compose.material.icons.automirrored.filled.Sort
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import okhttp3.*
import okio.IOException
import org.json.JSONObject
import com.google.gson.Gson
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.URLEncoder
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import com.kreativekoala.riddleverse.ui.theme.*
import com.kreativekoala.riddleverse.ui.theme.RiddleVerseTheme
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.navigation.NavHostController
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import androidx.navigation.compose.rememberNavController
import com.kreativekoala.riddleverse.QuizCategories.getAllAvailablePuzzleTypes
import java.util.TimeZone
import androidx.compose.foundation.layout.width
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.runtime.rememberCoroutineScope
import com.kreativekoala.riddleverse.QuizCategories.getSmartFallbackRecentPuzzles
import com.kreativekoala.riddleverse.QuizCategories.isPuzzleTypeNew
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch


enum class PuzzleSort(@StringRes val labelRes: Int) {
    NEWEST(R.string.newest),
    OLDEST(R.string.home_sort_oldest),
    MOST_PLAYED(R.string.most_played),
    HIGHEST_RATED(R.string.home_sort_highest_rated),
    ALPHABETICAL(R.string.home_sort_alphabetical)
}

enum class CustomPuzzleTab(@StringRes val labelRes: Int) {
    BROWSE(R.string.subtab_browse),
    YOUR_PUZZLES(R.string.subtab_your_puzzles),
    FEATURED(R.string.subtab_featured)
}

val dailyTopicColors = listOf(
    RvViolet, // Soft Purple-Blue
    RvMint, // Emerald Green
    RvCoral, // Salmon
    RvSky  // Sky Blue
)

// Tab Selection Enum
enum class TabSelection(
    @StringRes val labelRes: Int,
    val icon: ImageVector,
    val hasNewFeatures: Boolean = false
) {
    FOR_YOU(R.string.tab_for_you, Icons.Default.Star),
    CATEGORIES(R.string.tab_categories, Icons.Default.GridView),
    CREATE_GAME(R.string.tab_games, Icons.Default.SportsEsports),
    CUSTOM_PUZZLES(R.string.tab_puzzles, Icons.Default.Extension),
    SETTINGS(R.string.tab_settings, Icons.Default.Settings)
}

object RecentPuzzlesManager {
    private const val PREFS_NAME = "recent_puzzles"
    private const val KEY_RECENT_TYPES = "recent_types"
    private const val KEY_DAILY_QUICK_ACTIONS = "daily_quick_actions"
    private const val KEY_LAST_DAILY_UPDATE = "last_daily_update"
    private const val MAX_RECENT = 5

    fun getDailyQuickActions(context: Context): List<RecentPuzzleType> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val today = getCurrentDateString()
        val lastUpdate = prefs.getString(KEY_LAST_DAILY_UPDATE, "")

        return if (lastUpdate == today) {
            // Use cached daily actions
            val cachedTypes = prefs.getStringSet(KEY_DAILY_QUICK_ACTIONS, emptySet()) ?: emptySet()
            cachedTypes.map { RecentPuzzleType(it, 0) }
        } else {
            // Generate new daily actions based on yesterday's behavior
            val newDailyActions = generateDailyActions(context)
            prefs.edit()
                .putStringSet(KEY_DAILY_QUICK_ACTIONS, newDailyActions.map { it.puzzleType }.toSet())
                .putString(KEY_LAST_DAILY_UPDATE, today)
                .apply()
            newDailyActions
        }
    }

    private fun getCurrentDateString(): String {
        return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
    }

    private fun generateDailyActions(context: Context): List<RecentPuzzleType> {
        val recentPuzzles = getRecentPuzzleTypes(context)
        val fallback = getSmartFallbackRecentPuzzles()

        return if (recentPuzzles.size >= 3) {
            recentPuzzles.take(3)
        } else {
            (recentPuzzles + fallback.map { RecentPuzzleType(it, 0) }).take(3)
        }
    }



    fun addRecentPuzzle(context: Context, puzzleType: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val recent = getRecentPuzzleTypes(context).toMutableList()

        // Remove if exists to avoid duplicates
        recent.removeAll { it.puzzleType == puzzleType }

        // Add to front
        recent.add(0, RecentPuzzleType(puzzleType, System.currentTimeMillis()))

        // Keep only last 5
        val recentTypes = recent.take(MAX_RECENT).map { it.puzzleType }

        prefs.edit()
            .putStringSet(KEY_RECENT_TYPES, recentTypes.toSet())
            .apply()

        Log.d("RecentPuzzles", "ðŸ“± Added $puzzleType to recent puzzles: $recentTypes")
    }

    fun getRecentPuzzleTypes(context: Context): List<RecentPuzzleType> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val types = prefs.getStringSet(KEY_RECENT_TYPES, emptySet()) ?: emptySet()
        return types.map { RecentPuzzleType(it, 0) } // Simplified timestamp for now
    }
}

@Composable
fun HomeScreen(navController: NavHostController,
               handleDailyQuizSelected: (String) -> Unit) {
    var selectedTab by remember { mutableStateOf(TabSelection.FOR_YOU) }
    var gameCreationInitialTab by remember { mutableIntStateOf(1) }
    val gameGenerationVM: GameGenerationViewModel = androidx.lifecycle.viewmodel.compose.viewModel()

    // Simplified state - remove complex manager states
    var topics by remember { mutableStateOf<List<String>>(emptyList()) }
    var allQuizzes by remember { mutableStateOf(listOf<CustomPuzzle>()) }
    var yourQuizzes by remember { mutableStateOf(listOf<CustomPuzzle>()) }
    var featuredPuzzles by remember { mutableStateOf(listOf<CustomPuzzle>()) }
    var trendingPuzzles by remember { mutableStateOf(listOf<CustomPuzzle>()) }
    var isLoading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var currentOffset by remember { mutableStateOf(0) }
    var isLoadingMore by remember { mutableStateOf(false) }

    // Simplified puzzle groups state
    var puzzleGroups by remember { mutableStateOf<List<PuzzleGroup>>(emptyList()) }

    val context = LocalContext.current

    val handlePuzzleTypeSelected: (String) -> Unit = { puzzleType ->
        // Track as recent puzzle
        RecentPuzzlesManager.addRecentPuzzle(context, puzzleType)
        AnalyticsManager.getInstance()?.trackPuzzleEventToFirebase(
            eventName = "puzzle_start",
            puzzleType = puzzleType,
            additionalParams = mapOf(
                "source" to "for_you_tab",
                "context" to "featured_or_recent"
            )
        )

        // Navigate to puzzle
        val intent = Intent(context, StartPuzzleActivity::class.java).apply {
            putExtra("puzzleType", puzzleType)
            putExtra("title", PuzzleTypeNames.display(context, puzzleType))
        }
        context.startActivity(intent)
    }

    // Handler for random puzzle selection
    val handleRandomPuzzleSelected: () -> Unit = {
        val availablePuzzleTypes = getAllAvailablePuzzleTypes()
        val randomPuzzleType = availablePuzzleTypes.random()

        AnalyticsManager.getInstance()?.track(AnalyticsEvent("random_puzzle_selected", mapOf(
            "selected_puzzle_type" to randomPuzzleType,
            "source" to "for_you_quick_actions",
            "available_options" to availablePuzzleTypes.size
        )))
        AnalyticsManager.getInstance()?.trackPuzzleEventToFirebase(
            eventName = "puzzle_start",
            puzzleType = randomPuzzleType,
            additionalParams = mapOf(
                "source" to "random_challenge",
                "available_options" to availablePuzzleTypes.size
            )
        )

        handlePuzzleTypeSelected(randomPuzzleType)
    }

    LaunchedEffect(Unit) {
        // Simplified group loading
        try {
            val userId = FirebaseReady.email() ?: ""
            puzzleGroups = HardcodedPuzzleGroups.getAllGroups(context, userId)
            Log.d("HomeScreen", "Loaded ${puzzleGroups.size} puzzle groups")
        } catch (e: Exception) {
            Log.e("HomeScreen", "Failed to load puzzle groups", e)
        }
    }

    // Load custom puzzles data when component mounts
    LaunchedEffect(Unit) {
        isLoading = true

        try {
            fetchFeaturedPuzzles(
                limit = 5,
                onResult = { featured ->
                    featuredPuzzles = featured
                    Log.d("HomeScreen", "Featured puzzles loaded: ${featured.size} items")
                }
            )

            fetchEnhancedCustomPuzzles(
                context = context,
                userEmail = null,
                onResult = { newQuizzes ->
                    val uniqueQuizzes = newQuizzes.distinctBy { it.id }
                    allQuizzes = uniqueQuizzes
                    trendingPuzzles = uniqueQuizzes
                        .filter { it.playCount > 0 }
                        .sortedByDescending { it.playCount * it.averageRating }
                        .take(10)
                    Log.d("HomeScreen", "Enhanced puzzles loaded: ${uniqueQuizzes.size} unique items")
                }
            )

            fetchEnhancedCustomPuzzles(
                context = context,
                userEmail = FirebaseReady.displayName(),
                onResult = { newQuizzes ->
                    val uniqueQuizzes = newQuizzes.distinctBy { it.id }
                    yourQuizzes = uniqueQuizzes
                    Log.d("HomeScreen", "Your enhanced puzzles loaded: ${uniqueQuizzes.size} unique items")
                }
            )

        } catch (e: Exception) {
            Log.e("HomeScreen", "Failed to load initial data", e)
        } finally {
            isLoading = false
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
            .imePadding()
    ) {
        // Header with greeting and user info
        HeaderSection()

        // On a short viewport (phone in landscape, ~420 dp tall) the header, banners and bottom bar used to take the
        // whole screen and leave a ~70 dp sliver for the games. The promos are optional, so skip them there; they
        // come back in portrait.
        if (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp >= 480) {
            // Web/iOS promo banner (dismissable)
            WebPromoBanner()

            // Skippable intro, offered once as a dismissible card (never a gate)
            OnboardingOffer()

            // First-run, one-time "Switch to <language>?" suggestion (home-discovery)
            LanguageSuggestionChip()
        }

        // Main Content Area
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            when (selectedTab) {
                TabSelection.FOR_YOU -> ForYouTab(
                    onPuzzleTypeSelected = handlePuzzleTypeSelected,
                    onRefresh = {
                        Log.d("HomeScreen", "Manual refresh triggered")
                        // Refresh will be handled in ForYouTab itself
                    },
                    onNavigateToCreate = {
                        gameCreationInitialTab = 0
                        selectedTab = TabSelection.CREATE_GAME
                    }
                )
                TabSelection.CATEGORIES -> CategoriesTab(
                    topics = topics,
                    onCategorySelected = { category ->
                        val intent = Intent(context, StartPuzzleActivity::class.java).apply {
                            putExtra("puzzleType", category)
                            putExtra("title", PuzzleTypeNames.display(context, category))
                        }
                        context.startActivity(intent)
                    }
                )
                TabSelection.CREATE_GAME -> {
                    LaunchedEffect(Unit) { gameGenerationVM.isOnCreateTab = true }
                    androidx.compose.runtime.DisposableEffect(Unit) {
                        onDispose { gameGenerationVM.isOnCreateTab = false }
                    }
                    GameCreationScreen(context = context, generationVM = gameGenerationVM, initialTab = gameCreationInitialTab)
                }
                TabSelection.CUSTOM_PUZZLES -> EnhancedCustomPuzzlesTabWithSearch(
                    allPuzzles = allQuizzes,
                    yourPuzzles = yourQuizzes,
                    featuredPuzzles = featuredPuzzles,
                    trendingPuzzles = trendingPuzzles,
                    isLoading = isLoading,
                    isLoadingMore = isLoadingMore,
                    onCreatePuzzle = {
                        // Server-side AI generation is per account: guests get a "sign in to create" prompt.
                        val act = context as? android.app.Activity
                        if (act == null || GuestGate.requireAccount(act, GuestFeature.CREATE_PUZZLES)) {
                            context.startActivity(Intent(context, CreatePuzzleActivity::class.java))
                        }
                    },
                    onPuzzleSelected = { puzzle ->
                        val intent = Intent(context, StartPuzzleActivity::class.java).apply {
                            putExtra("puzzleType",  puzzle.format.lowercase())
                            putExtra("title", puzzle.name)
                            putExtra("customPuzzleId", puzzle.id)
                            putExtra("isCustomPuzzle", true)
                        }
                        context.startActivity(intent)
                    },
                    onLoadMore = { isYourPuzzles ->
                        if (!isLoadingMore) {
                            isLoadingMore = true
                            val currentList = if (isYourPuzzles) yourQuizzes else allQuizzes
                            currentOffset = currentList.size

                            fetchEnhancedCustomPuzzles(
                                context = context,
                                userEmail = if (isYourPuzzles) FirebaseReady.displayName() else null,
                                offset = currentOffset
                            ) { newPuzzles ->
                                if (newPuzzles.isNotEmpty()) {
                                    if (isYourPuzzles) {
                                        yourQuizzes = yourQuizzes + newPuzzles
                                    } else {
                                        allQuizzes = allQuizzes + newPuzzles
                                    }
                                }
                                isLoadingMore = false
                            }
                        }
                    },
                    onRefresh = {
                        isLoading = true

                        // Reset both lists
                        allQuizzes = emptyList()
                        yourQuizzes = emptyList()
                        featuredPuzzles = emptyList()
                        trendingPuzzles = emptyList()
                        currentOffset = 0

                        fetchEnhancedCustomPuzzles(
                            context = context,
                            userEmail = null,
                            onResult = { newQuizzes ->
                                val uniqueQuizzes = newQuizzes.distinctBy { it.id }
                                allQuizzes = uniqueQuizzes
                                trendingPuzzles = uniqueQuizzes
                                    .filter { it.playCount > 0 }
                                    .sortedByDescending { it.playCount * it.averageRating }
                                    .take(10)
                                Log.d("HomeScreen", "Enhanced puzzles refreshed: ${uniqueQuizzes.size} unique items")
                            }
                        )

                        // Fetch user's enhanced custom puzzles
                        fetchEnhancedCustomPuzzles(
                            context = context,
                            userEmail = FirebaseReady.displayName(),
                            onResult = { newQuizzes ->
                                val uniqueQuizzes = newQuizzes.distinctBy { it.id }
                                yourQuizzes = uniqueQuizzes
                                Log.d("HomeScreen", "Your enhanced puzzles refreshed: ${uniqueQuizzes.size} unique items")
                            }
                        )

                        // Refresh featured puzzles
                        fetchFeaturedPuzzles(
                            limit = 5,
                            onResult = { featured ->
                                featuredPuzzles = featured
                                isLoading = false
                            }
                        )
                    },
                    onViewLeaderboard = { puzzleId ->
                        Log.d("HomeScreen", "Opening leaderboard for puzzle: $puzzleId")

                        val userId = FirebaseReady.email()
                        fetchPuzzleLeaderboard(
                            puzzleId = puzzleId,
                            onResult = { leaderboard ->
                                if (leaderboard != null) {
                                    val intent = Intent(context, PuzzleLeaderboardActivity::class.java).apply {
                                        putExtra("puzzleId", puzzleId)
                                        putExtra("puzzleName", leaderboard.puzzleName ?: context.getString(R.string.cat_extra_custom))
                                        putExtra("puzzleCreator", leaderboard.puzzleCreator ?: context.getString(R.string.home_creator_unknown))
                                        putExtra("totalPlayers", leaderboard.totalPlayers)
                                        putExtra("userRank", leaderboard.userRank ?: 0)
                                        putExtra("userScore", leaderboard.userScore ?: 0)
                                        putExtra("isEmpty", leaderboard.isEmpty)

                                        if (leaderboard.statistics != null) {
                                            val gson = Gson()
                                            putExtra("statisticsJson", gson.toJson(leaderboard.statistics))
                                        }

                                        val gson = Gson()
                                        putExtra("topPlayersJson", gson.toJson(leaderboard.topPlayers))
                                        leaderboard.statistics?.let { stats ->
                                            putExtra("statisticsJson", gson.toJson(stats))
                                        }
                                    }
                                    context.startActivity(intent)
                                } else {
                                    Toast.makeText(
                                        context,
                                        context.getString(R.string.home_toast_leaderboard_failed),
                                        Toast.LENGTH_SHORT
                                    ).show()
                                }
                            }
                        )
                    }
                )
                TabSelection.SETTINGS -> SettingsTab(
                    onNavigateToLeaderboard = {
                        context.startActivity(Intent(context, LeaderboardActivity::class.java))
                    },
                    onNavigateToAchievements = {
                        context.startActivity(Intent(context, TierProgressDashboardActivity::class.java))
                    },
                    onSignOut = {
                        FirebaseReady.auth()?.signOut()
                        AuthFlag.set(context, false)
                        com.kreativekoala.riddleverse.auth.SupabaseAuth.clearSession(context)
                        GuestPrefs.clear(context) // signing out returns to the first-run screen, not a half-guest state
                        val intent = Intent(context, WelcomeActivity::class.java)
                        intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
                        context.startActivity(intent)
                    },
                    onSignIn = {
                        context.startActivity(Intent(context, AuthActivity::class.java).putExtra(EXTRA_FORCE_SHOW_AUTH, true))
                    },
                    onSignUp = {
                        context.startActivity(Intent(context, AuthActivity::class.java).putExtra(EXTRA_FORCE_SHOW_AUTH, true))
                    }
                )
            }
        }

        // Bottom Tab Bar (hidden while the keyboard is open so it cannot eat the space above the keyboard)
        val keyboardOpen = WindowInsets.ime.getBottom(LocalDensity.current) > 0
        if (!keyboardOpen) {
            BottomTabBar(
                selectedTab = selectedTab,
                onTabSelected = { selectedTab = it },
                isGenerating = gameGenerationVM.isGenerating
            )
        }
    }

    // Game generation completion banner (overlaid on top)
    if (gameGenerationVM.showCompletionBanner) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp)
        ) {
            GameCompletionBanner(
                onTap = {
                    gameGenerationVM.openCompletedGame()
                    selectedTab = TabSelection.CREATE_GAME
                },
                onDismiss = { gameGenerationVM.dismissBanner() }
            )
        }
    }

    // Show loading state
    if (isLoading) {
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator()
        }
    }

    // Show error message
    errorMessage?.let { message ->
        val errorToast = stringResource(R.string.home_toast_error, message)
        LaunchedEffect(message) {
            Toast.makeText(context, errorToast, Toast.LENGTH_LONG).show()
        }
    }
}



@Composable
fun ErrorGameScreen(
    error: String,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    gameName: String
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(
            Icons.Default.Error,
            contentDescription = stringResource(R.string.game_error),
            modifier = Modifier.size(64.dp),
            tint = RvError
        )

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = stringResource(R.string.game_error),
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold
        )

        Spacer(modifier = Modifier.height(8.dp))

        Text(
            text = error,
            fontSize = 14.sp,
            color = RvInkSoft,
            textAlign = TextAlign.Center
        )

        Spacer(modifier = Modifier.height(32.dp))

        Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            OutlinedButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
                Spacer(modifier = Modifier.width(8.dp))
                Text(stringResource(R.string.go_back))
            }

            Button(
                onClick = onRetry,
                colors = ButtonDefaults.buttonColors(
                    containerColor = RvSky
                )
            ) {
                Icon(Icons.Default.Refresh, contentDescription = stringResource(R.string.retry))
                Spacer(modifier = Modifier.width(8.dp))
                Text(stringResource(R.string.try_again))
            }
        }
    }
}

@Composable
fun HeaderSection() {
    val context = LocalContext.current

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(Icons.Default.Star, contentDescription = null, tint = RvInkSoft)

        Spacer(modifier = Modifier.width(12.dp))

        Column(modifier = Modifier.weight(1f)) {
            GreetingBasedOnTime()
            Text(
                text = FirebaseReady.displayName() ?: stringResource(R.string.home_guest),
                fontWeight = FontWeight.Bold,
                fontSize = 18.sp
            )
            UserScoreView()
        }

        // Language switch (home-discovery): was only reachable through Android system settings
        var showLanguagePicker by remember { mutableStateOf(false) }
        IconButton(onClick = { showLanguagePicker = true }) {
            Icon(
                imageVector = Icons.Default.Language,
                contentDescription = stringResource(R.string.language),
                tint = RvInkSoft,
                modifier = androidx.compose.ui.Modifier.size(26.dp)
            )
        }
        if (showLanguagePicker) LanguagePickerDialog { showLanguagePicker = false }

        IconButton(onClick = {
            context.startActivity(android.content.Intent(context, LeaderboardActivity::class.java))
        }) {
            Icon(
                imageVector = Icons.Default.Leaderboard,
                contentDescription = stringResource(R.string.leaderboard),
                tint = RvFlame,
                modifier = androidx.compose.ui.Modifier.size(26.dp)
            )
        }
    }
}

/** Display label for a stored Categories-tab filter value (the stored value itself is never changed). */
@StringRes
private fun homeFilterLabelRes(filter: String): Int = when (filter) {
    "All" -> R.string.home_filter_all
    "Ready" -> R.string.home_filter_ready
    "On Demand" -> R.string.home_filter_on_demand
    "Offline" -> R.string.home_filter_offline
    "Math" -> R.string.cat_math_title
    "English" -> R.string.language_english
    "Memory" -> R.string.cat_filter_memory
    "Visual" -> R.string.cat_filter_visual
    "Logic" -> R.string.cat_filter_logic
    "General" -> R.string.cat_label_general
    else -> R.string.home_filter_all
}

/** Label of a Categories-tab filter in the app language; the English filter names the language in the app's locale. */
@Composable
private fun homeFilterLabel(filter: String): String =
    if (filter == CatalogText.ENGLISH_FILTER) categoryFilterName(filter) else stringResource(homeFilterLabelRes(filter))

// Reactive CategoriesTab that shows puzzles immediately as data becomes available

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CategoriesTab(
    topics: List<String>,
    onCategorySelected: (String) -> Unit
) {
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()

    // Use only PuzzleQueueManager - simplified approach
    val puzzleQueueManager = remember { PuzzleQueueManager.getInstance(context) }

    // State for categories and availability
    var selectedFilter by remember { mutableStateOf("All") }
    var availablePuzzleTypes by remember { mutableStateOf<Set<String>>(emptySet()) }

    // Get all categories - always show them all
    val allCategories = QuizCategories.allCategories

    // Initialize with available puzzle types
    LaunchedEffect(Unit) {
        availablePuzzleTypes = puzzleQueueManager.getAvailablePuzzleTypes()

        // Listen for availability changes
        puzzleQueueManager.addAvailabilityListener { puzzleType, isAvailable ->
            if (isAvailable) {
                availablePuzzleTypes = availablePuzzleTypes + puzzleType
            } else {
                availablePuzzleTypes = availablePuzzleTypes - puzzleType
            }
        }
    }

    // Filter categories based on selected filter
    val filteredCategories = when (selectedFilter) {
        "All" -> allCategories
        "Ready" -> allCategories.filter { category ->
            availablePuzzleTypes.contains(category.category)
        }
        "On Demand" -> allCategories.filter { category ->
            !isOfflinePuzzleType(category.category) &&
                    !availablePuzzleTypes.contains(category.category)
        }
        "Offline" -> allCategories.filter { isOfflinePuzzleType(it.category) }
        else -> allCategories.filter { it.filterCategory == selectedFilter }
    }

    // Filter options with counts
    val filterOptions = listOf(
        "All" to allCategories.size,
        "Ready" to allCategories.count { category ->
            availablePuzzleTypes.contains(category.category)
        },
        "On Demand" to allCategories.count { category ->
            !isOfflinePuzzleType(category.category) &&
                    !availablePuzzleTypes.contains(category.category)
        },
        "Offline" to allCategories.count { isOfflinePuzzleType(it.category) },
        "Math" to allCategories.count { it.filterCategory == "Math" },
        "English" to allCategories.count { it.filterCategory == "English" },
        "Memory" to allCategories.count { it.filterCategory == "Memory" },
        "Visual" to allCategories.count { it.filterCategory == "Visual" },
        "Logic" to allCategories.count { it.filterCategory == "Logic" },
        "General" to allCategories.count { it.filterCategory == "General" }
    )

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp)
    ) {
        // Header
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                    com.kreativekoala.riddleverse.ui.AutoShrinkText(
                        text = stringResource(R.string.quiz_categories),
                        maxSize = 30.sp,
                        minSize = 20.sp,
                        maxLines = 2,
                        fontWeight = FontWeight.ExtraBold,
                        color = RvInk
                    )

                    val readyCount = allCategories.count { category ->
                        availablePuzzleTypes.contains(category.category)
                    }

                    Text(
                        text = stringResource(R.string.home_categories_ready_count, readyCount, allCategories.size),
                        fontSize = 14.sp,
                        color = if (readyCount > 0) RvSuccessEdge else RvSunEdge
                    )
                }

                // Status indicator
                Box(
                    modifier = Modifier
                        .background(
                            RvMint,
                            RoundedCornerShape(50)
                        )
                        .padding(horizontal = 8.dp, vertical = 4.dp)
                ) {
                    Text(
                        text = stringResource(R.string.home_all_shown_badge),
                        maxLines = 1,
                        softWrap = false,
                        color = RvOnTone,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }

        // Filter chips
        item {
            FlowRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                filterOptions.forEach { (filter, count) ->
                    val isSelected = selectedFilter == filter

                    FilterChip(
                        selected = isSelected,
                        onClick = { selectedFilter = filter },
                        label = {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                // Add icons for special filters
                                when (filter) {
                                    "Ready" -> Icon(
                                        imageVector = Icons.Default.PlayArrow,
                                        contentDescription = stringResource(R.string.home_filter_ready),
                                        modifier = Modifier.size(14.dp)
                                    )
                                    "On Demand" -> Icon(
                                        imageVector = Icons.Default.CloudDownload,
                                        contentDescription = stringResource(R.string.home_filter_on_demand),
                                        modifier = Modifier.size(14.dp)
                                    )
                                    "Offline" -> Icon(
                                        imageVector = Icons.Default.CloudOff,
                                        contentDescription = stringResource(R.string.home_filter_offline),
                                        modifier = Modifier.size(14.dp)
                                    )
                                }

                                Text(stringResource(R.string.home_filter_chip_count, homeFilterLabel(filter), count))
                            }
                        },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = when (filter) {
                                "Ready" -> RvMint
                                "On Demand" -> RvSky
                                "Offline" -> RvInkSoft
                                else -> MaterialTheme.colorScheme.primary
                            },
                            selectedLabelColor = RvOnTone
                        ),
                        shape = RoundedCornerShape(50)
                    )
                }
            }
        }

        // Section title
        item {
            Text(
                text = when (selectedFilter) {
                    "All" -> stringResource(R.string.home_section_all_categories)
                    "Ready" -> stringResource(R.string.home_section_ready_to_play)
                    "On Demand" -> stringResource(R.string.home_section_on_demand)
                    "Offline" -> stringResource(R.string.home_section_offline_categories)
                    else -> stringResource(R.string.home_section_filter_categories, homeFilterLabel(selectedFilter))
                },
                fontSize = 18.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(top = 8.dp, bottom = 8.dp)
            )
        }

        // Categories: rows of two in this page's own LazyColumn (one scroll; the old fixed 800dp grid scrolled inside the page and hid rows)
        if (filteredCategories.isEmpty()) {
            item {
                // Empty state
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 40.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        imageVector = Icons.Default.Category,
                        contentDescription = null,
                        modifier = Modifier.size(48.dp),
                        tint = RvInkSoft
                    )

                    Spacer(modifier = Modifier.height(16.dp))

                    Text(
                        text = stringResource(R.string.home_no_filter_categories, homeFilterLabel(selectedFilter)),
                        fontSize = 16.sp,
                        color = RvInkSoft,
                        textAlign = TextAlign.Center
                    )
                }
            }
        } else {
            items(filteredCategories.chunked(2)) { pair ->
                com.kreativekoala.riddleverse.ui.CappedFontScale(1.3f) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                        pair.forEach { category ->
                            Box(Modifier.weight(1f)) {
                                CategoryCard(
                                    category = category,
                                    isOffline = isOfflinePuzzleType(category.category),
                                    isReady = availablePuzzleTypes.contains(category.category),
                            onClick = {
                                // Always allow selection - PuzzleQueueManager will handle on-demand fetching
                                coroutineScope.launch {
                                    if (!availablePuzzleTypes.contains(category.category) &&
                                        !isOfflinePuzzleType(category.category)) {
                                        Log.d("CategoriesTab", "On-demand fetch triggered for ${category.category}")
                                        // PuzzleQueueManager will handle fetching in getNextPuzzleForPlay
                                    }
                                    onCategorySelected(category.category)
                                }
                            }
                                )
                            }
                        }
                        if (pair.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
fun CategoryCard(
    category: QuizCategory,
    isOffline: Boolean,
    isReady: Boolean,
    onClick: () -> Unit
) {
    val imageResource = getImageResourceForCategory(category.category)
    val isNewCategory = isPuzzleTypeNew(category.category)

    val cardColors = when {
        isReady -> listOf(RvMint, RvMint)
        isOffline -> listOf(RvSky, RvSky)
        else -> rvToneForCategory(category.filterCategory).let { listOf(it.fill, it.fill) }
    }

    Card(
        modifier = Modifier
            .fillMaxWidth()
            .height(180.dp)
            .clickable { onClick() },
        shape = RoundedCornerShape(24.dp),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
        border = androidx.compose.foundation.BorderStroke(2.dp, RvOutline),
        colors = CardDefaults.cardColors(containerColor = RvSurface)
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Image section (takes most of the space)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
            ) {
                // Background gradient/image
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            brush = Brush.linearGradient(cardColors),
                            shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp)
                        )
                ) {
                    // If we have an image, show it as background
                    if (imageResource != null) {
                        Image(
                            painter = painterResource(id = imageResource),
                            contentDescription = stringResource(R.string.home_category_game_preview_cd, category.titleText()),
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp)),
                            contentScale = ContentScale.Crop,
                            alpha = 1f
                        )
                    } else {
                        // Show placeholder content when no image
                        Box(
                            modifier = Modifier.fillMaxSize(),
                            contentAlignment = Alignment.Center
                        ) {
                            when (category.filterCategory) {
                                "Math" -> MathGamePlaceholder()
                                "Memory" -> MemoryGamePlaceholder()
                                "English" -> LanguageGamePlaceholder()
                                "Logic" -> LogicGamePlaceholder()
                                "Focus" -> FocusGamePlaceholder()
                                "Reaction" -> ReactionGamePlaceholder()
                                else -> GenericGamePlaceholder(category.icon)
                            }
                        }
                    }
                }

                // Top badges row
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top
                ) {
                    // Category icon (only show when no image and in top-left)
                    if (imageResource == null) {
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .background(
                                    RvOnTone.copy(alpha = 0.2f),
                                    CircleShape
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = category.icon,
                                contentDescription = null,
                                tint = RvOnTone,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    } else {
                        Spacer(modifier = Modifier.size(40.dp))
                    }

                    // Badges column
                    Column(
                        horizontalAlignment = Alignment.End,
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        // Status badge - prioritized at top
                        Box(
                            modifier = Modifier
                                .background(
                                    RvSurfaceRaised,
                                    RoundedCornerShape(50)
                                )
                                .padding(horizontal = 8.dp, vertical = 3.dp)
                        ) {
                            Text(
                                text = when {
                                    isReady -> if (isOffline) stringResource(R.string.home_filter_offline) else stringResource(R.string.home_filter_ready)
                                    isOffline -> stringResource(R.string.home_filter_offline)
                                    else -> stringResource(R.string.home_filter_on_demand)
                                }.uppercase(),
                                fontSize = 9.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = when {
                                    isReady -> RvMintEdge
                                    isOffline -> RvSkyEdge
                                    else -> RvViolet
                                }
                            )
                        }

                        // NEW badge for new categories
                        if (isNewCategory) {
                            Box(
                                modifier = Modifier
                                    .background(
                                        color = RvCoral,
                                        shape = RoundedCornerShape(50)
                                    )
                                    .padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Text(
                                    text = stringResource(R.string.home_badge_new_bang),
                                    color = RvOnTone,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }

            // Text section at the bottom (outside the image)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(RvSurface)
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = category.titleText(),
                    fontSize = 15.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = RvInk,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )

                Text(
                    text = when {
                        isReady && isOffline -> stringResource(R.string.home_card_works_offline)
                        isReady -> stringResource(R.string.home_card_ready_to_play)
                        isOffline -> stringResource(R.string.home_card_no_internet_needed)
                        else -> stringResource(R.string.home_card_loads_on_demand)
                    },
                    fontSize = 11.sp,
                    color = RvInkSoft,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    lineHeight = 13.sp
                )
            }
        }
    }
}

fun isOfflinePuzzleType(puzzleType: String): Boolean {
    // Define which puzzle types can work without internet connection
    // These are the specific offline puzzle types provided
    val offlinePuzzleTypes = setOf(
        "uniqueobject",
        "discounts",
        "division",
        "contextswitch",
        "mathcrossword",
        "symmetry",
        // --- grid puzzles (feat/puzzles-grid) ---
        "sudoku", "binarygrid", "cagemath", "signgrid",
        "trainrouting",
        "pinballdeflector",
        "memorypreviouspair",
        "memoryprevioussingle",
        "geography_countries",
        "geography_cities",
        "colortextmatching",
        "conversion",
        "triangledotmemory",
        "numbersequence",
        "dualcard",
        "mathestimation",
        "mathtipping",
        "percentages",
        "numbersum",
        "symbolswipe",
        "colormatching",
        "imagevortex",
        "memorysquares",
        "mathexpression",
        "purchasing",
        "subtraction",
        "mathcomparison"
    )

    // classic + word + spatial puzzles are fully local
    return offlinePuzzleTypes.contains(puzzleType) ||
        ClassicPuzzles.isClassic(puzzleType) ||
        WordPuzzleRegistry.isWordPuzzleType(puzzleType) ||
        SpatialPuzzles.isSpatial(puzzleType)
}

fun getImageResourceForCategory(categoryType: String): Int? {
    return when (categoryType) {
        "dualcard" -> R.drawable.dual_card_game
        "math" -> R.drawable.math_game
        "memorysquares" -> R.drawable.memory_squares_game
        "anagram" -> R.drawable.anagram_game
        "crossword" -> R.drawable.crossword_game
        "trivia" -> R.drawable.trivia_game
        "storyPuzzle" -> R.drawable.story_puzzle_game
        "antonyms" -> R.drawable.antonyms_game
        "synonyms" -> R.drawable.synonyms_game
        "memorystory" -> R.drawable.memory_story_game
        "memorysequencing" -> R.drawable.timeline_puzzle_game
        "memoryretention" -> R.drawable.listen_learn_game
        "pinballdeflector" -> R.drawable.pinball_physics_game
        "memoryprevioussingle" -> R.drawable.memory_match_game
        "average" -> R.drawable.average_game
        "division" -> R.drawable.division_game
        "mathestimation" -> R.drawable.estimation_game
        "uniqueobject" -> R.drawable.unique_object_game
        "numbersum" -> R.drawable.number_sum_game
        "colormatching" -> R.drawable.color_match_game
        "symbolswipe" -> R.drawable.symbol_swipe_game
        "imagevortex" -> R.drawable.image_vortex_game
        "mathtipping" -> R.drawable.tip_calculation_game
        "wordsearch" -> R.drawable.word_search_game
        "purchasing" -> R.drawable.purchasing_game
        "discounts" -> R.drawable.discounts_game
        "connotationwords" -> R.drawable.word_connotations_game
        "memorypreviouspair" -> R.drawable.memory_pairs_game
        "wordprefix" -> R.drawable.word_prefix_game
        "mathexpression" -> R.drawable.math_expression_game
        "mathcomparison" -> R.drawable.math_comparison_game
        "numbersequence" -> R.drawable.number_sequence_game
        "percentages" -> R.drawable.percentage_game
        "conversion" -> R.drawable.conversion_game
        "subtraction" -> R.drawable.subtraction_game
        "triangledotmemory" -> R.drawable.triangle_dots_game
        "colortextmatching" -> R.drawable.color_text_match_game
        "crypto" -> R.drawable.crypto_game
        "wordsnake" -> R.drawable.word_snake_game
        "geography_cities" -> R.drawable.geography_cities_game
        "geography_countries" -> R.drawable.geography_countries_game
        "find_object" -> R.drawable.find_object_game
        "musicidentification" -> R.drawable.music_identification
        "imagepuzzle" -> R.drawable.image_puzzle
        "symmetry" -> R.drawable.symmetry_game
        "mathcrossword" -> R.drawable.math_crossword
        else -> null // Will show placeholder
    }
}

@Composable
fun MathGamePlaceholder() {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = "2 + 3",
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold,
            color = RvOnTone
        )
        Text(
            text = "= ?",
            fontSize = 18.sp,
            fontWeight = FontWeight.Medium,
            color = RvOnTone.copy(alpha = 0.9f)
        )
    }
}

@Composable
fun MemoryGamePlaceholder() {
    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        modifier = Modifier.size(80.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
        horizontalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        items(9) { index ->
            Box(
                modifier = Modifier
                    .size(24.dp)
                    .background(
                        if (index % 3 == 0) RvOnTone else RvOnTone.copy(alpha = 0.3f),
                        RoundedCornerShape(4.dp)
                    )
            )
        }
    }
}

@Composable
fun LanguageGamePlaceholder() {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = "WORD",
            fontSize = 16.sp,
            fontWeight = FontWeight.Bold,
            color = RvOnTone,
            letterSpacing = 3.sp
        )
        Spacer(modifier = Modifier.height(8.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(3.dp)
        ) {
            repeat(4) {
                Box(
                    modifier = Modifier
                        .size(16.dp, 3.dp)
                        .background(RvOnTone, RoundedCornerShape(1.dp))
                )
            }
        }
    }
}

@Composable
fun LogicGamePlaceholder() {
    Column {
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(20.dp)
                    .background(RvOnTone, CircleShape)
            )
            Box(
                modifier = Modifier
                    .size(20.dp)
                    .background(RvOnTone.copy(alpha = 0.8f), RoundedCornerShape(4.dp))
            )
        }
        Spacer(modifier = Modifier.height(6.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(20.dp)
                    .background(RvOnTone.copy(alpha = 0.6f))
            ) {
                Icon(
                    imageVector = Icons.Default.Star,
                    contentDescription = null,
                    tint = RvOnTone,
                    modifier = Modifier.size(16.dp).align(Alignment.Center)
                )
            }
            Text(
                text = "?",
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                color = RvOnTone
            )
        }
    }
}

@Composable
fun FocusGamePlaceholder() {
    Box(
        contentAlignment = Alignment.Center
    ) {
        // Target circles
        repeat(3) { index ->
            Box(
                modifier = Modifier
                    .size((80 - index * 20).dp)
                    .background(
                        Color.Transparent,
                        CircleShape
                    )
                    .border(
                        width = 3.dp,
                        color = RvOnTone.copy(alpha = 1f - index * 0.3f),
                        shape = CircleShape
                    )
            )
        }
        // Center dot
        Box(
            modifier = Modifier
                .size(12.dp)
                .background(RvOnTone, CircleShape)
        )
    }
}

@Composable
fun ReactionGamePlaceholder() {
    Row(
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = Icons.AutoMirrored.Filled.ArrowLeft,
            contentDescription = null,
            tint = RvOnTone,
            modifier = Modifier.size(24.dp)
        )
        Icon(
            imageVector = Icons.Default.TouchApp,
            contentDescription = null,
            tint = RvOnTone.copy(alpha = 0.8f),
            modifier = Modifier.size(20.dp)
        )
        Icon(
            imageVector = Icons.AutoMirrored.Filled.ArrowRight,
            contentDescription = null,
            tint = RvOnTone,
            modifier = Modifier.size(24.dp)
        )
    }
}

@Composable
fun GenericGamePlaceholder(icon: ImageVector) {
    Icon(
        imageVector = icon,
        contentDescription = null,
        tint = RvOnTone,
        modifier = Modifier.size(40.dp)
    )
}

fun getGradientForCategory(filterCategory: String): Brush {
    // Flat fill (a "gradient" of one color) so existing callers keep working.
    val fill = rvToneForCategory(filterCategory).fill
    return Brush.linearGradient(colors = listOf(fill, fill))
}

@Composable
fun SubscriptionSection() {
    val subscriptionManager = SubscriptionManager.getInstance(LocalContext.current)
    var showUpgradeDialog by remember { mutableStateOf(false) }
    var showCustomerCenter by remember { mutableStateOf(false) }

    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = if (subscriptionManager.hasActiveSubscription()) RvSurface else RvSurfaceRaised
        ),
        border = androidx.compose.foundation.BorderStroke(2.dp, RvOutline),
        shape = RoundedCornerShape(20.dp)
    ) {
        Column(
            modifier = Modifier.padding(16.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = if (subscriptionManager.hasActiveSubscription()) {
                            Icons.Default.Star
                        } else {
                            Icons.Default.StarBorder
                        },
                        contentDescription = stringResource(R.string.subscription),
                        tint = if (subscriptionManager.hasActiveSubscription()) {
                            RvSun
                        } else {
                            RvInkSoft
                        },
                        modifier = Modifier.size(24.dp)
                    )

                    Spacer(modifier = Modifier.width(12.dp))

                    Column {
                        Text(
                            text = stringResource(R.string.subscription),
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            color = RvInk
                        )

                        Text(
                            text = stringResource(
                                when (subscriptionManager.currentTier) {
                                    SubscriptionTier.FREE -> R.string.home_tier_free
                                    SubscriptionTier.PREMIUM -> R.string.home_tier_premium_monthly
                                    SubscriptionTier.PREMIUM_YEARLY -> R.string.home_tier_premium_yearly
                                }
                            ),
                            fontSize = 14.sp,
                            color = if (subscriptionManager.hasActiveSubscription()) {
                                RvSunEdge
                            } else {
                                RvInkSoft
                            }
                        )
                    }
                }

                // Action button
                when (subscriptionManager.currentTier) {
                    SubscriptionTier.FREE -> {
                        Button(
                            onClick = { showUpgradeDialog = true },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = RvSuccess
                            ),
                            shape = RoundedCornerShape(20.dp)
                        ) {
                            Text(stringResource(R.string.upgrade), fontSize = 12.sp)
                        }
                    }
                    else -> {
                        OutlinedButton(
                            onClick = { showCustomerCenter = true },
                            colors = ButtonDefaults.outlinedButtonColors(
                                contentColor = RvSun
                            ),
                            border = ButtonDefaults.outlinedButtonBorder.copy(
                                brush = Brush.linearGradient(listOf(RvSun, RvSun))
                            ),
                            shape = RoundedCornerShape(20.dp)
                        ) {
                            Text(stringResource(R.string.manage), fontSize = 12.sp)
                        }
                    }
                }
            }

            // Show benefits/usage for current tier
            if (subscriptionManager.hasActiveSubscription()) {
                Spacer(modifier = Modifier.height(12.dp))

                // Premium benefits indicator
                Row(
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Default.CheckCircle,
                        contentDescription = null,
                        tint = RvSuccess,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = when (subscriptionManager.currentTier) {
                            SubscriptionTier.PREMIUM, SubscriptionTier.PREMIUM_YEARLY -> stringResource(R.string.home_premium_benefits)
                            else -> ""
                        },
                        fontSize = 12.sp,
                        color = Color.LightGray
                    )
                }
            } else {
                Spacer(modifier = Modifier.height(12.dp))

                // Free tier limitations
                Row(
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Default.Info,
                        contentDescription = null,
                        tint = RvInkSoft,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = stringResource(R.string.home_free_limits),
                        fontSize = 12.sp,
                        color = RvInkSoft
                    )
                }
            }
        }
    }

    // Upgrade dialog
    if (showUpgradeDialog) {
        SubscriptionUpgradeDialog(
            onDismiss = { showUpgradeDialog = false },
            onUpgrade = { tier ->
                showUpgradeDialog = false
                // Handle successful upgrade
            }
        )
    }

    // Customer Center (subscription management, cancel deflection, win-back)
    if (showCustomerCenter) {
        CustomerCenterDialog(
            onDismiss = { showCustomerCenter = false }
        )
    }
}

@Composable
fun SettingsTab(
    onNavigateToLeaderboard: () -> Unit,
    onNavigateToAchievements: () -> Unit,
    onSignOut: () -> Unit,
    onSignIn: () -> Unit,
    onSignUp: () -> Unit
) {
    // Anonymous / identity-less users count as guests (Guest label + sign-in button), not as signed in.
    // Supabase-fallback and custom-token (sb_...) accounts count as signed in too: see FirebaseReady.account().
    val isSignedIn = remember { mutableStateOf(FirebaseReady.account().signedIn) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp)
    ) {
        Text(
            text = stringResource(R.string.tab_settings),
            fontSize = 28.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(bottom = 20.dp)
        )

        LazyColumn(
            verticalArrangement = Arrangement.spacedBy(20.dp)
        ) {
            item {
                ProfileSection(onSignIn = onSignIn)
            }

            if (isSignedIn.value) {
                item {
                    CreatorEarningsSection()
                }
            }

            item {
                SubscriptionSection()
            }

            item {
                CoinPurchaseSection()
            }

            // Progress & Stats section using new architecture
            item {
                ProgressStatsSection()
            }

            item {
                DailyPuzzleSettingsSection()
            }

            item {
                AppFeaturesSection(
                    onNavigateToLeaderboard = onNavigateToLeaderboard,
                    onNavigateToAchievements = onNavigateToAchievements
                )
            }

            item {
                LanguageSettingsSection()
            }

            item {
                RatingSection()
            }

            item {
                AccountSection(
                    isSignedIn = isSignedIn.value,
                    onSignOut = onSignOut,
                    onSignIn = onSignIn,
                    onSignUp = onSignUp
                )
            }
        }
    }
}

@Composable
fun RatingSection() {
    val context = LocalContext.current
    var showFeedbackDialog by remember { mutableStateOf(false) }
    val couldNotOpenPlayText = stringResource(R.string.home_toast_cannot_open_play)
    val feedbackThanksText = stringResource(R.string.home_toast_feedback_thanks)

    SettingsSection(title = stringResource(R.string.home_support_feedback_title)) {
        Column {
            SettingsRow(
                icon = Icons.Default.Star,
                title = stringResource(R.string.home_rate_app_title),
                subtitle = stringResource(R.string.home_rate_app_subtitle),
                onClick = {
                    if (!PlayListing.open(context)) {
                        Toast.makeText(context, couldNotOpenPlayText, Toast.LENGTH_SHORT).show()
                    }
                }
            )

            HorizontalDivider(modifier = Modifier.padding(start = 50.dp))

            SettingsRow(
                icon = Icons.Default.BugReport,
                title = stringResource(R.string.home_send_feedback_title),
                subtitle = stringResource(R.string.home_send_feedback_subtitle),
                onClick = {
                    showFeedbackDialog = true
                }
            )

            // ADD: Contact support option
            HorizontalDivider(modifier = Modifier.padding(start = 50.dp))

            SettingsRow(
                icon = Icons.Default.ContactSupport,
                title = stringResource(R.string.home_contact_support_title),
                subtitle = stringResource(R.string.home_contact_support_subtitle),
                onClick = {
                    openFeedbackEmail(context)
                }
            )
        }
    }

    // Show feedback dialog when triggered from settings
    if (showFeedbackDialog) {
        FeedbackDialog(
            isPositive = false,
            onDismiss = {
                showFeedbackDialog = false
            },
            onSubmitted = {
                showFeedbackDialog = false
                Toast.makeText(context, feedbackThanksText, Toast.LENGTH_SHORT).show()
            }
        )
    }
}

@Composable
fun ProgressStatsSection() {
    val context = LocalContext.current

    // Initialize your new architecture components
    val userStatsManager = remember { UserStatsManager.getInstance(context) }
    val progressionEngine = remember { ProgressionEngine(context, userStatsManager) }
    val dashboardDataProvider = remember { DashboardDataProvider(context, userStatsManager, progressionEngine) }

    var dashboardData by remember { mutableStateOf<DashboardData?>(null) }
    var isLoading by remember { mutableStateOf(true) }

    // Load dashboard data
    LaunchedEffect(Unit) {
        try {
            dashboardData = dashboardDataProvider.getDashboardData()
        } catch (e: Exception) {
            Log.e("ProgressStats", "Failed to load dashboard data", e)
        } finally {
            isLoading = false
        }
    }

    SettingsSection(title = stringResource(R.string.home_progress_stats_title)) {
        if (isLoading) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(100.dp),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(modifier = Modifier.size(24.dp))
            }
        } else {
            dashboardData?.let { data ->
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    // Level and XP
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text(
                                text = stringResource(R.string.home_level_number, data.levelInfo.level),
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp
                            )
                            Text(
                                text = stringResource(R.string.home_xp_amount, data.globalStats.totalXP),
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }

                        LevelProgressBar(
                            level = data.levelInfo,
                            modifier = Modifier.width(120.dp),
                            compact = true,
                            showLabel = false
                        )
                    }

                    HorizontalDivider()

                    // Current tier
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = stringResource(R.string.current_tier),
                            fontWeight = FontWeight.Medium
                        )
                        Text(
                            text = stringResource(data.tierInfo.currentTierRes),
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Bold
                        )
                    }

                    // Streaks
                    if (data.streakInfo.currentQuestionStreak > 0 || data.streakInfo.currentDailyStreak > 0) {
                        HorizontalDivider()

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = stringResource(R.string.active_streaks),
                                fontWeight = FontWeight.Medium
                            )

                            EnhancedStreakDisplay(
                                streakInfo = data.streakInfo,
                                showBonusInfo = false
                            )
                        }
                    }

                    // Quick stats
                    HorizontalDivider()

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = "${data.globalStats.totalGamesPlayed}",
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp
                            )
                            Text(
                                text = stringResource(R.string.tab_puzzles),
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }

                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = stringResource(R.string.home_hours_short, data.globalStats.totalTimeHours.toInt()),
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp
                            )
                            Text(
                                text = stringResource(R.string.time_label),
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }

                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = "${data.achievements.count { it.isUnlocked }}",
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp
                            )
                            Text(
                                text = stringResource(R.string.badges),
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            } ?: run {
                // Fallback UI if dashboard data fails to load
                Column(
                    modifier = Modifier.padding(16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        imageVector = Icons.Default.Error,
                        contentDescription = stringResource(R.string.common_error),
                        tint = MaterialTheme.colorScheme.error,
                        modifier = Modifier.size(32.dp)
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = stringResource(R.string.unable_to_load_progress),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center
                    )
                }
            }
        }
    }
}

@Composable
fun ProfileSection(onSignIn: () -> Unit = {}) {
    // FirebaseReady.account(): the Firebase user, or the Supabase-fallback account, with email / name filled in for
    // custom-token users (sb_...) whose FirebaseUser has neither. Fixes "Sign In" showing for a signed-in email account.
    val account = FirebaseReady.account()
    val guest = !account.signedIn
    SettingsSection(title = stringResource(R.string.home_profile_title)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .then(if (guest) Modifier.clickable(onClickLabel = stringResource(R.string.common_sign_in_or_create)) { onSignIn() } else Modifier)
                .padding(16.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = Icons.Default.AccountCircle,
                contentDescription = stringResource(R.string.home_profile_title),
                modifier = Modifier.size(40.dp),
                tint = MaterialTheme.colorScheme.primary
            )

            Spacer(modifier = Modifier.width(12.dp))

            Column(modifier = Modifier.weight(1f)) {
                if (guest) {
                    // Guest: say so, and give a visible way into email sign-in / sign-up (AuthActivity)
                    Text(
                        text = stringResource(R.string.home_guest),
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 16.sp
                    )
                    TextButton(
                        onClick = onSignIn,
                        contentPadding = PaddingValues(horizontal = 0.dp, vertical = 4.dp),
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        Text(stringResource(R.string.common_sign_in_or_create), fontSize = 14.sp)
                    }
                } else {
                    account.name?.let {
                        Text(
                            text = it,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 16.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    account.email?.let {
                        Text(
                            text = it,
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
        if (!guest) LeaderboardNameField()
    }
}

@Composable
fun CreatorEarningsSection() {
    val coinManager = CoinManager.shared

    LaunchedEffect(Unit) {
        coinManager.fetchCreatorEarnings()
    }

    if (coinManager.isLoadingEarnings) {
        SettingsSection(title = stringResource(R.string.home_creator_earnings_title)) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(24.dp),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(modifier = Modifier.size(24.dp))
            }
        }
        return
    }

    val earnings = coinManager.creatorEarnings ?: return

    SettingsSection(title = stringResource(R.string.home_creator_earnings_title)) {
        Column(modifier = Modifier.padding(16.dp)) {
            if (earnings.totalCoinsEarned == 0) {
                // Teaser card
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(
                        imageVector = Icons.Default.Star,
                        contentDescription = null,
                        tint = RvSun,
                        modifier = Modifier.size(32.dp)
                    )
                    Spacer(modifier = Modifier.width(12.dp))
                    Column {
                        Text(
                            text = stringResource(R.string.create_share_games),
                            fontWeight = FontWeight.Medium,
                            fontSize = 14.sp
                        )
                    }
                }
            } else {
                // Summary row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column {
                        Text(
                            text = "${earnings.totalCoinsEarned}",
                            fontWeight = FontWeight.Bold,
                            fontSize = 24.sp,
                            color = RvSuccessEdge
                        )
                        Text(
                            text = stringResource(R.string.coins_earned),
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = "${earnings.totalPlaysMonetized}",
                            fontWeight = FontWeight.Bold,
                            fontSize = 24.sp
                        )
                        Text(
                            text = stringResource(R.string.plays_monetized),
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }

                if (earnings.gameBreakdown.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(16.dp))
                    HorizontalDivider()
                    Spacer(modifier = Modifier.height(12.dp))

                    Text(
                        text = stringResource(R.string.per_game),
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp,
                        modifier = Modifier.padding(bottom = 8.dp)
                    )

                    earnings.gameBreakdown.take(5).forEach { game ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = game.gameTitle,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                            Spacer(modifier = Modifier.width(12.dp))
                            Text(
                                text = stringResource(R.string.home_coins_amount, game.totalCoinsEarned),
                                fontSize = 13.sp,
                                color = RvSuccessEdge,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }
                }

                // Cash Out button
                var showPayoutDialog by remember { mutableStateOf(false) }

                Spacer(modifier = Modifier.height(16.dp))
                HorizontalDivider()
                Spacer(modifier = Modifier.height(12.dp))

                Button(
                    onClick = {
                        coinManager.checkPayoutEligibility()
                        coinManager.fetchPayoutHistory()
                        showPayoutDialog = true
                    },
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = RvSuccess),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Text(stringResource(R.string.cash_out_earnings), fontWeight = FontWeight.SemiBold)
                }

                if (showPayoutDialog) {
                    PayoutDialog(onDismiss = { showPayoutDialog = false })
                }
            }
        }
    }
}

@Composable
fun PayoutDialog(onDismiss: () -> Unit) {
    val coinManager = CoinManager.shared
    val context = LocalContext.current
    val eligibility = coinManager.payoutEligibility

    Dialog(onDismissRequest = onDismiss) {
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .padding(8.dp),
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = RvSurfaceRaised),
            border = androidx.compose.foundation.BorderStroke(2.dp, RvOutline),
            elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
        ) {
            Column(
                modifier = Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                // Header
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = stringResource(R.string.cash_out),
                        fontWeight = FontWeight.Bold,
                        fontSize = 20.sp
                    )
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = stringResource(R.string.close))
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                if (coinManager.isLoadingPayout || eligibility == null) {
                    // Loading
                    CircularProgressIndicator(modifier = Modifier.size(32.dp))
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(stringResource(R.string.checking_eligibility), fontSize = 13.sp, color = RvInkSoft)
                } else if (!eligibility.stripeConnected) {
                    // Not connected to Stripe
                    Icon(
                        imageVector = Icons.Default.AccountBalance,
                        contentDescription = null,
                        tint = RvViolet,
                        modifier = Modifier.size(48.dp)
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = stringResource(R.string.connect_stripe_to_receive),
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 16.sp,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = stringResource(R.string.home_payout_setup_stripe_body),
                        fontSize = 13.sp,
                        color = RvInkSoft,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                    Button(
                        onClick = {
                            coinManager.connectStripe { url ->
                                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                context.startActivity(intent)
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = RvViolet),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text(stringResource(R.string.connect_stripe_account), fontWeight = FontWeight.SemiBold)
                    }
                } else if (!eligibility.stripePayoutsEnabled) {
                    // Stripe connected but onboarding incomplete
                    Icon(
                        imageVector = Icons.Default.Warning,
                        contentDescription = null,
                        tint = RvWarning,
                        modifier = Modifier.size(48.dp)
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = stringResource(R.string.complete_stripe_setup),
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 16.sp
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = stringResource(R.string.home_payout_setup_incomplete_body),
                        fontSize = 13.sp,
                        color = RvInkSoft,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                    Button(
                        onClick = {
                            coinManager.connectStripe { url ->
                                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                context.startActivity(intent)
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = RvWarning),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text(stringResource(R.string.continue_setup), fontWeight = FontWeight.SemiBold)
                    }
                } else if (eligibility.earnedBalance < eligibility.minThreshold) {
                    // Below threshold
                    val needed = eligibility.minThreshold - eligibility.earnedBalance
                    Text(
                        text = "${eligibility.earnedBalance}",
                        fontWeight = FontWeight.Bold,
                        fontSize = 32.sp,
                        color = RvSuccessEdge
                    )
                    Text(
                        text = stringResource(R.string.home_payout_coins_available),
                        fontSize = 13.sp,
                        color = RvInkSoft
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                    Text(
                        text = stringResource(R.string.home_payout_need_more, needed, eligibility.minThreshold),
                        fontSize = 14.sp,
                        textAlign = TextAlign.Center,
                        color = RvInkSoft
                    )
                } else {
                    // Eligible — show payout form
                    val coinsToPayOut = eligibility.earnedBalance
                    val usdAmount = String.format("%.2f", coinsToPayOut * eligibility.conversionRate)

                    Text(
                        text = "$coinsToPayOut",
                        fontWeight = FontWeight.Bold,
                        fontSize = 32.sp,
                        color = RvSuccessEdge
                    )
                    Text(
                        text = stringResource(R.string.home_payout_coins_available),
                        fontSize = 13.sp,
                        color = RvInkSoft
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = stringResource(R.string.home_payout_usd_total, usdAmount),
                        fontWeight = FontWeight.Bold,
                        fontSize = 20.sp
                    )
                    Text(
                        text = stringResource(R.string.home_payout_rate_per_coin, eligibility.conversionRate.toString()),
                        fontSize = 12.sp,
                        color = RvInkSoft
                    )
                    Spacer(modifier = Modifier.height(16.dp))

                    Button(
                        onClick = {
                            coinManager.requestPayout(coinsToPayOut) { success, error ->
                                if (success) {
                                    coinManager.fetchCreatorEarnings()
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                        enabled = !coinManager.isLoadingPayout,
                        colors = ButtonDefaults.buttonColors(containerColor = RvSuccess),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        if (coinManager.isLoadingPayout) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(20.dp),
                                color = RvOnTone,
                                strokeWidth = 2.dp
                            )
                        } else {
                            Text(stringResource(R.string.request_payout), fontWeight = FontWeight.SemiBold)
                        }
                    }
                }

                // Payout message
                coinManager.payoutMessage?.let { msg ->
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = msg.asString(),
                        fontSize = 13.sp,
                        color = if (coinManager.payoutMessageIsError)
                            RvError else RvSuccessEdge,
                        textAlign = TextAlign.Center
                    )
                }

                // Payout history
                if (coinManager.payoutHistory.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(16.dp))
                    HorizontalDivider()
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = stringResource(R.string.payout_history),
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 8.dp)
                    )

                    coinManager.payoutHistory.take(5).forEach { payout ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = stringResource(R.string.home_coins_amount, payout.coinsAmount),
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium
                                )
                                Text(
                                    text = stringResource(R.string.home_usd_amount, String.format("%.2f", payout.usdAmount)),
                                    fontSize = 12.sp,
                                    color = RvInkSoft
                                )
                            }
                            val statusColor = when (payout.status) {
                                "completed" -> RvSuccessEdge
                                "pending", "processing" -> RvSunEdge
                                "failed" -> RvError
                                else -> RvInkSoft
                            }
                            Text(
                                text = when (payout.status) {
                                    "completed" -> stringResource(R.string.completed)
                                    "pending" -> stringResource(R.string.home_payout_status_pending)
                                    "processing" -> stringResource(R.string.home_payout_status_processing)
                                    "failed" -> stringResource(R.string.home_payout_status_failed)
                                    else -> payout.status.replaceFirstChar { it.uppercase() }
                                },
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = statusColor
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun AppFeaturesSection(
    onNavigateToLeaderboard: () -> Unit,
    onNavigateToAchievements: () -> Unit
) {
    SettingsSection(title = stringResource(R.string.home_app_features_title)) {
        Column {
            SettingsRow(
                icon = Icons.Default.Iron,
                title = stringResource(R.string.leaderboard),
                subtitle = stringResource(R.string.home_leaderboard_row_subtitle),
                onClick = onNavigateToLeaderboard
            )

            HorizontalDivider(modifier = Modifier.padding(start = 50.dp))

            SettingsRow(
                icon = Icons.Default.EmojiEvents,
                title = stringResource(R.string.home_achievements_row_title),
                subtitle = stringResource(R.string.home_achievements_row_subtitle),
                onClick = onNavigateToAchievements
            )

            val appContext = LocalContext.current
            HorizontalDivider(modifier = Modifier.padding(start = 50.dp))

            SettingsRow(
                icon = Icons.AutoMirrored.Filled.Send,
                title = stringResource(R.string.tg_settings_title),
                subtitle = stringResource(R.string.tg_settings_subtitle),
                onClick = { TelegramPromo.open(appContext, null, "settings") }
            )

            HorizontalDivider(modifier = Modifier.padding(start = 50.dp))

            SettingsRow(
                icon = Icons.Default.Tag,
                title = stringResource(R.string.tg_connect_title),
                subtitle = stringResource(R.string.tg_connect_subtitle),
                onClick = { TelegramPromo.open(appContext, "link", "settings_link") }
            )

            HorizontalDivider(modifier = Modifier.padding(start = 50.dp))

            // Opens "What is not working for you?" (lifecycle/SettingsFeedback.kt); answers go to our server.
            SettingsRow(
                icon = Icons.Default.Feedback,
                title = stringResource(R.string.rv_fb_row_title),
                onClick = { com.kreativekoala.riddleverse.lifecycle.FeedbackSignals.onSettingsRow(appContext) }
            )
        }
    }
}

@Composable
fun AccountSection(
    isSignedIn: Boolean,
    onSignOut: () -> Unit,
    onSignIn: () -> Unit,
    onSignUp: () -> Unit
) {
    SettingsSection(title = stringResource(R.string.home_account_title)) {
        if (isSignedIn) {
            SettingsRow(
                icon = Icons.AutoMirrored.Filled.Logout,
                title = stringResource(R.string.home_sign_out),
                iconTint = RvError,
                titleColor = RvError,
                onClick = onSignOut
            )
        } else {
            Column {
                SettingsRow(
                    icon = Icons.AutoMirrored.Filled.Login,
                    title = stringResource(R.string.home_sign_in),
                    onClick = onSignIn
                )

                HorizontalDivider(modifier = Modifier.padding(start = 50.dp))

                SettingsRow(
                    icon = Icons.Default.PersonAdd,
                    title = stringResource(R.string.home_create_account),
                    onClick = onSignUp
                )
            }
        }
    }
}

@Composable
fun SettingsSection(
    title: String,
    content: @Composable () -> Unit
) {
    Column {
        Text(
            text = title,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 18.sp,
            color = RvInk,
            modifier = Modifier.padding(bottom = 12.dp)
        )

        Card(
            modifier = Modifier.fillMaxWidth(),
            elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
            colors = CardDefaults.cardColors(containerColor = RvSurfaceRaised),
            border = androidx.compose.foundation.BorderStroke(2.dp, RvOutline),
            shape = RoundedCornerShape(20.dp)
        ) {
            content()
        }
    }
}

@Composable
fun SettingsRow(
    icon: ImageVector,
    title: String,
    subtitle: String? = null,
    iconTint: Color = RvViolet,
    titleColor: Color = RvInk,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = icon,
            contentDescription = title,
            modifier = Modifier.size(24.dp),
            tint = iconTint
        )

        Spacer(modifier = Modifier.width(16.dp))

        Column(
            modifier = Modifier.weight(1f)
        ) {
            Text(
                text = title,
                fontWeight = FontWeight.Medium,
                color = titleColor
            )

            subtitle?.let {
                Text(
                    text = it,
                    fontSize = 12.sp,
                    color = RvInkSoft
                )
            }
        }

        Icon(
            imageVector = Icons.Default.ChevronRight,
            contentDescription = stringResource(R.string.home_navigate_cd),
            tint = RvInkSoft
        )
    }
}

@Composable
fun GameCompletionBanner(
    onTap: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        modifier = modifier
            .fillMaxWidth()
            .clickable(onClick = onTap),
        colors = CardDefaults.cardColors(containerColor = RvSurface),
        border = androidx.compose.foundation.BorderStroke(2.dp, RvOutline),
        shape = RoundedCornerShape(20.dp),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = Icons.Default.CheckCircle,
                contentDescription = null,
                tint = RvSuccess,
                modifier = Modifier.size(28.dp)
            )
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.game_ready),
                    fontWeight = FontWeight.ExtraBold,
                    color = RvInk,
                    fontSize = 14.sp
                )
                Text(
                    text = stringResource(R.string.home_game_ready_banner_hint),
                    color = RvInkSoft,
                    fontSize = 12.sp
                )
            }
            IconButton(onClick = onDismiss) {
                Icon(
                    Icons.Default.Close,
                    contentDescription = stringResource(R.string.close),
                    tint = RvInkSoft,
                    modifier = Modifier.size(16.dp)
                )
            }
        }
    }
}

@Composable
fun BottomTabBar(
    selectedTab: TabSelection,
    onTabSelected: (TabSelection) -> Unit,
    isGenerating: Boolean = false
) {
    com.kreativekoala.riddleverse.ui.CappedFontScale(1.0f) { // fixed-height bar: labels stay 11sp and shrink to fit instead of growing / truncating
    Column(modifier = Modifier.fillMaxWidth().background(RvCanvas)) {
        Box(modifier = Modifier.fillMaxWidth().height(2.dp).background(RvOutline))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(vertical = 8.dp)
        ) {
            TabSelection.values().forEach { tab ->
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .padding(horizontal = 4.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(if (selectedTab == tab) RvSurface else Color.Transparent)
                        .clickable { onTabSelected(tab) }
                        .padding(horizontal = 2.dp, vertical = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    // Icon with new indicator
                    Box {
                        Icon(
                            imageVector = tab.icon,
                            contentDescription = stringResource(tab.labelRes),
                            modifier = Modifier.size(24.dp),
                            tint = if (selectedTab == tab) {
                                RvViolet
                            } else {
                                RvInkSoft
                            }
                        )

                        // Small red dot indicator
                        if (tab.hasNewFeatures) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .background(
                                        color = RvCoral,
                                        shape = CircleShape
                                    )
                                    .align(Alignment.TopEnd)
                                    .offset(x = 2.dp, y = (-2).dp)
                            )
                        }

                        // Orange dot when generating on another tab
                        if (tab == TabSelection.CREATE_GAME && isGenerating && selectedTab != TabSelection.CREATE_GAME) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .background(
                                        color = RvFlame,
                                        shape = CircleShape
                                    )
                                    .align(Alignment.TopEnd)
                                    .offset(x = 2.dp, y = (-2).dp)
                            )
                        }

                    }

                    Spacer(modifier = Modifier.height(4.dp))

                    com.kreativekoala.riddleverse.ui.AutoShrinkText(
                        text = stringResource(tab.labelRes),
                        maxSize = 11.sp,
                        minSize = 8.sp,
                        maxLines = 1,
                        textAlign = TextAlign.Center,
                        fontWeight = if (selectedTab == tab) FontWeight.Bold else FontWeight.Medium,
                        color = if (selectedTab == tab) {
                            RvViolet
                        } else {
                            RvInkSoft
                        }
                    )
                }
            }
        }
    }
    }
}

class HomeActivity : AppCompatActivity() {
    // Result of Google Play's update dialog (see InAppUpdate); the dialog only ever opens from Home after a puzzle ended.
    private val updateLauncher = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult()) {
        InAppUpdate.onFlowResult(it.resultCode)
    }

    override fun onResume() {
        super.onResume()
        val playPromptMayShow = InAppUpdate.onHomeResumed(this, updateLauncher)
        com.kreativekoala.riddleverse.lifecycle.FeedbackSignals.maybeRequestReturn(this)
        // "Update available / What's new" card, 1.5 s after Home is in front (at most one per process). Never on a resume
        // where Play's update prompt may open, nor after Play's prompt appeared this session: one update offer per session.
        if (!playPromptMayShow && !InAppUpdate.promptedThisSession) window.decorView.postDelayed({
            if (!isFinishing && !InAppUpdate.promptedThisSession && lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)) {
                com.kreativekoala.whatsnew.WhatsNew.maybeShow(this)
            }
        }, 1_500)
    }

    override fun onStart() {
        super.onStart()
        com.kreativekoala.riddleverse.lifecycle.FeedbackSignals.onHomeVisible(true)
    }

    override fun onStop() {
        com.kreativekoala.riddleverse.lifecycle.FeedbackSignals.onHomeVisible(false)
        super.onStop()
    }

    override fun onPostResume() {
        super.onPostResume()
        // A review ask that a busy result screen (ad, account nudge, reminder offer) skipped: retried once, when Home is calm.
        retrySkippedRatingAskOnHome(this)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Funnel.log("home_shown")
        // First Home of this process: counts days away for the 14-day "What kept you away?" check-in.
        com.kreativekoala.riddleverse.lifecycle.FeedbackSignals.onHomeCreated(this)
        // A player who just signed in must have a push token on the server now, not only from their next launch.
        PushRegistration.registerIfNewAccount(this)
        if (savedInstanceState == null) openStarterPuzzleForNewPlayer()
        val activityScope = CoroutineScope(Dispatchers.Main + SupervisorJob())
        var dailyStreakReward: StreakReward? = null
        activityScope.launch {
            try {
                AnalyticsSessionManager.getInstance().logAppOpenIfNeeded()
                AnalyticsSessionManager.getInstance().logSessionStartIfNeeded()
                AnalyticsSessionManager.getInstance().logScreenViewIfNeeded("home_screen")

                dailyStreakReward = DailyStreakManager.processAppOpen(this@HomeActivity).second
                val userId = FirebaseReady.email() ?: ""
            } catch (e: Exception) {
                Log.e("HomeActivity", "Analytics tracking failed", e)
            }
        }
        setContent {
            // includeIme = false: the bottom tab bar must not ride up on the keyboard; HomeScreen pads for it itself.
            RvActivityTheme(includeIme = false, bottomClearance = 0.dp) {
                val navController = rememberNavController()
                var showStreakDialog by remember { mutableStateOf(dailyStreakReward != null) }
                val streakReward by remember { mutableStateOf(dailyStreakReward) }

                // The intro is no longer a gate: HomeScreen offers it as a dismissible card (OnboardingOffer).
                run {
                    // Show normal home screen
                    LaunchedEffect(Unit) {
                        GroupCompletionManager.registerObserver { groupId, userId ->
                            Log.d("HomeActivity", "🔄 Group completion changed for $groupId")
                            // This will trigger refresh of ForYou data
                        }
                    }
                    LaunchedEffect(Unit) {
                        val subscriptionManager = SubscriptionManager.getInstance(this@HomeActivity)
                        subscriptionManager.loadProducts() // This triggers billing client usage
                    }

                    HomeScreen(
                        navController = navController,
                        handleDailyQuizSelected = { topic -> handleDailyQuizSelected(topic)}
                    )
                    if (showStreakDialog && streakReward != null) {
                        DailyStreakGiftDialog(
                            streakReward = streakReward!!,
                            onDismiss = { showStreakDialog = false }
                        )
                    } else {
                        com.kreativekoala.riddleverse.lifecycle.ReturnCheckInHost()
                    }
                    com.kreativekoala.riddleverse.lifecycle.SettingsFeedbackHost()
                }
            }
        }
    }

    /** A brand-new install that has not seen any puzzle yet (signed in from the first screen) starts with the easy one. */
    private fun openStarterPuzzleForNewPlayer() {
        lifecycleScope.launch {
            val due = withContext(Dispatchers.IO) { StarterOffer.claim(this@HomeActivity) }
            if (due && !isFinishing) startActivity(StarterOffer.intent(this@HomeActivity))
        }
    }

    private fun handleDailySystemOnAppOpen(context: Context): StreakReward? {
        val (shouldReset, streakReward) = DailyStreakManager.processAppOpen(context)

        if (shouldReset) {
            Log.d("DailySystem", "🔄 Resetting all puzzle group completion for new day")
            GroupCompletionManager.resetAllCompletion(context)
        }

        return streakReward
    }

    fun handleDailyQuizSelected(topic: String) {
        val currentUser = FirebaseReady.currentUser()
        if (currentUser != null) {
            val intent = Intent(this, StartPuzzleActivity::class.java).apply {
                putExtra("isDailyPuzzle", true)
                putExtra("dailyTopic", topic)
                putExtra("userEmail", currentUser.email)
                putExtra("puzzleType", "daily")
                putExtra("title", getString(R.string.home_daily_quiz_title, topic))
            }
            startActivity(intent)
        } else {
            GuestGate.requireAccount(this, GuestFeature.PLAY_DAILY_QUIZZES)
        }
    }

    // The notification permission is not requested here or at launch. It is asked just in time, with the reason,
    // after a solved puzzle (ReminderOfferCard) or from the Settings > Daily puzzle switch.
}

@Composable
fun GreetingBasedOnTime() {
    val morningGreeting = stringResource(R.string.good_morning)
    val afternoonGreeting = stringResource(R.string.good_afternoon)
    val eveningGreeting = stringResource(R.string.good_evening)
    val greeting = remember(morningGreeting, afternoonGreeting, eveningGreeting) {
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        when (hour) {
            in 5..11 -> morningGreeting
            in 12..17 -> afternoonGreeting
            else -> eveningGreeting
        }
    }

    Text(text = greeting, fontSize = 12.sp, color = RvInkSoft)
}

@Composable
fun UserScoreView() {
    val context = LocalContext.current
    val userId = FirebaseReady.email()
    var backendScore by remember { mutableStateOf<Int?>(null) }
    var localScoreIncrement by remember { mutableStateOf(0) }
    val scoreManager = remember { ScoreDisplayManager(context) }

    // Fetch backend score (your existing logic)
    LaunchedEffect(userId) {
        if (userId != null) {
            withContext(Dispatchers.IO) {
                val encodedUserId = URLEncoder.encode(userId, "UTF-8")
                val url = "https://puzzleverseai.com/get-score?userId=$encodedUserId"
                val request = Request.Builder().url(url).build()
                val client = FailureReporterInterceptor.newClient()

                try {
                    val response = client.newCall(request).execute()
                    val body = response.body?.string()
                    Log.d("UserScore", "📥 Response: $body")

                    if (response.isSuccessful && body != null) {
                        val json = JSONObject(body)
                        val fetchedScore = json.optInt("score", 0)

                        withContext(Dispatchers.Main) {
                            backendScore = fetchedScore
                            // Sync local increment when we get fresh backend data
                            localScoreIncrement = 0
                            scoreManager.syncWithBackend()
                        }
                    } else {
                        Log.e("UserScore", "❌ Failed to fetch score")
                    }
                } catch (e: Exception) {
                    Log.e("UserScore", "❌ Exception fetching score: ${e.message}", e)
                }
            }
        }
    }

    // Listen for local score changes (new puzzles completed)
    LaunchedEffect(Unit) {
        // Refresh local increment when screen becomes visible
        localScoreIncrement = scoreManager.getLocalScoreIncrement()
    }

    // Calculate display score (backend + pending local increments)
    val displayScore = (backendScore ?: 0) + localScoreIncrement

    if (backendScore != null || localScoreIncrement > 0) {
        Text(
            text = "🏅 " + stringResource(R.string.home_score_line, displayScore) + if (localScoreIncrement > 0) " (+$localScoreIncrement)" else "",
            color = RvViolet,
            fontWeight = FontWeight.SemiBold,
            fontSize = 14.sp
        )
    }
}

@Composable
fun SearchBar(
    query: String,
    onQueryChange: (String) -> Unit,
    placeholder: String = stringResource(R.string.home_search_puzzles_placeholder)
) {
    OutlinedTextField(
        value = query,
        onValueChange = onQueryChange,
        modifier = Modifier.fillMaxWidth(),
        placeholder = {
            Text(
                text = placeholder,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        },
        leadingIcon = {
            Icon(
                Icons.Default.Search,
                contentDescription = stringResource(R.string.common_search),
                tint = MaterialTheme.colorScheme.onSurfaceVariant
            )
        },
        trailingIcon = {
            if (query.isNotEmpty()) {
                IconButton(onClick = { onQueryChange("") }) {
                    Icon(
                        Icons.Default.Clear,
                        contentDescription = stringResource(R.string.clear),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        },
        shape = RoundedCornerShape(12.dp),
        singleLine = true,
        colors = OutlinedTextFieldDefaults.colors(
            focusedTextColor = RvInk,     // Pure black
            unfocusedTextColor = RvInk,   // Pure black
            focusedBorderColor = MaterialTheme.colorScheme.primary,
            unfocusedBorderColor = MaterialTheme.colorScheme.outline
        )
    )
}



@Composable
fun CustomPuzzleTabRow(
    selectedTab: CustomPuzzleTab,
    onTabSelected: (CustomPuzzleTab) -> Unit
) {
    TabRow(
        selectedTabIndex = selectedTab.ordinal,
        modifier = Modifier.fillMaxWidth()
    ) {
        CustomPuzzleTab.values().forEach { tab ->
            Tab(
                selected = selectedTab == tab,
                onClick = { onTabSelected(tab) },
                text = { Text(stringResource(tab.labelRes)) }
            )
        }
    }
}

@Composable
fun CustomPuzzlesHeader(
    onCreatePuzzle: () -> Unit,
    onRefresh: () -> Unit,
    onSortClick: () -> Unit // Changed from onFilterClick to onSortClick
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        // Title takes what the three 48dp actions leave (wraps / shrinks instead of running under them)
        com.kreativekoala.riddleverse.ui.AutoShrinkText(
            text = stringResource(R.string.custom_puzzles),
            maxSize = 28.sp,
            minSize = 18.sp,
            maxLines = 2,
            fontWeight = FontWeight.ExtraBold,
            color = RvInk,
            modifier = Modifier.weight(1f).padding(end = 8.dp)
        )

        Row(
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            IconButton(
                onClick = onSortClick, // Now actually does something
                modifier = Modifier
                    .size(48.dp)
                    .padding(4.dp)
                    .background(
                        color = RvGrape,
                        shape = RoundedCornerShape(20.dp)
                    )
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.Sort, // Changed to Sort icon
                    contentDescription = stringResource(R.string.sort_by),
                    tint = RvOnTone
                )
            }

            IconButton(
                onClick = onRefresh,
                modifier = Modifier
                    .size(48.dp)
                    .padding(4.dp)
                    .background(
                        color = RvMint,
                        shape = RoundedCornerShape(20.dp)
                    )
            ) {
                Icon(
                    imageVector = Icons.Default.Refresh,
                    contentDescription = stringResource(R.string.refresh),
                    tint = RvOnTone
                )
            }

            IconButton(
                onClick = onCreatePuzzle,
                modifier = Modifier
                    .size(48.dp)
                    .padding(4.dp)
                    .background(
                        color = MaterialTheme.colorScheme.primary,
                        shape = RoundedCornerShape(20.dp)
                    )
            ) {
                Icon(
                    imageVector = Icons.Default.Add,
                    contentDescription = stringResource(R.string.create),
                    tint = RvOnTone
                )
            }
        }
    }
}

fun formatDate(timestamp: Long): String {
    val sdf = SimpleDateFormat("MMM dd, yyyy", Locale.getDefault())
    return sdf.format(Date(timestamp))
}

fun fetchCustomPuzzleDetail(
    context: Context,
    puzzleId: String,
    onResult: (List<Puzzle>?, String?) -> Unit
) {
    val TAG = "FetchCustomPuzzle"
    val url = "https://puzzleverseai.com/fetch-custom-puzzle?puzzleId=$puzzleId"
    val request = Request.Builder().url(url).build()
    val client = FailureReporterInterceptor.newClient()

    Log.d(TAG, "📡 Sending request to: $url")

    client.newCall(request).enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            Log.e(TAG, "❌ Failed to load puzzle", e)
            Handler(Looper.getMainLooper()).post { onResult(null, null) }
        }

        override fun onResponse(call: Call, response: Response) {
            val body = response.body?.string()
            Log.d(TAG, "✅ Raw response body: $body")

            try {
                val json = JSONObject(body ?: "")
                Log.d(TAG, "📦 Parsed top-level JSON")

                if (!json.has("puzzleData")) {
                    Log.e(TAG, "❌ 'puzzleData' field not found in response")
                    Handler(Looper.getMainLooper()).post { onResult(null, null) }
                    return
                }

                val outer = json.getJSONObject("puzzleData")
                Log.d(TAG, "📥 Extracted 'puzzleData': $outer")

                if (!outer.has("puzzleData")) {
                    Log.e(TAG, "❌ Inner 'puzzleData' field not found")
                    Handler(Looper.getMainLooper()).post { onResult(null, null) }
                    return
                }

                val puzzleSet = outer.getJSONObject("puzzleData")
                Log.d(TAG, "📥 Extracted inner 'puzzleData': $puzzleSet")

                val puzzlesArray = puzzleSet.optJSONArray("puzzles")
                if (puzzlesArray == null || puzzlesArray.length() == 0) {
                    Log.e(TAG, "⚠️ No puzzles found in response")
                    Handler(Looper.getMainLooper()).post { onResult(null, null) }
                    return
                }

                val puzzles = mutableListOf<Puzzle>()
                for (i in 0 until puzzlesArray.length()) {
                    val obj = puzzlesArray.getJSONObject(i)
                    val puzzle = Puzzle(
                        puzzleId = obj.optString("puzzleId", ""),
                        question = obj.optString("question", ""),
                        answer = obj.optString("answer", ""),
                        hint = obj.optString("hint", ""),
                        difficulty = null,
                        puzzleType = obj.optString("format", null),
                        options = if (obj.has("options")) {
                            val optArray = obj.getJSONArray("options")
                            List(optArray.length()) { j -> optArray.getString(j) }
                        } else emptyList()
                    )
                    puzzles.add(puzzle)
                    Log.d(TAG, "✅ Parsed puzzle ${i + 1}: $puzzle")
                }

                Handler(Looper.getMainLooper()).post {
                    Log.d(TAG, "🚀 Returning ${puzzles.size} puzzles and full puzzleSet JSON")
                    onResult(puzzles, puzzleSet.toString())
                }

            } catch (e: Exception) {
                Log.e(TAG, "❌ Parsing error: ${e.message}", e)
                Handler(Looper.getMainLooper()).post { onResult(null, null) }
            }
        }
    })
}

data class DailyPuzzle(
    val question: String,
    val answer: String,
    val hint: String,
    val options: List<String>,
    val difficulty: String = "Easy",
    val puzzleId: String
)

fun fetchCustomPuzzles(
    context: Context,
    userEmail: String? = null,
    offset: Int = 0,
    onResult: (List<CustomPuzzle>) -> Unit
) {
    val baseUrl = "https://puzzleverseai.com/list-custom-puzzles?limit=10&offset=$offset"
    val url = if (userEmail != null) {
        val encodedEmail = URLEncoder.encode(userEmail, "UTF-8")
        "$baseUrl&userEmail=$encodedEmail"
    } else {
        baseUrl
    }

    val request = Request.Builder().url(url).build()
    val client = FailureReporterInterceptor.newClient()

    client.newCall(request).enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            Handler(Looper.getMainLooper()).post {
                // Silently fail for custom puzzles - just return empty list
                onResult(emptyList())
            }
        }

        override fun onResponse(call: Call, response: Response) {
            val body = response.body?.string()

            try {
                if (!response.isSuccessful || body == null) {
                    Handler(Looper.getMainLooper()).post {
                        onResult(emptyList())
                    }
                    return
                }

                val json = JSONObject(body)
                val puzzleArray = json.getJSONArray("puzzleData")

                val puzzles = mutableListOf<CustomPuzzle>()
                val seenIds = mutableSetOf<String>()

                for (i in 0 until puzzleArray.length()) {
                    val obj = puzzleArray.getJSONObject(i)
                    val puzzleId = obj.getString("id")

                    if (seenIds.contains(puzzleId)) {
                        continue
                    }

                    seenIds.add(puzzleId)

                    val createdAtString = obj.optString("createdAt", "")
                    val updatedAtString = obj.optString("updatedAt", "")
                    val createdAtMillis = parseIsoDateToMillis(createdAtString)
                    val updatedAtMillis = parseIsoDateToMillis(updatedAtString)

                    val puzzle = CustomPuzzle(
                        id = puzzleId,
                        name = obj.getString("name"),
                        numPuzzles = obj.getString("numPuzzles"),
                        format = obj.getString("format"),
                        creator = obj.getString("creator"),
                        status = obj.getString("status"),
                        createdAt = createdAtMillis,
                        updatedAt = updatedAtMillis
                    )
                    puzzles.add(puzzle)
                }

                Handler(Looper.getMainLooper()).post {
                    onResult(puzzles)
                }
            } catch (e: Exception) {
                Handler(Looper.getMainLooper()).post {
                    onResult(emptyList())
                }
            }
        }
    })
}

// RECOMMENDED: Safe version switching with SimpleDateFormat fallback
fun parseIsoDateToMillis(isoDate: String): Long {
    if (isoDate.isBlank()) return 0L

    return try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // Use modern API for Android O and above (API 26+)
            parseIsoDateModern(isoDate)
        } else {
            // Use SimpleDateFormat for older versions (API < 26)
            parseIsoDateLegacy(isoDate)
        }
    } catch (e: Exception) {
        Log.e("DateParse", "All parsing methods failed for: $isoDate", e)
        // Return current time as final fallback
        System.currentTimeMillis()
    }
}

// Modern parsing for API 26+
@TargetApi(Build.VERSION_CODES.O)
private fun parseIsoDateModern(isoDate: String): Long {
    val formatter = DateTimeFormatter.ISO_OFFSET_DATE_TIME
    val instant = OffsetDateTime.parse(isoDate, formatter).toInstant()
    return instant.toEpochMilli()
}

// RECOMMENDED: SimpleDateFormat approach (more reliable)
private fun parseIsoDateLegacy(isoDate: String): Long {
    return try {
        // Common ISO 8601 patterns your API might return
        val formats = listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",    // 2024-01-15T10:30:45.123+05:30
            "yyyy-MM-dd'T'HH:mm:ssXXX",        // 2024-01-15T10:30:45+05:30
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",    // 2024-01-15T10:30:45.123Z
            "yyyy-MM-dd'T'HH:mm:ss'Z'",        // 2024-01-15T10:30:45Z
            "yyyy-MM-dd'T'HH:mm:ss.SSS",       // 2024-01-15T10:30:45.123
            "yyyy-MM-dd'T'HH:mm:ss",           // 2024-01-15T10:30:45
            "yyyy-MM-dd HH:mm:ss",             // 2024-01-15 10:30:45 (fallback)
            "yyyy-MM-dd"                       // 2024-01-15 (date only)
        )

        for (pattern in formats) {
            try {
                val sdf = SimpleDateFormat(pattern, Locale.US)
                // Handle timezone properly
                if (pattern.contains("Z") && !pattern.contains("XXX")) {
                    sdf.timeZone = TimeZone.getTimeZone("UTC")
                }
                return sdf.parse(isoDate)?.time ?: continue
            } catch (e: Exception) {
                // Try next format
                continue
            }
        }

        Log.w("DateParse", "Could not parse date with any format: $isoDate")
        System.currentTimeMillis()

    } catch (e: Exception) {
        Log.e("DateParse", "Legacy date parsing failed: $isoDate", e)
        System.currentTimeMillis()
    }
}

// ALTERNATIVE: Regex-based approach (use only if SimpleDateFormat fails)
// RISK ASSESSMENT: Medium-Low risk for basic ISO dates, but less robust
private fun parseIsoDateRegex(isoDate: String): Long {
    return try {
        // More comprehensive regex for ISO 8601
        val regex = """(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(?:Z|([+-]\d{2}):?(\d{2}))?""".toRegex()
        val matchResult = regex.find(isoDate)

        if (matchResult != null) {
            val groups = matchResult.groupValues
            val year = groups[1].toInt()
            val month = groups[2].toInt() - 1 // Calendar month is 0-based
            val day = groups[3].toInt()
            val hour = groups[4].toInt()
            val minute = groups[5].toInt()
            val second = groups[6].toInt()
            val milliseconds = if (groups[7].isNotEmpty()) {
                // Pad to 3 digits if needed
                groups[7].padEnd(3, '0').take(3).toInt()
            } else 0

            val calendar = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
            calendar.set(year, month, day, hour, minute, second)
            calendar.set(Calendar.MILLISECOND, milliseconds)

            // Handle timezone offset if present
            if (groups[8].isNotEmpty() && groups[9].isNotEmpty()) {
                val offsetHours = groups[8].toInt()
                val offsetMinutes = groups[9].toInt()
                val offsetMillis = (offsetHours * 60 + offsetMinutes) * 60 * 1000
                calendar.timeInMillis - offsetMillis
            } else {
                calendar.timeInMillis
            }
        } else {
            Log.w("DateParse", "Regex could not match date: $isoDate")
            System.currentTimeMillis()
        }
    } catch (e: Exception) {
        Log.e("DateParse", "Regex date parsing failed: $isoDate", e)
        System.currentTimeMillis()
    }
}

// Add these filtering functions
