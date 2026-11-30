package com.kreativekoala.riddleverse

import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.focus.onFocusEvent
import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import android.util.Log
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.foundation.BorderStroke
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.graphics.Color
import com.kreativekoala.riddleverse.ui.theme.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Request
import org.json.JSONObject
import java.io.ByteArrayOutputStream

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
fun GameCreationScreen(
    context: android.content.Context,
    generationVM: GameGenerationViewModel = androidx.lifecycle.viewmodel.compose.viewModel(),
    initialTab: Int = 1
) {
    val TAG = "GameCreation"
    var selectedTab by remember { mutableIntStateOf(initialTab) } // Default to Explore tab
    var promptText by remember { mutableStateOf("") }
    var isListening by remember { mutableStateOf(false) }
    var notifyConfirmed by remember { mutableStateOf(false) }
    var selectedImageBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var selectedImageBase64 by remember { mutableStateOf<String?>(null) }
    var showCoinStore by remember { mutableStateOf(false) }
    var showSubscriptionDialog by remember { mutableStateOf(false) }
    val coinManager = remember { CoinManager.shared }
    val coroutineScope = rememberCoroutineScope()

    val speechHelper = remember { SpeechRecognizerHelper(context) }

    // Keep screen on during generation to prevent SSE connection loss
    val view = LocalView.current
    DisposableEffect(generationVM.isGenerating) {
        if (generationVM.isGenerating) view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }

    // Permission launcher for microphone
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            speechHelper.startListening(
                onResult = { text -> promptText = text },
                onError = { err -> Log.e(TAG, "Speech error: $err") },
                onListening = { listening -> isListening = listening }
            )
        }
    }

    // Image picker launcher
    val imagePickerLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        if (uri != null) {
            coroutineScope.launch(Dispatchers.IO) {
                try {
                    val inputStream = context.contentResolver.openInputStream(uri)
                    val original = BitmapFactory.decodeStream(inputStream)
                    inputStream?.close()
                    if (original != null) {
                        // Resize to max 1024px on longest side
                        val maxDim = 1024
                        val scale = if (original.width > original.height) {
                            maxDim.toFloat() / original.width
                        } else {
                            maxDim.toFloat() / original.height
                        }.coerceAtMost(1f)
                        val resized = if (scale < 1f) {
                            Bitmap.createScaledBitmap(
                                original,
                                (original.width * scale).toInt(),
                                (original.height * scale).toInt(),
                                true
                            )
                        } else original
                        // Compress to JPEG
                        val baos = ByteArrayOutputStream()
                        resized.compress(Bitmap.CompressFormat.JPEG, 70, baos)
                        val base64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
                        withContext(Dispatchers.Main) {
                            selectedImageBitmap = resized
                            selectedImageBase64 = base64
                        }
                        Log.d(TAG, "Image selected: ${resized.width}x${resized.height}, ${baos.size()} bytes")
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to process image", e)
                }
            }
        }
    }

    data class Suggestion(val label: String, val prompt: String)

    // Fallback suggestions in case API is unreachable
    val fallbackSuggestions = listOf(
        Suggestion(stringResource(R.string.create_idea_snake_label), stringResource(R.string.create_idea_snake_prompt)),
        Suggestion(stringResource(R.string.create_idea_brick_label), stringResource(R.string.create_idea_brick_prompt)),
        Suggestion(stringResource(R.string.create_idea_memory_label), stringResource(R.string.create_idea_memory_prompt)),
        Suggestion(stringResource(R.string.create_idea_whack_label), stringResource(R.string.create_idea_whack_prompt)),
        Suggestion(stringResource(R.string.create_idea_space_label), stringResource(R.string.create_idea_space_prompt)),
        Suggestion(stringResource(R.string.create_idea_trivia_label), stringResource(R.string.create_idea_trivia_prompt))
    )

    var suggestions by remember { mutableStateOf(fallbackSuggestions) }

    // Fetch dynamic suggestions from server
    LaunchedEffect(Unit) {
        withContext(Dispatchers.IO) {
            try {
                val appLanguage = ContentLanguage.current()
                val request = Request.Builder()
                    .url("https://puzzleverseai.com/api/game-creation/suggestions?count=6&lang=$appLanguage")
                    .get()
                    .build()
                val response = HttpClientProvider.client.newCall(request).execute()
                val body = response.body?.string()
                response.close()
                if (body != null) {
                    val json = JSONObject(body)
                    val arr = json.optJSONArray("suggestions")
                    // A row of chips is in one language. The server says which one it is; chips in any other language
                    // (an older server answers in English) are ignored and the localized fallback chips stay.
                    val sameLanguage = json.optString("language", ContentLanguage.DEFAULT) == appLanguage
                    if (sameLanguage && arr != null && arr.length() > 0) {
                        val fetched = (0 until arr.length()).map { i ->
                            val s = arr.getJSONObject(i)
                            Suggestion(s.optString("label", ""), s.optString("prompt", ""))
                        }.filter { it.label.isNotEmpty() && it.prompt.isNotEmpty() }
                        if (fetched.isNotEmpty()) {
                            withContext(Dispatchers.Main) { suggestions = fetched }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Failed to fetch suggestions, using defaults", e)
            }
        }
    }

    // Prompt quality helpers
    val trimmedLength = promptText.trim().length
    val qualityLevel = when {
        trimmedLength == 0 -> 0
        trimmedLength < 30 -> 0
        trimmedLength < 80 -> 1
        trimmedLength < 150 -> 2
        else -> 3
    }
    val qualityColor = when (qualityLevel) {
        0 -> if (promptText.isEmpty()) RvInkSoft else RvError
        1 -> RvViolet
        2 -> Color.Yellow
        else -> RvSuccessEdge
    }
    val qualityLabel = when (qualityLevel) {
        0 -> if (promptText.isEmpty()) "0/500" else stringResource(R.string.browse_remix_quality_too_short)
        1 -> stringResource(R.string.browse_remix_quality_basic)
        2 -> stringResource(R.string.browse_remix_quality_good)
        else -> stringResource(R.string.browse_remix_quality_great)
    }
    val qualityProgress = (trimmedLength.toFloat() / 150f).coerceAtMost(1f)
    val qualityHint = when (qualityLevel) {
        0 -> stringResource(R.string.browse_remix_tip_describe)
        1 -> stringResource(R.string.browse_remix_tip_add_detail)
        else -> ""
    }

    DisposableEffect(Unit) {
        onDispose { speechHelper.destroy() }
    }

    // Preview is handled at HomeScreen level for true fullscreen

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(RvCanvas)
            .statusBarsPadding()
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Tab row
            TabRow(
                selectedTabIndex = selectedTab,
                containerColor = RvCanvas,
                contentColor = RvInk,
                divider = {}
            ) {
                Tab(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    text = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.create), fontWeight = if (selectedTab == 0) FontWeight.Bold else FontWeight.Normal)
                            Spacer(modifier = Modifier.width(4.dp))
                            Surface(
                                shape = RoundedCornerShape(4.dp),
                                color = RvError
                            ) {
                                Text(
                                    text = stringResource(R.string.home_new_badge),
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = RvOnTone,
                                    modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp)
                                )
                            }
                        }
                    },
                    selectedContentColor = RvViolet,
                    unselectedContentColor = RvInkSoft
                )
                Tab(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    text = { Text(stringResource(R.string.explore), fontWeight = if (selectedTab == 1) FontWeight.Bold else FontWeight.Normal) },
                    selectedContentColor = RvViolet,
                    unselectedContentColor = RvInkSoft
                )
            }

            if (selectedTab == 1) {
                GameBrowseContent(context)
            } else {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(20.dp))

            // Header
            Text(
                text = stringResource(R.string.create_a_game),
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold,
                color = RvInk
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = stringResource(R.string.describe_game_prompt),
                fontSize = 14.sp,
                color = RvInkSoft,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(24.dp))

            // Input field: scrolls itself above the keyboard when focused
            val promptBringIntoView = remember { androidx.compose.foundation.relocation.BringIntoViewRequester() }
            OutlinedTextField(
                value = promptText,
                onValueChange = { if (it.length <= 500) promptText = it },
                placeholder = { Text(stringResource(R.string.describe_game_placeholder), color = RvInkSoft) },
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 120.dp)
                    .bringIntoViewRequester(promptBringIntoView)
                    .onFocusEvent { f ->
                        if (f.isFocused) coroutineScope.launch { kotlinx.coroutines.delay(300); promptBringIntoView.bringIntoView() }
                    },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = RvInk,
                    unfocusedTextColor = RvInk,
                    focusedBorderColor = RvViolet,
                    unfocusedBorderColor = RvOutline,
                    cursorColor = RvViolet
                ),
                shape = RoundedCornerShape(16.dp)
            )

            // Voice + image + quality indicator row
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                // Voice button
                Surface(
                    modifier = Modifier.clickable {
                        if (isListening) {
                            speechHelper.stopListening()
                            isListening = false
                        } else {
                            val hasPerm = ContextCompat.checkSelfPermission(
                                context, Manifest.permission.RECORD_AUDIO
                            ) == PackageManager.PERMISSION_GRANTED
                            if (hasPerm) {
                                speechHelper.startListening(
                                    onResult = { text -> promptText = text },
                                    onError = { err -> Log.e(TAG, "Speech error: $err") },
                                    onListening = { listening -> isListening = listening }
                                )
                            } else {
                                permissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                            }
                        }
                    },
                    shape = CircleShape,
                    color = if (isListening) RvError.copy(alpha = 0.2f) else RvSurface
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (isListening) Icons.Default.Mic else Icons.Default.MicOff,
                            contentDescription = stringResource(R.string.browse_remix_voice),
                            tint = if (isListening) RvError else RvViolet,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = if (isListening) stringResource(R.string.browse_remix_listening) else stringResource(R.string.browse_remix_voice),
                            fontSize = 12.sp,
                            color = RvInkSoft
                        )
                    }
                }

                // Image attachment button
                Surface(
                    modifier = Modifier.clickable {
                        imagePickerLauncher.launch("image/*")
                    },
                    shape = CircleShape,
                    color = if (selectedImageBase64 != null) RvViolet.copy(alpha = 0.2f) else RvSurface
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Default.Image,
                            contentDescription = stringResource(R.string.browse_remix_attach_image),
                            tint = RvViolet,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = if (selectedImageBase64 != null) stringResource(R.string.browse_remix_image_added) else stringResource(R.string.browse_remix_reference),
                            fontSize = 12.sp,
                            color = RvInkSoft
                        )
                    }
                }
                } // end left row

                // Quality indicator
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .background(qualityColor, CircleShape)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = qualityLabel,
                        fontSize = 11.sp,
                        color = qualityColor
                    )
                }
            }

            // Quality progress bar
            if (promptText.isNotEmpty()) {
                Spacer(modifier = Modifier.height(6.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(3.dp)
                        .background(RvSurface, RoundedCornerShape(2.dp))
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(qualityProgress)
                            .height(3.dp)
                            .background(qualityColor, RoundedCornerShape(2.dp))
                    )
                }

                if (qualityLevel < 2 && qualityHint.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = qualityHint,
                        fontSize = 11.sp,
                        color = RvInkSoft
                    )
                }
            }

            // Image preview thumbnail
            if (selectedImageBitmap != null) {
                Spacer(modifier = Modifier.height(12.dp))
                Box(
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .background(RvSurface, RoundedCornerShape(16.dp))
                            .padding(8.dp)
                    ) {
                        Image(
                            bitmap = selectedImageBitmap!!.asImageBitmap(),
                            contentDescription = stringResource(R.string.reference_image),
                            modifier = Modifier
                                .size(56.dp)
                                .clip(RoundedCornerShape(16.dp)),
                            contentScale = ContentScale.Crop
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.reference_image),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = RvInk
                            )
                            Text(
                                text = stringResource(R.string.browse_remix_image_context),
                                fontSize = 11.sp,
                                color = RvInkSoft
                            )
                        }
                        IconButton(
                            onClick = {
                                selectedImageBitmap = null
                                selectedImageBase64 = null
                            },
                            modifier = Modifier.size(28.dp)
                        ) {
                            Icon(
                                Icons.Default.Close,
                                contentDescription = stringResource(R.string.create_remove_image),
                                tint = RvInkSoft,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            // Suggestion chips
            Text(
                text = stringResource(R.string.try_these_ideas),
                fontSize = 12.sp,
                color = RvInkSoft,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp)
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                suggestions.forEach { suggestion ->
                    Surface(
                        modifier = Modifier.clickable { promptText = suggestion.prompt },
                        shape = RoundedCornerShape(20.dp),
                        color = RvSurface,
                        border = BorderStroke(1.dp, RvOutline)
                    ) {
                        Text(
                            text = suggestion.label,
                            fontSize = 12.sp,
                            color = RvInk,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(28.dp))

            // Progress card (shown during generation)
            if (generationVM.isGenerating) {
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 16.dp),
                    colors = CardDefaults.cardColors(containerColor = RvSurface),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                color = RvViolet,
                                strokeWidth = 2.dp
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Column {
                                Text(
                                    text = (generationVM.buildPhase ?: UiText.Res(R.string.create_connecting)).asString(),
                                    color = RvInk,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp
                                )
                                generationVM.buildDetail?.let { detail ->
                                    Text(
                                        text = detail.asString(),
                                        color = RvInkSoft,
                                        fontSize = 11.sp
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        // Progress bar
                        LinearProgressIndicator(
                            progress = generationVM.progressPercent / 100f,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp),
                            color = RvViolet,
                            trackColor = RvOutline
                        )

                        Spacer(modifier = Modifier.height(6.dp))

                        // Percentage + ETA
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "${generationVM.progressPercent.toInt()}%",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = RvInk
                            )
                            if (generationVM.estimatedSecondsRemaining > 0) {
                                Text(
                                    text = formatETA(context, generationVM.estimatedSecondsRemaining),
                                    fontSize = 12.sp,
                                    color = RvInkSoft
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        if (notifyConfirmed) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.Center,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("🔔", fontSize = 14.sp)
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    stringResource(R.string.create_notify_confirmed),
                                    fontSize = 12.sp,
                                    color = RvSuccessEdge
                                )
                            }
                        } else {
                            OutlinedButton(
                                onClick = { notifyConfirmed = true },
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(16.dp),
                                border = BorderStroke(1.dp, RvViolet.copy(alpha = 0.5f))
                            ) {
                                Text("\uD83D\uDD14  " + stringResource(R.string.notify_me_when_done), color = RvViolet, fontSize = 13.sp)
                            }
                        }
                    }
                }
            }

            // Generate button
            Button(
                onClick = {
                    notifyConfirmed = false
                    generationVM.startGeneration(prompt = promptText, context = context, imageBase64 = selectedImageBase64)
                },
                enabled = promptText.isNotBlank() && promptText.length <= 500 && !generationVM.isGenerating,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = RvViolet,
                    disabledContainerColor = RvViolet.copy(alpha = 0.4f)
                )
            ) {
                if (generationVM.isGenerating) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        color = RvOnTone,
                        strokeWidth = 2.dp
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(R.string.generating), color = RvOnTone, fontWeight = FontWeight.Bold)
                } else {
                    Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = RvOnTone)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(R.string.generate_game), color = RvOnTone, fontWeight = FontWeight.Bold)
                }
            }

            // Success state: the game was built (and saved server-side when it has an id).
            if (!generationVM.isGenerating && generationVM.errorMessage == null && generationVM.bundleDirPath != null) {
                val readyGameId = generationVM.resultGameId
                Card(
                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                    colors = CardDefaults.cardColors(containerColor = RvSuccess.copy(alpha = 0.15f)),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(Modifier.padding(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("\uD83C\uDF89", fontSize = 24.sp)
                            Spacer(modifier = Modifier.width(12.dp))
                            Column {
                                Text(stringResource(R.string.create_game_ready_title), fontWeight = FontWeight.Bold, fontSize = 16.sp, color = RvInk)
                                Text(
                                    if (readyGameId != null) stringResource(R.string.create_game_saved_community) else stringResource(R.string.create_game_built_locally),
                                    fontSize = 13.sp, color = RvInk
                                )
                            }
                        }
                        Spacer(modifier = Modifier.height(12.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            if (readyGameId != null) {
                                Button(
                                    onClick = { ChromeGameLauncher.launchGame(context, readyGameId, FirebaseAuth.getInstance().currentUser?.uid) },
                                    modifier = Modifier.weight(1f).heightIn(min = 48.dp)
                                ) { Text(stringResource(R.string.play), maxLines = 1) }
                            }
                            OutlinedButton(
                                onClick = { generationVM.clearResult(); promptText = "" },
                                modifier = Modifier.weight(1f).heightIn(min = 48.dp)
                            ) { Text(stringResource(R.string.create_another_game), maxLines = 1, softWrap = false) }
                        }
                        // Share the link to the saved game (its page shows a preview card and a Play button). Hidden until SHARE_LOOP_ENABLED.
                        val shareUrl = if (BuildConfig.SHARE_LOOP_ENABLED) ShareLinks.createdGameUrl(readyGameId) else null
                        if (shareUrl != null) {
                            Spacer(modifier = Modifier.height(8.dp))
                            OutlinedButton(
                                onClick = { ShareLinks.shareText(context, shareUrl, readyGameId, context.getString(R.string.browse_share_game)) },
                                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
                            ) { Text(stringResource(R.string.share), maxLines = 1) }
                        }
                    }
                }
            }

            // Error message
            val currentError = generationVM.errorMessage
            if (currentError != null) {
                // Only server-supplied text is inspected: it is the server that reports the quota case.
                val serverErrorText = (currentError as? UiText.Raw)?.value
                val isQuotaError = serverErrorText != null &&
                        (serverErrorText.contains("usage limit", ignoreCase = true) ||
                                serverErrorText.contains("resets", ignoreCase = true))

                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 12.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = if (isQuotaError)
                            RvViolet.copy(alpha = 0.15f)
                        else
                            RvError.copy(alpha = 0.15f)
                    ),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (isQuotaError) "\u23F0" else "\u26A0\uFE0F",
                            fontSize = 24.sp
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Column {
                            Text(
                                text = if (isQuotaError) stringResource(R.string.create_usage_limit_title) else stringResource(R.string.common_error),
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp,
                                color = RvInk
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = currentError.asString(),
                                fontSize = 13.sp,
                                color = RvInk
                            )
                            if (generationVM.needsSignIn) {
                                TextButton(
                                    onClick = {
                                        Funnel.log(FunnelStep.GUEST_GATE_SIGN_IN, mapOf("feature" to "create_game"))
                                        context.startActivity(GuestGate.signInIntent(context))
                                    },
                                    modifier = Modifier.heightIn(min = 48.dp)
                                ) { Text(stringResource(R.string.common_sign_in_or_create)) }
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(40.dp))
        }
            } // end else (Create tab)
        } // end outer Column

        // Rate limit upsell dialog
        if (generationVM.showRateLimitUpsell) {
            Box(
                modifier = Modifier.fillMaxSize().background(RvScrim).clickable { generationVM.showRateLimitUpsell = false },
                contentAlignment = Alignment.Center
            ) {
                Card(
                    modifier = Modifier.fillMaxWidth().padding(24.dp).clickable(enabled = false) {},
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = RvCanvas)
                ) {
                    Column(
                        modifier = Modifier.padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("\u23F0", fontSize = 44.sp)
                        Spacer(Modifier.height(12.dp))
                        Text(stringResource(R.string.free_generations_used_up), fontWeight = FontWeight.Bold, fontSize = 18.sp, color = RvInk)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            context.resources.getQuantityString(R.plurals.browse_rate_limit_body, generationVM.rateLimitCoinCost, generationVM.rateLimitCoinCost),
                            color = RvInkSoft, fontSize = 14.sp, textAlign = TextAlign.Center
                        )
                        Spacer(Modifier.height(20.dp))

                        if (coinManager.balance >= generationVM.rateLimitCoinCost) {
                            Button(
                                onClick = { generationVM.showRateLimitUpsell = false; generationVM.startGeneration(prompt = promptText, context = context, imageBase64 = selectedImageBase64, useCoins = true) },
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(14.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent),
                                contentPadding = PaddingValues(0.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().background(
                                        brush = androidx.compose.ui.graphics.Brush.horizontalGradient(listOf(RvViolet, RvVioletEdge)),
                                        shape = RoundedCornerShape(14.dp)
                                    ).padding(vertical = 14.dp),
                                    horizontalArrangement = Arrangement.Center,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("\u2B50", fontSize = 16.sp)
                                    Spacer(Modifier.width(8.dp))
                                    Text(context.resources.getQuantityString(R.plurals.browse_use_coins, generationVM.rateLimitCoinCost, generationVM.rateLimitCoinCost), fontWeight = FontWeight.Bold, color = RvOnTone)
                                    Spacer(Modifier.width(8.dp))
                                    Text(stringResource(R.string.browse_coins_available, coinManager.balance), fontSize = 12.sp, color = RvInkSoft)
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                        }

                        Button(
                            onClick = { generationVM.showRateLimitUpsell = false; showCoinStore = true },
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(14.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = RvSky)
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("\uD83D\uDCB0", fontSize = 16.sp)
                                Spacer(Modifier.width(8.dp))
                                Text(stringResource(R.string.buy_coins), fontWeight = FontWeight.SemiBold, color = RvOnTone)
                            }
                        }
                        Spacer(Modifier.height(8.dp))

                        Button(
                            onClick = { generationVM.showRateLimitUpsell = false; showSubscriptionDialog = true },
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(14.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent),
                            contentPadding = PaddingValues(0.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().background(
                                    brush = androidx.compose.ui.graphics.Brush.horizontalGradient(listOf(RvGrape, RvSky)),
                                    shape = RoundedCornerShape(14.dp)
                                ).padding(vertical = 14.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("\uD83D\uDC51", fontSize = 16.sp)
                                Spacer(Modifier.width(8.dp))
                                Column {
                                    Text(stringResource(R.string.subscribe_for_unlimited), fontWeight = FontWeight.SemiBold, color = RvOnTone, fontSize = 14.sp)
                                    Text(stringResource(R.string.get_unlimited_generations), fontSize = 10.sp, color = RvOnTone.copy(alpha = 0.6f))
                                }
                            }
                        }
                        Spacer(Modifier.height(12.dp))

                        TextButton(onClick = { generationVM.showRateLimitUpsell = false }) {
                            Text(stringResource(R.string.maybe_later), color = RvInkSoft)
                        }
                    }
                }
            }
        }

        // Coin store dialog
        if (showCoinStore) {
            AlertDialog(
                onDismissRequest = { showCoinStore = false },
                title = { Text(stringResource(R.string.buy_coins), fontWeight = FontWeight.Bold) },
                text = {
                    Column {
                        CoinManager.COIN_PACKS.forEach { pack ->
                            Button(
                                onClick = {
                                    (context as? android.app.Activity)?.let { activity ->
                                        coinManager.launchPurchase(activity, pack)
                                    }
                                    showCoinStore = false
                                },
                                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                                shape = RoundedCornerShape(16.dp)
                            ) {
                                Text(pack.label)
                            }
                        }
                    }
                },
                confirmButton = {},
                dismissButton = { TextButton(onClick = { showCoinStore = false }) { Text(stringResource(R.string.cancel)) } }
            )
        }

        // Subscription dialog
        if (showSubscriptionDialog) {
            SubscriptionUpgradeDialog(
                paywallContext = "game_creation",
                onDismiss = { showSubscriptionDialog = false },
                onUpgrade = { _ -> showSubscriptionDialog = false }
            )
        }

        // Hard paywall — lifetime free generations used up
        if (generationVM.showHardPaywall) {
            SubscriptionUpgradeDialog(
                paywallContext = "hard_paywall_lifetime_limit",
                onDismiss = { generationVM.showHardPaywall = false },
                onUpgrade = { _ -> generationVM.showHardPaywall = false }
            )
        }
    } // end Box
}

private fun formatETA(context: android.content.Context, seconds: Int): String {
    return if (seconds < 60) {
        context.getString(R.string.create_eta_seconds, seconds)
    } else {
        val min = seconds / 60
        val sec = seconds % 60
        context.getString(R.string.create_eta_minutes, min, sec)
    }
}

private suspend fun saveGame(title: String, bundle: String, prompt: String) {
    withContext(Dispatchers.IO) {
        try {
            val json = JSONObject().apply {
                put("title", title)
                put("bundle", bundle)
                put("creatorId", FirebaseAuth.getInstance().currentUser?.uid ?: "anonymous")
                put("creatorName", FirebaseAuth.getInstance().currentUser?.displayName
                    ?: FirebaseAuth.getInstance().currentUser?.email?.substringBefore("@")
                    ?: "Anonymous")
                put("initialPrompt", prompt)
            }

            val body = json.toString().toRequestBody("application/json".toMediaTypeOrNull())
            val request = Request.Builder()
                .url("https://puzzleverseai.com/api/game-creation/save")
                .addHeader("Content-Type", "application/json")
                .post(body)
                .build()

            HttpClientProvider.client.newCall(request).execute()
        } catch (e: Exception) {
            Log.e("GameCreation", "Save error", e)
        }
    }
}
