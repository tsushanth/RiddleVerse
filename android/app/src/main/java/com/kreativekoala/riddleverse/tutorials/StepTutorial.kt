package com.kreativekoala.riddleverse

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.HelpOutline
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Step-by-step first-open tutorials with a worked example (Code Cracker, Crowns, ...).
 *
 * Where they show:
 *  - StartPuzzleScreen, on the first launch of the game and from its "?" icon (dispatched before the older cards);
 *  - DailyPuzzleActivity, when the daily is one of these games;
 *  - inside the game itself ([StepTutorialGate] in PuzzleScreen) when the game was opened without passing the start
 *    screen's tutorial, plus a "?" button in the game's header ([LocalTutorialHelp]) to read it again at any time.
 * All share one "seen" flag per game ([StepTutorialKeys.prefKey]), so the tutorial shows once, whichever way in.
 */
object StepTutorialKeys {
    /**
     * Game key -> tutorial version. Raising a version shows the tutorial once more to players who saw the older one
     * (version 2 for both: their earlier one-card text was marked seen without most players ever reading it).
     */
    val VERSIONS: Map<String, Int> = linkedMapOf(
        WordPuzzleRegistry.CODE_CRACKER to 2,
        CrownsGame.TYPE to 2,
        // Question-and-answer games that used to share the generic multiple-choice card.
        MultipleChoiceTutorials.MATH to 2,
        MultipleChoiceTutorials.TRIVIA to 2,
        MultipleChoiceTutorials.STORY to 2,
        // Home's "New games" row (their one-card tutorials were marked seen on first open).
        WordPuzzleRegistry.LINKUP to 2,
        WordPuzzleRegistry.WORD_HIVE to 2,
        WordPuzzleRegistry.WORD_LADDER to 2,
        WordPuzzleRegistry.WORD_GUESS to 2,
        WordPuzzleRegistry.LETTER_BALLOONS to 2,
        TrailGame.TYPE to 2,
        // Batch 3: the most-played games that still had a one-card tutorial (Android starts, puzzle_events).
        Batch3Tutorials.ANAGRAM to 2,
        Batch3Tutorials.WORD_PREFIX to 2,
        RiddlePack.TYPE to 2,
        GridGame.SUDOKU.key to 2,
        SpatialPuzzles.PIXEL_LOGIC to 2,
        Batch3Tutorials.COLOR_MATCH to 2,
        // Batch 4: the next six by Android starts (puzzle_events).
        SpatialPuzzles.TUBE_TINT to 2,
        Batch4Tutorials.NUMBER_SEQUENCE to 2,
        GridGame.SIGN_GRID.key to 2,
        SpatialPuzzles.CONDUIT to 2,
        Batch4Tutorials.DUAL_CARD to 2,
        Batch4Tutorials.REAL_OR_AI to 2,
        // Batch 5: the next six by Android starts (puzzle_events).
        Batch5Tutorials.SYMBOL_SWIPE to 2,
        SpatialPuzzles.CRATE_SHIFT to 2,
        GridGame.BINAIRO.key to 2,
        ClassicPuzzles.SAFE_SWEEP to 2,
        Batch5Tutorials.MEMORY_MATCH to 2,
        SpatialPuzzles.PIECE_PACK to 2,
        // Batch 6 (owner-approved list; Letter Balloons already has its step tutorial above).
        Batch6Tutorials.UNIQUE_OBJECT to 2,
        Batch6Tutorials.SYMMETRY to 2,
    )

    /** The game key a step tutorial is registered under, or null. Accepts catalog keys in any case. */
    fun keyFor(type: String?): String? {
        val t = type.orEmpty().trim().lowercase()
        return t.takeIf { it in VERSIONS }
    }

    fun has(type: String?): Boolean = keyFor(type) != null

    /** SharedPreferences key in tutorial_prefs for "seen", or null when the game has no step tutorial. */
    fun prefKey(type: String?): String? = keyFor(type)?.let { "tutorial_seen_${it}_v${VERSIONS.getValue(it)}" }
}

/** One page of a step tutorial. [bodyArgs] fill %1$d-style placeholders in [bodyRes]. */
class StepTutorialStep(
    @StringRes val titleRes: Int,
    @StringRes val bodyRes: Int,
    val bodyArgs: List<Any> = emptyList(),
    val illustration: (@Composable () -> Unit)? = null,
)

class StepTutorial(
    val type: String,
    val emoji: String,
    @StringRes val titleRes: Int,
    val colors: List<Color>,
    val steps: List<StepTutorialStep>,
)

/** The step tutorial for [type], or null. */
fun stepTutorialFor(type: String?): StepTutorial? = when (StepTutorialKeys.keyFor(type)) {
    WordPuzzleRegistry.CODE_CRACKER -> codeCrackerTutorial()
    CrownsGame.TYPE -> crownsTutorial()
    MultipleChoiceTutorials.MATH -> mathTutorial()
    MultipleChoiceTutorials.TRIVIA -> triviaTutorial()
    MultipleChoiceTutorials.STORY -> storyPuzzleTutorial()
    WordPuzzleRegistry.LINKUP -> linkupTutorial()
    WordPuzzleRegistry.WORD_HIVE -> wordHiveTutorial()
    WordPuzzleRegistry.WORD_LADDER -> wordLadderTutorial()
    WordPuzzleRegistry.WORD_GUESS -> wordGuessTutorial()
    WordPuzzleRegistry.LETTER_BALLOONS -> letterBalloonsTutorial()
    TrailGame.TYPE -> trailTutorial()
    Batch3Tutorials.ANAGRAM -> anagramTutorial()
    Batch3Tutorials.WORD_PREFIX -> wordPrefixTutorial()
    RiddlePack.TYPE -> riddlesTutorial()
    GridGame.SUDOKU.key -> sudokuTutorial()
    SpatialPuzzles.PIXEL_LOGIC -> pixelLogicTutorial()
    Batch3Tutorials.COLOR_MATCH -> colorMatchTutorial()
    SpatialPuzzles.TUBE_TINT -> tubeTintTutorial()
    Batch4Tutorials.NUMBER_SEQUENCE -> numberSequenceTutorial()
    GridGame.SIGN_GRID.key -> signGridTutorial()
    SpatialPuzzles.CONDUIT -> conduitTutorial()
    Batch4Tutorials.DUAL_CARD -> dualCardTutorial()
    Batch4Tutorials.REAL_OR_AI -> realOrAiTutorial()
    Batch5Tutorials.SYMBOL_SWIPE -> symbolSwipeTutorial()
    SpatialPuzzles.CRATE_SHIFT -> crateShiftTutorial()
    GridGame.BINAIRO.key -> binaryGridTutorial()
    ClassicPuzzles.SAFE_SWEEP -> safeSweepTutorial()
    Batch5Tutorials.MEMORY_MATCH -> memoryMatchTutorial()
    SpatialPuzzles.PIECE_PACK -> piecePackTutorial()
    Batch6Tutorials.UNIQUE_OBJECT -> uniqueObjectTutorial()
    Batch6Tutorials.SYMMETRY -> symmetryTutorial()
    else -> null
}

private fun trackTutorial(event: String, type: String, extra: Map<String, Any> = emptyMap()) {
    try {
        AnalyticsManager.getInstance()?.track(AnalyticsEvent(event, mapOf("puzzle_type" to type) + extra))
    } catch (_: Exception) {
    }
}

/** Full-screen step tutorial. Blocks taps to whatever is underneath; system Back closes it (counts as skip). */
@Composable
fun StepTutorialScreen(tutorial: StepTutorial, onComplete: () -> Unit, onSkip: () -> Unit) {
    var index by rememberSaveable(tutorial.type) { mutableIntStateOf(0) }
    val steps = tutorial.steps
    val step = steps[index.coerceIn(0, steps.lastIndex)]
    val last = index >= steps.lastIndex
    val skip = {
        trackTutorial("tutorial_skipped", tutorial.type, mapOf("step" to index + 1, "steps" to steps.size))
        onSkip()
    }
    val complete = {
        trackTutorial("tutorial_completed", tutorial.type, mapOf("steps" to steps.size))
        onComplete()
    }
    BackHandler { if (index > 0) index-- else skip() }
    Box(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(tutorial.colors))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { }
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(Modifier.height(32.dp))
            Text(tutorial.emoji, fontSize = 44.sp)
            Text(
                stringResource(tutorial.titleRes), fontSize = 24.sp, fontWeight = FontWeight.Bold,
                color = Color.White, textAlign = TextAlign.Center
            )
            Text(
                stringResource(R.string.create_tutorial_step_of, index + 1, steps.size),
                fontSize = 13.sp, color = Color.White.copy(alpha = 0.85f)
            )
            Spacer(Modifier.height(12.dp))
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(Modifier.padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        stringResource(step.titleRes), fontSize = 18.sp, fontWeight = FontWeight.Bold,
                        color = Color(0xFF231B4A), textAlign = TextAlign.Center,
                        modifier = Modifier.semantics { heading() }
                    )
                    step.illustration?.let {
                        Spacer(Modifier.height(12.dp))
                        it()
                    }
                    Spacer(Modifier.height(12.dp))
                    Text(
                        stringResource(step.bodyRes, *step.bodyArgs.toTypedArray()),
                        fontSize = 15.sp, lineHeight = 22.sp, color = Color(0xFF333333), textAlign = TextAlign.Center
                    )
                }
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                steps.indices.forEach { i ->
                    Box(
                        Modifier.size(if (i == index) 10.dp else 8.dp).clip(CircleShape)
                            .background(Color.White.copy(alpha = if (i == index) 1f else 0.45f))
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (index > 0) {
                    OutlinedButton(
                        onClick = { index-- },
                        modifier = Modifier.weight(1f).heightIn(min = 52.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White)
                    ) { Text(stringResource(R.string.back), fontSize = 16.sp) }
                }
                Button(
                    onClick = { if (last) complete() else index++ },
                    modifier = Modifier.weight(if (index > 0) 1.6f else 1f).heightIn(min = 52.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color.White),
                    shape = RoundedCornerShape(26.dp)
                ) {
                    Text(
                        stringResource(if (last) R.string.got_it_lets_play else R.string.next),
                        fontSize = 16.sp, fontWeight = FontWeight.Bold, color = tutorial.colors.first(),
                        textAlign = TextAlign.Center
                    )
                }
            }
            if (!last) {
                TextButton(onClick = skip, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(stringResource(R.string.skip_tutorial), color = Color.White.copy(alpha = 0.85f), fontSize = 14.sp)
                }
            }
            LocalAiSolve.current?.let { WatchAiSolveLink(it.puzzleType, it.entry) } // "Watch AI solve it" (210)
        }
        IconButton(
            onClick = skip,
            modifier = Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(8.dp).size(48.dp)
        ) {
            Icon(Icons.Default.Close, contentDescription = stringResource(R.string.skip), tint = Color.White)
        }
    }
}

/**
 * Set by [PuzzleHelpGate]. A game header that draws its own "?" (AdaptiveUnifiedHeader) claims it, and the gate then
 * leaves out its floating corner "?" (which covered the header's last heart).
 */
class HelpHost(val puzzleType: String) { var headerClaimed by mutableStateOf(false) }

val LocalHelpHost = compositionLocalOf<HelpHost?> { null }

/** Set by [StepTutorialGate] for games with a step tutorial: game headers show a "?" that calls it. */
val LocalTutorialHelp = compositionLocalOf<(() -> Unit)?> { null }

/** The "?" a game header shows when [LocalTutorialHelp] is set. Draws nothing otherwise. */
@Composable
fun TutorialHelpButton() {
    val help = LocalTutorialHelp.current ?: return
    IconButton(onClick = help, modifier = Modifier.size(48.dp)) {
        Icon(
            Icons.AutoMirrored.Filled.HelpOutline, contentDescription = stringResource(R.string.how_to_play),
            tint = MaterialTheme.colorScheme.onSurface
        )
    }
}

/**
 * The step tutorial's "?" for shared compact HUDs (GroupECompactHud, AdaptiveCompactHud). Draws only for games with a
 * step tutorial: other games get their "?" from [PuzzleHelpGate] (its [HelpHost] is set), so they keep a single one.
 */
@Composable
fun StepOnlyHelpButton() {
    if (LocalHelpHost.current != null) return
    TutorialHelpButton()
}

/**
 * Wraps a game screen. For games with a step tutorial: shows it before the game the first time (unless the start
 * screen or the daily already showed it), and lets the header "?" open it again without losing the game in progress.
 * Other games pass straight through. [isStarter]: the first-run starter puzzle (no automatic tutorial, the "?" still works).
 */
@Composable
fun StepTutorialGate(type: String?, isDaily: Boolean = false, isStarter: Boolean = false, content: @Composable () -> Unit) {
    val key = StepTutorialKeys.keyFor(type)
    if (key == null) {
        when (PuzzleHelp.entry(type)) {
            PuzzleHelp.Entry.WORD_HEADER -> if (WordRules.has(type)) WordRulesGate(type!!.lowercase(), isDaily, content) else content()
            PuzzleHelp.Entry.SPATIAL_HEADER, PuzzleHelp.Entry.NONE -> content() // SpatialGameShell has its own How to play
            else -> PuzzleHelpGate(type!!, isDaily, content)
        }
        return
    }
    val context = LocalContext.current
    val prefs = remember { TutorialPreferences(context) }
    // First open: the tutorial alone, so the game (and any timer in it) starts only after it. From the "?" later: over
    // the game, which stays composed so nothing in progress is lost.
    // The first-run starter Sudoku explains itself in one line on the board (StarterInstruction), so the tutorial is not
    // put in front of a new player's very first puzzle; it stays unseen and shows on their first real Sudoku.
    var firstOpen by rememberSaveable(key) { mutableStateOf(!isStarter && !prefs.hasSeenTutorial(key)) }
    var helpOpen by rememberSaveable(key) { mutableStateOf(false) }
    LaunchedEffect(key) {
        if (firstOpen) trackTutorial("tutorial_started", key, mapOf("source" to "in_game_first_open"))
    }
    val openHelp: () -> Unit = {
        trackTutorial("tutorial_started", key, mapOf("source" to "in_game_help"))
        helpOpen = true
    }
    val tutorial = remember(key) { stepTutorialFor(key) }
    if (tutorial == null) { content(); return }
    if (firstOpen) {
        val track = rememberTutorialTracking(key, "in_game", isDaily)
        val complete = { track(true); prefs.markTutorialSeen(key); firstOpen = false }
        val skip = { track(false); prefs.markTutorialSeen(key); firstOpen = false }
        CompositionLocalProvider(LocalAiSolve provides AiSolveContext(key, aiSolveEntry("in_game"))) {
            StepTutorialScreen(tutorial, onComplete = complete, onSkip = skip)
        }
        return
    }
    Box(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalTutorialHelp provides openHelp) { content() }
        if (helpOpen) {
            val track = rememberTutorialTracking(key, "help", isDaily)
            val complete = { track(true); helpOpen = false }
            val skip = { track(false); helpOpen = false }
            CompositionLocalProvider(LocalAiSolve provides AiSolveContext(key, aiSolveEntry("help"))) {
                StepTutorialScreen(tutorial, onComplete = complete, onSkip = skip)
            }
        }
    }
}

/**
 * Word games without a step tutorial: a short rules dialog, opened by the header "?" at any time, and by itself on the
 * first game of the type when its tutorial was never seen (start screen, daily, Home cards, queues alike). Closing it
 * marks the tutorial seen, so the start screen and the daily do not show it again.
 */
@Composable
private fun WordRulesGate(type: String, isDaily: Boolean, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { TutorialPreferences(context) }
    var showing by rememberSaveable(type) { mutableStateOf(!prefs.hasSeenTutorial(type) && prefs.isAutoTutorialEnabled()) }
    var source by rememberSaveable(type) { mutableStateOf("in_game") }
    val openHelp: () -> Unit = { source = "help"; showing = true }
    CompositionLocalProvider(LocalTutorialHelp provides openHelp) { content() }
    if (showing) {
        // Same presentation as the spatial games' How to play (SpatialGameShell): the tutorial card over the game.
        val help = rememberWordTutorialContent(type)
        val track = rememberTutorialTracking(type, source, isDaily)
        val close = { done: Boolean -> track(done); prefs.markTutorialSeen(type); showing = false }
        androidx.compose.ui.window.Dialog(
            onDismissRequest = { close(false) },
            properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)
        ) {
            CompositionLocalProvider(LocalAiSolve provides AiSolveContext(type, aiSolveEntry(source))) {
                SimpleTutorialScreen(content = help, onComplete = { close(true) }, onSkip = { close(false) })
            }
        }
    }
}

/**
 * Every other game (grid, classic and the older games): the game's own tutorial ([PuzzleTutorial], the same one the start
 * screen shows) opens over the game on its first open whatever the entry path (free play, daily, puzzle path, deep link,
 * Home cards), and again from the in-play "?". The game stays as it was underneath. Grid games reopen their rules from
 * their own header button, classic games from the header "?" ([ClassicScaffold]); the others get a "?" in the top corner.
 */
@Composable
private fun PuzzleHelpGate(type: String, isDaily: Boolean, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { TutorialPreferences(context) }
    var showing by rememberSaveable(type) { mutableStateOf(!TutorialSeen.isSeen(prefs, type) && prefs.isAutoTutorialEnabled()) }
    var source by rememberSaveable(type) { mutableStateOf("in_game") }
    val openHelp: () -> Unit = { source = "help"; showing = true }
    val host = remember(type) { HelpHost(type) }
    Box(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalTutorialHelp provides openHelp, LocalHelpHost provides host) { content() }
        if (PuzzleHelp.entry(type) == PuzzleHelp.Entry.FLOATING && !host.headerClaimed) {
            Surface(
                shape = CircleShape, color = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f), shadowElevation = 3.dp,
                modifier = Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(top = 56.dp, end = 8.dp)
            ) {
                IconButton(onClick = openHelp, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.AutoMirrored.Filled.HelpOutline, contentDescription = stringResource(R.string.how_to_play),
                        tint = MaterialTheme.colorScheme.onSurface)
                }
            }
            // Interactive tutorials have their own layout with no room for the link, so it sits under the "?" in play.
            val video = if (PuzzleTutorialLayout.isInteractive(type)) AiSolveVideos.urlFor(type) else null
            if (video != null) {
                Surface(
                    shape = CircleShape, color = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f), shadowElevation = 3.dp,
                    modifier = Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(top = 112.dp, end = 8.dp)
                ) {
                    IconButton(onClick = { openAiSolveVideo(context, type, "help", video) }, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.Filled.PlayArrow, contentDescription = stringResource(R.string.ai_solve_watch),
                            tint = MaterialTheme.colorScheme.onSurface)
                    }
                }
            }
        }
    }
    if (showing) {
        val track = rememberTutorialTracking(type, source, isDaily)
        val close = { end: TutorialEnd ->
            track(when (end) { TutorialEnd.DONE -> true; TutorialEnd.SKIP -> false; else -> null })
            if (end != TutorialEnd.BACK) TutorialSeen.mark(prefs, type)
            showing = false
        }
        androidx.compose.ui.window.Dialog(
            onDismissRequest = { close(TutorialEnd.SKIP) },
            properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
                CompositionLocalProvider(LocalAiSolve provides AiSolveContext(type, aiSolveEntry(source))) { PuzzleTutorial(type, close) }
            }
        }
    }
}
