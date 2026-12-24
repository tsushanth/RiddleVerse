package com.kreativekoala.riddleverse

import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.HelpOutline
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// --- spatial puzzles (feat/puzzles-spatial) --- shared chrome for the spatial puzzle screens.

/** Everything a spatial game screen needs from the normal puzzle flow. */
class SpatialArgs(
    val seed: Long,
    val difficulty: String,
    val level: String,
    val onFinished: (success: Boolean, score: Int) -> Unit,
    val onBack: () -> Unit,
    /** Spatial puzzle type (e.g. "tubetint"); picks the How to play content. Empty = no help button. */
    val type: String = "",
    /** > 0: one of a player's first boards of this type, built at this grid size instead of the difficulty's (Android 210). */
    val starterSize: Int = 0,
    /** The shared daily puzzle: the board must be the same for everyone, so no per-player adjustment applies. */
    val daily: Boolean = false
)

/**
 * Never mirrors a board or a direction pad in right-to-left languages: pipes, region borders and moves are in
 * left-to-right coordinates, so mirrored cells draw them on the wrong sides.
 */
@Composable
fun LeftToRightBoard(content: @Composable () -> Unit) =
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr, content = content)

/** Distinct hues for liquids / pieces. Names double as accessibility labels. */
val SpatialPalette = listOf(
    Color(0xFFE53935), Color(0xFF1E88E5), Color(0xFF43A047), Color(0xFFFDD835),
    Color(0xFF8E24AA), Color(0xFFFB8C00), Color(0xFF00ACC1), Color(0xFFEC407A),
    Color(0xFF6D4C41), Color(0xFF7CB342), Color(0xFF5C6BC0), Color(0xFF90A4AE)
)
val SpatialColorNames = listOf(
    "red", "blue", "green", "yellow", "purple", "orange", "teal", "pink", "brown", "lime", "indigo", "grey"
)

@Composable
fun SpatialLoading(label: String = stringResource(R.string.xb_preparing_puzzle)) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            CircularProgressIndicator()
            Spacer(Modifier.height(12.dp))
            Text(label, color = MaterialTheme.colorScheme.onBackground)
        }
    }
}

@Composable
fun SpatialGameShell(
    title: String,
    args: SpatialArgs,
    status: String,
    controls: @Composable RowScope.() -> Unit,
    content: @Composable ColumnScope.() -> Unit
) {
    // How to play: the same content as the first-run tutorial, over the game (the game's state stays as it is).
    // It also opens by itself on the first game of a type whose tutorial was never seen, whatever the entry point
    // (start screen, daily, Home cards, queues); closing it marks the tutorial seen.
    // Games with a step tutorial (Crowns) get it from StepTutorialGate: that gate shows it on first open and its
    // "?" reopens it, so the shell's own dialog and auto-open stay off there (one help entry per game).
    val stepHelp = LocalTutorialHelp.current
    val help = if (stepHelp != null) null else rememberSpatialTutorialContent(args.type)
    val helpCtx = androidx.compose.ui.platform.LocalContext.current
    var showHelp by androidx.compose.runtime.saveable.rememberSaveable(args.type) { mutableStateOf(false) }
    var helpSource by androidx.compose.runtime.saveable.rememberSaveable(args.type) { mutableStateOf("in_game") }
    LaunchedEffect(args.type) {
        if (help != null && TutorialPreferences(helpCtx).shouldAutoShowTutorial(args.type)) showHelp = true
    }
    if (showHelp && help != null) {
        val track = rememberTutorialTracking(args.type, helpSource, args.daily) // tutorial_shown / tutorial_dismissed
        val close = { done: Boolean -> track(done); showHelp = false; TutorialPreferences(helpCtx).markTutorialSeen(args.type) }
        androidx.compose.ui.window.Dialog(
            onDismissRequest = { close(false) },
            properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)
        ) {
            CompositionLocalProvider(LocalAiSolve provides AiSolveContext(args.type, aiSolveEntry(helpSource))) {
                SimpleTutorialScreen(content = help, onComplete = { close(true) }, onSkip = { close(false) })
            }
        }
    }
    val helpLabel = stringResource(R.string.how_to_play)

    BoxWithConstraints(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
    val sideBySide = com.kreativekoala.riddleverse.ui.rvSideBySide(maxWidth.value, maxHeight.value)
    val tooShort = com.kreativekoala.riddleverse.ui.rvIsShort(maxHeight.value)

    val headerRow: @Composable () -> Unit = {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = args.onBack, modifier = Modifier.size(48.dp)) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
            }
            Column(Modifier.weight(1f)) {
                Text(title, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                Text(
                    "${localizedDifficulty(args.difficulty)}  |  ${args.level}",
                    fontSize = 12.sp, maxLines = 1,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (stepHelp != null || help != null) {
                IconButton(onClick = { if (stepHelp != null) stepHelp() else { helpSource = "help"; showHelp = true } }, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.AutoMirrored.Outlined.HelpOutline, contentDescription = helpLabel)
                }
            }
            Text(
                status, fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(end = 12.dp).semantics { contentDescription = status },
                maxLines = 1
            )
        }
    }

    if (sideBySide) {
        // Landscape phone: the board gets the whole height on the left (drags/swipes are the game's input, so it must
        // never sit in a scrolling page); header and controls live in a scrolling pane on the right.
        Row(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
            Column(Modifier.weight(1f).fillMaxHeight(), content = content)
            Column(
                Modifier.width(com.kreativekoala.riddleverse.ui.RV_SIDE_PANE_WIDTH).fillMaxHeight().verticalScroll(androidx.compose.foundation.rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                headerRow()
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically,
                    content = controls
                )
            }
        }
    } else {
    Column(Modifier.fillMaxSize().then(if (tooShort) Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState()) else Modifier)) {
    Column(
        Modifier
            .then(if (tooShort) Modifier.height(com.kreativekoala.riddleverse.ui.RV_MIN_PAGE_HEIGHT) else Modifier.fillMaxSize())
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        headerRow()
        Column(Modifier.weight(1f).fillMaxWidth(), content = content)
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically,
            content = controls
        )
    }
    }
    }
    }
}

/** Icon + label action button, >= 48dp touch target. */
@Composable
fun SpatialAction(
    icon: ImageVector,
    label: String,
    enabled: Boolean = true,
    selected: Boolean = false,
    onClick: () -> Unit
) {
    val tint = when {
        !enabled -> MaterialTheme.colorScheme.onSurface.copy(alpha = 0.38f)
        selected -> MaterialTheme.colorScheme.primary
        else -> MaterialTheme.colorScheme.onSurface
    }
    // Every spatial game's hint button is the Lightbulb action: report it here instead of in each game.
    val reportHint = LocalPuzzleHint.current
    val isHint = icon == Icons.Filled.Lightbulb
    TextButton(
        onClick = { if (isHint) reportHint(); onClick() },
        enabled = enabled,
        modifier = Modifier.heightIn(min = 56.dp).widthIn(min = 56.dp),
        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp),
        shape = RoundedCornerShape(12.dp)
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(icon, contentDescription = null, tint = tint)
            Text(label, fontSize = 11.sp, color = tint, maxLines = 1, textAlign = TextAlign.Center)
        }
    }
}

@Composable
fun SpatialResultDialog(
    success: Boolean,
    title: String,
    detail: String,
    stars: Int = 0,
    primaryLabel: String,
    onPrimary: () -> Unit,
    secondaryLabel: String? = null,
    onSecondary: () -> Unit = {},
    /** The solve's score: when given, the result is reported now ([LocalPuzzleResult]), not when Continue is tapped. */
    score: Int? = null,
    /** Optional detail on that report (Trail: squares left uncovered, and its fixed reason code). */
    mistakes: Int? = null,
    reason: String? = null
) {
    val report = LocalPuzzleResult.current
    LaunchedEffect(Unit) { if (score != null) report(success, score, mistakes, reason) }
    AlertDialog(
        // Back = the primary button; tapping outside is ignored.
        onDismissRequest = onPrimary,
        properties = androidx.compose.ui.window.DialogProperties(dismissOnBackPress = true, dismissOnClickOutside = false),
        title = {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                if (success && stars > 0) {
                    val starsCd = stringResource(R.string.xb_stars_of_three, stars)
                    Text(
                        "★".repeat(stars) + "☆".repeat((3 - stars).coerceAtLeast(0)),
                        fontSize = 28.sp, color = Color(0xFFFFB020),
                        modifier = Modifier.semantics { contentDescription = starsCd }
                    )
                }
                Text(title, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            }
        },
        text = { Text(detail, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) },
        confirmButton = {
            Button(onClick = onPrimary, modifier = Modifier.heightIn(min = 48.dp)) { Text(primaryLabel) }
        },
        dismissButton = secondaryLabel?.let {
            { TextButton(onClick = onSecondary, modifier = Modifier.heightIn(min = 48.dp)) { Text(it) } }
        }
    )
}
