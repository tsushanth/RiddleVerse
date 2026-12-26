package com.kreativekoala.riddleverse.lifecycle

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.kreativekoala.riddleverse.R

/** Labels of [RiddleVerseSignals.SETTINGS_OPTIONS], in the same order. */
internal val SETTINGS_LABELS = mapOf(
    "too_hard" to R.string.rv_fb_too_hard,
    "too_easy" to R.string.rv_fb_too_easy,
    "not_enough_new" to R.string.rv_fb_not_enough_new,
    "hints" to R.string.rv_fb_hints,
    "too_many_popups" to R.string.rv_fb_popups,
    "something_broke" to R.string.rv_fb_broke,
    "other" to R.string.rv_fb_other,
)

/** Most characters kept from the optional box (the kit trims and caps notes again before sending). */
private const val NOTE_MAX = 500

/**
 * "What is not working for you?" from Settings > "Send feedback" ([FeedbackSignals.onSettingsRow]). Pick one reason, optionally
 * type more, then Submit. "Not now" or tapping outside dismisses. Answers go to our server (exit form `exit_settings`).
 */
@Composable
fun SettingsFeedbackHost() {
    val handle by FeedbackSignals.settings.collectAsState()
    val h = handle ?: return
    var chosen by remember(h) { mutableStateOf<String?>(null) }
    var note by remember(h) { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = { FeedbackSignals.dismissSettings(h) },
        title = { Text(stringResource(R.string.rv_fb_question)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Column(Modifier.selectableGroup()) {
                    for (id in RiddleVerseSignals.SETTINGS_OPTIONS) {
                        val label = SETTINGS_LABELS[id] ?: continue
                        Row(
                            Modifier.fillMaxWidth().selectable(selected = chosen == id, role = Role.RadioButton, onClick = { chosen = id }),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            RadioButton(selected = chosen == id, onClick = null)
                            Text(stringResource(label), Modifier.padding(start = 8.dp))
                        }
                    }
                }
                OutlinedTextField(
                    value = note, onValueChange = { note = it.take(NOTE_MAX) },
                    label = { Text(stringResource(R.string.rv_fb_note_label)) },
                    modifier = Modifier.fillMaxWidth(), minLines = 2, maxLines = 4,
                )
            }
        },
        confirmButton = {
            TextButton(enabled = chosen != null, onClick = { chosen?.let { FeedbackSignals.answerSettings(h, it, note) } }) {
                Text(stringResource(R.string.submit))
            }
        },
        dismissButton = {
            TextButton(onClick = { FeedbackSignals.dismissSettings(h) }) { Text(stringResource(R.string.guest_save_not_now)) }
        },
    )
}
