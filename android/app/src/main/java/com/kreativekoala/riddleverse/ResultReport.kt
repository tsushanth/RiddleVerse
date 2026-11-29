package com.kreativekoala.riddleverse

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

/**
 * With the result_telemetry flag on, a result is reported when its card or dialog appears (as the word games already do),
 * not only when Continue is tapped. A player who wins, then closes the app or loses the process at the dialog, otherwise
 * leaves a start with no result. The tracker drops the second report of the same result.
 */
@Composable
fun ProvideResultReport(puzzle: Puzzle, typeName: String?, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val on = remember { PrefsFlagStore.isOn(context, GameFixFlags.Flag.RESULT_TELEMETRY) }
    if (!on) { content(); return }
    CompositionLocalProvider(
        LocalWordResult provides { success, score -> PuzzleEvents.puzzleFinished(puzzle, typeName, success, score) }
    ) { content() }
}
