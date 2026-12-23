package com.kreativekoala.riddleverse

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.text.style.TextOverflow
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.ui.res.stringResource

// --- word puzzles (feat/puzzles-word) --- shared UI for the word games

/** Feedback colours. Text colours are chosen for >= 4.5:1 contrast; state is also announced and marked with a glyph. */
object WordPuzzleColors {
    val correct = Color(0xFF1E8E5A)
    val present = Color(0xFFFFB020)
    val absent = Color(0xFF6B6B7B)
    val onCorrect = Color.White
    val onPresent = Color(0xFF231B4A)
    val onAbsent = Color.White

    fun container(s: LetterState, neutral: Color): Color = when (s) {
        LetterState.CORRECT -> correct
        LetterState.PRESENT -> present
        LetterState.ABSENT -> absent
        LetterState.UNKNOWN -> neutral
    }

    fun content(s: LetterState, neutral: Color): Color = when (s) {
        LetterState.CORRECT -> onCorrect
        LetterState.PRESENT -> onPresent
        LetterState.ABSENT -> onAbsent
        LetterState.UNKNOWN -> neutral
    }

    fun describe(s: LetterState) = when (s) {
        LetterState.CORRECT -> "correct position"
        LetterState.PRESENT -> "in the word, wrong position"
        LetterState.ABSENT -> "not in the word"
        LetterState.UNKNOWN -> "not guessed yet"
    }

    fun glyph(s: LetterState) = when (s) {
        LetterState.CORRECT -> "✓"
        LetterState.PRESENT -> "•"
        else -> ""
    }
}

/** True when the word page is laid out board-left / controls-right (short, wide screens: landscape phones). */
val LocalWordSideBySide = androidx.compose.runtime.compositionLocalOf { false }

/**
 * Page shell for the word games.
 *
 * [bottomBar] (keyboard + action rows) is PINNED: below the content on portrait, in a right-hand pane on landscape
 * phones. It is measured, not estimated, so it can never be pushed off screen; the [content] gets what is left and
 * scrolls on its own. Without [bottomBar] the whole page scrolls as before.
 */
@Composable
fun WordPuzzleScaffold(
    title: String,
    levelLabel: String,
    onBack: () -> Unit,
    scrollState: androidx.compose.foundation.ScrollState = rememberScrollState(),
    bottomBar: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    BoxWithConstraints(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceVariant)) {
        val headerH = 52.dp
        val viewport = (maxHeight - headerH - 8.dp).coerceAtLeast(200.dp)
        val sideBySide = bottomBar != null && maxHeight < 420.dp && maxWidth > maxHeight * 1.3f
        Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp).heightIn(min = headerH), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back), tint = MaterialTheme.colorScheme.onSurface)
                }
                Text(
                    title, modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
                    fontSize = 20.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(levelLabel, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                TutorialHelpButton() // "?" only for games with a step tutorial (LocalTutorialHelp)
            }
            androidx.compose.runtime.CompositionLocalProvider(
                LocalWordViewport provides viewport,
                LocalWordSideBySide provides sideBySide
            ) {
                when {
                    bottomBar == null -> Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(scrollState).padding(horizontal = 12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) { content(); Spacer(Modifier.height(8.dp)) }
                    sideBySide -> Row(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(scrollState), horizontalAlignment = Alignment.CenterHorizontally) { content(); Spacer(Modifier.height(8.dp)) }
                        Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) { bottomBar(); Spacer(Modifier.height(8.dp)) }
                    }
                    else -> {
                        Column(
                            Modifier.weight(1f).fillMaxWidth().verticalScroll(scrollState).padding(horizontal = 12.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) { content(); Spacer(Modifier.height(4.dp)) }
                        Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) { bottomBar() }
                    }
                }
            }
        }
    }
}

/** One key. The whole cell is the touch target; the visible key is inset. */
@Composable
fun WordKey(
    label: String, description: String, weight: Float, enabled: Boolean,
    container: Color, contentColor: Color, onClick: () -> Unit, rowModifier: Modifier = Modifier,
    scope: RowScope, height: Dp = 54.dp
) {
    with(scope) {
        Box(
            modifier = rowModifier
                .weight(weight)
                .height(height)
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
                .padding(horizontal = 2.dp, vertical = 3.dp)
                .semantics { contentDescription = description },
            contentAlignment = Alignment.Center
        ) {
            Box(
                Modifier.fillMaxSize().clip(RoundedCornerShape(8.dp)).background(container),
                contentAlignment = Alignment.Center
            ) {
                // Keys have a fixed size: ignore the system font scale, and use a smaller face for words (ENTER, ADD)
                // so the label is never cut to "ENT".
                com.kreativekoala.riddleverse.ui.CappedFontScale(1.0f) {
                    Text(
                        label, color = contentColor, fontWeight = FontWeight.Bold,
                        fontSize = if (label.length > 1) 12.sp else 16.sp, maxLines = 1, softWrap = false
                    )
                }
            }
        }
    }
}

/**
 * On-screen QWERTY keyboard (no system IME). 10 keys across cannot all be 48dp wide on a 360dp phone,
 * so keys are 54dp tall and as wide as the screen allows (>= ~31dp, whole cell is tappable).
 */
@Composable
fun WordKeyboard(
    keyStates: Map<Char, LetterState>, enabled: Boolean,
    onLetter: (Char) -> Unit, onDelete: () -> Unit, onEnter: () -> Unit, enterLabel: String = stringResource(R.string.xb_enter), showActions: Boolean = true,
    keyHeight: Dp = 54.dp
) {
    val neutral = MaterialTheme.colorScheme.surface
    val onNeutral = MaterialTheme.colorScheme.onSurface
    val rows = listOf("qwertyuiop", "asdfghjkl", "zxcvbnm")
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        rows.forEachIndexed { idx, letters ->
            Row(Modifier.fillMaxWidth().padding(horizontal = if (idx == 1) 14.dp else 0.dp)) {
                if (idx == 2 && showActions) WordKey(enterLabel, stringResource(R.string.submit), 1.6f, enabled, MaterialTheme.colorScheme.primary,
                    MaterialTheme.colorScheme.onPrimary, onEnter, scope = this, height = keyHeight)
                letters.forEach { c ->
                    val st = keyStates[c] ?: LetterState.UNKNOWN
                    WordKey(
                        c.uppercase(), "${c.uppercase()}, ${WordPuzzleColors.describe(st)}", 1f, enabled,
                        WordPuzzleColors.container(st, neutral), WordPuzzleColors.content(st, onNeutral),
                        { onLetter(c) }, scope = this, height = keyHeight
                    )
                }
                if (idx == 2 && showActions) WordKey("⌫", stringResource(R.string.browse_delete), 1.6f, enabled, neutral, onNeutral, onDelete, scope = this, height = keyHeight)
            }
        }
    }
}

@Composable
fun WordPuzzleMessage(text: String) {
    Box(Modifier.fillMaxWidth().heightIn(min = 28.dp), contentAlignment = Alignment.Center) {
        if (text.isNotEmpty()) {
            Text(
                text, textAlign = TextAlign.Center, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(MaterialTheme.colorScheme.surface)
                    .padding(horizontal = 12.dp, vertical = 6.dp)
                    .semantics { liveRegionPolite() }
            )
        }
    }
}

private fun androidx.compose.ui.semantics.SemanticsPropertyReceiver.liveRegionPolite() {
    liveRegion = LiveRegionMode.Polite
}

/** Called when a result card appears, so a result counts even if the player leaves without tapping Continue. */
val LocalWordResult = androidx.compose.runtime.compositionLocalOf<(Boolean, Int) -> Unit> { { _, _ -> } }

/** Shared end-of-puzzle card: outcome, detail lines, optional share, and the Continue button that reports completion once. */
@Composable
fun WordPuzzleResultCard(
    success: Boolean, headline: String, lines: List<String>, score: Int,
    stats: WordPuzzleStatsSnapshot?, shareText: String?, continueLabel: String = stringResource(R.string.continue_label), onContinue: () -> Unit
) {
    val context = LocalContext.current
    val report = LocalWordResult.current
    androidx.compose.runtime.LaunchedEffect(Unit) { report(success, score) }
    Card(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(2.dp, if (success) WordPuzzleColors.correct else MaterialTheme.colorScheme.error)
    ) {
        Column(Modifier.padding(16.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(headline, fontSize = 22.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.semantics { liveRegionPolite() })
            lines.forEach {
                Text(it, fontSize = 15.sp, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (success) Text(stringResource(R.string.xb_plus_points, score), fontSize = 16.sp, fontWeight = FontWeight.Bold, color = WordPuzzleColors.correct)
            if (stats != null) {
                Spacer(Modifier.height(8.dp))
                Text(
                    "Played ${stats.played}   Won ${stats.winPercent}%   Streak ${stats.streak}   Best ${stats.bestStreak}",
                    fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center
                )
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (shareText != null) {
                    OutlinedButton(onClick = { shareWordPuzzleText(context, shareText) }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(stringResource(R.string.share))
                    }
                }
                Button(onClick = onContinue, modifier = Modifier.heightIn(min = 48.dp)) { Text(continueLabel) }
            }
        }
    }
}

fun shareWordPuzzleText(context: Context, text: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
    }
    val chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try { context.startActivity(chooser) } catch (_: Exception) { }
}

/** Plain bordered chip button with a >= 48dp touch target. */
@Composable
fun WordActionButton(label: String, description: String = label, enabled: Boolean = true, isHint: Boolean = false, onClick: () -> Unit) {
    val reportHint = LocalPuzzleHint.current // hint buttons say so, for the `hint` event
    OutlinedButton(
        onClick = { if (isHint) reportHint(); onClick() }, enabled = enabled,
        modifier = Modifier.heightIn(min = 48.dp).semantics { contentDescription = description },
        shape = RoundedCornerShape(12.dp)
    ) { Text(label, fontSize = 14.sp, maxLines = 1) }
}

internal fun Modifier.wordTileBorder(color: Color, shape: androidx.compose.ui.graphics.Shape = RoundedCornerShape(8.dp)) = this.border(2.dp, color, shape)
