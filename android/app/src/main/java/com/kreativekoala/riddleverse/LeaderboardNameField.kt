package com.kreativekoala.riddleverse

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Settings > Profile: "Leaderboard name" (hint "Shown to other players"; owner-approved wording, 2026-12-25). Saved when the
 * field loses focus or on Done; the global leaderboard then shows it instead of the account name. Signed-in players only.
 * Characters the server refuses are dropped as they are typed, so there is no error message; a refused or failed save puts
 * the last saved name back.
 */
@Composable
fun LeaderboardNameField() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var value by remember { mutableStateOf("") }
    var saved by remember { mutableStateOf("") }
    var placeholder by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var justSaved by remember { mutableStateOf(false) }
    var hadFocus by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        val current = withContext(Dispatchers.IO) { LeaderboardNameApi.load(context) } ?: return@LaunchedEffect
        saved = current.name.orEmpty()
        value = saved
        placeholder = current.defaultName.orEmpty()
    }

    fun save() {
        val name = LeaderboardNameRules.savable(value)
        if (name == null || name == saved) { value = saved; return }
        saving = true
        scope.launch {
            val result = withContext(Dispatchers.IO) { LeaderboardNameApi.save(context, name) }
            saving = false
            if (result != null) {
                saved = result
                value = result
                justSaved = true
                delay(1500)
                justSaved = false
            } else {
                value = saved
            }
        }
    }

    OutlinedTextField(
        value = value,
        onValueChange = { value = LeaderboardNameRules.clean(it) },
        label = { Text(stringResource(R.string.leaderboard_name_label)) },
        supportingText = { Text(stringResource(R.string.leaderboard_name_hint)) },
        placeholder = { if (placeholder.isNotEmpty()) Text(placeholder) },
        leadingIcon = { Icon(Icons.Default.EmojiEvents, contentDescription = null) },
        trailingIcon = {
            Box(Modifier.size(24.dp)) {
                if (saving) CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                else if (justSaved) Icon(Icons.Default.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
            }
        },
        singleLine = true,
        enabled = !saving,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, bottom = 12.dp)
            .onFocusChanged { state ->
                if (hadFocus && !state.isFocused) save()
                hadFocus = state.isFocused
            }
    )
}
