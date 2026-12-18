package com.kreativekoala.riddleverse.lifecycle

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.kreativekoala.riddleverse.R
import com.kreativekoala.usersignal.Answer
import kotlinx.coroutines.delay

private val RETURN_LABELS = mapOf(
    "was_broken" to R.string.rv_return_was_broken,
    "forgot" to R.string.rv_return_forgot,
    "other_app" to R.string.rv_return_other_app,
    "busy" to R.string.rv_return_busy,
)

/**
 * Shows "Welcome back. What kept you away?" when [FeedbackSignals] holds a granted prompt. Asks for it 25 seconds after Home
 * appears (the kit keeps a session's first 20 seconds quiet). One tap answers; "Not now" or tapping outside dismisses (the kit
 * then snoozes the form).
 */
@Composable
fun ReturnCheckInHost() {
    val context = LocalContext.current
    LaunchedEffect(Unit) {
        delay(25_000)
        FeedbackSignals.maybeRequestReturn(context)
    }
    val handle by FeedbackSignals.pending.collectAsState()
    val h = handle ?: return
    AlertDialog(
        onDismissRequest = { h.dismiss(); FeedbackSignals.finished(h) },
        title = { Text(stringResource(R.string.rv_return_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (id in RiddleVerseSignals.RETURN_OPTIONS) {
                    val label = RETURN_LABELS[id] ?: continue
                    OutlinedButton(
                        onClick = { h.answer(Answer(chips = listOf(id))); FeedbackSignals.finished(h) },
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(stringResource(label)) }
                }
            }
        },
        confirmButton = {},
        dismissButton = {
            TextButton(onClick = { h.dismiss(); FeedbackSignals.finished(h) }) { Text(stringResource(R.string.guest_save_not_now)) }
        },
    )
}
