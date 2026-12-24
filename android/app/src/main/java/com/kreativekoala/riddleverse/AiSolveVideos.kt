package com.kreativekoala.riddleverse

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import okhttp3.Request
import org.json.JSONObject

/**
 * "Watch AI solve it" (Android 210, owner request): a link next to each game's tutorial / in-play help that opens a
 * YouTube video of the game being solved.
 *
 * The videos live in a small static JSON map {puzzleType: youtubeUrl} served from the website
 * (web/frontend/public/ai-solve-videos.json -> https://puzzleverseai.com/ai-solve-videos.json), so videos can be added
 * after a release with no new build. Never Firestore (free tier, must never be scanned). The map is cached for 24 h;
 * any failure keeps the last good copy, and with no copy there is simply no link. Only https youtube.com / youtu.be
 * URLs are accepted.
 */
object AiSolveVideos {
    const val URL = "https://puzzleverseai.com/ai-solve-videos.json"
    const val TTL_MS = 24 * 3600 * 1000L
    private const val PREFS = "ai_solve_videos"
    private const val K_BODY = "body"
    private const val K_AT = "fetched_at"

    private var videos by mutableStateOf<Map<String, String>>(emptyMap())
    @Volatile private var loaded = false

    /** Loads the cached map, then refetches it when older than 24 h. Background thread only. Never throws. */
    fun refresh(c: Context, fetch: (String) -> String? = ::download) {
        try {
            val p = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            if (!loaded) {
                p.getString(K_BODY, null)?.let { videos = parse(it) }
                loaded = true
            }
            if (System.currentTimeMillis() - p.getLong(K_AT, 0L) < TTL_MS) return
            val body = fetch(URL)
            // A failed fetch keeps the last good map; the timestamp moves anyway so a dead endpoint is not hammered.
            val e = p.edit().putLong(K_AT, System.currentTimeMillis())
            if (body != null) {
                val map = parse(body)
                e.putString(K_BODY, body)
                videos = map
            }
            e.apply()
        } catch (_: Throwable) { }
    }

    private fun download(url: String): String? = try {
        HttpClientProvider.client.newCall(Request.Builder().url(url).build()).execute().use {
            if (it.isSuccessful) it.body?.string()?.take(64 * 1024) else null
        }
    } catch (_: Throwable) { null }

    /** The video for [puzzleType] (catalog or dispatch key), or null when there is none yet. */
    fun urlFor(puzzleType: String?): String? {
        val t = puzzleType?.trim()?.lowercase().orEmpty()
        if (t.isEmpty()) return null
        val map = videos
        // The older tutorial key too (anagram -> jumbleinput): step tutorials changed the dispatch key of some games.
        return map[t] ?: map[TutorialRegistry.dispatchKey(t)] ?: TutorialRegistry.ALIASES[t]?.let { map[it] }
    }

    /** Parses the JSON map, keeping only allowed YouTube URLs. Bad JSON gives an empty map. */
    internal fun parse(body: String): Map<String, String> = try {
        val o = JSONObject(body)
        buildMap {
            for (k in o.keys()) {
                val v = o.optString(k, "")
                if (isAllowed(v)) put(k.trim().lowercase(), v.trim())
            }
        }
    } catch (_: Throwable) { emptyMap() }

    private val HOSTS = setOf("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be")

    /** Only https links to youtube.com / youtu.be (no other scheme, host, user info or port). */
    internal fun isAllowed(url: String?): Boolean {
        val u = url?.trim().orEmpty()
        if (u.isEmpty() || u.length > 300 || u.any { it.isWhitespace() }) return false
        return try {
            val uri = java.net.URI(u)
            uri.scheme == "https" && uri.host?.lowercase() in HOSTS && uri.userInfo == null && uri.port == -1
        } catch (_: Throwable) { false }
    }

    /** Test hook. */
    internal fun setForTest(map: Map<String, String>) { videos = map; loaded = true }
}

/** The game whose tutorial is open and how it was opened ("tutorial" or "help"), for [WatchAiSolveLink]. */
data class AiSolveContext(val puzzleType: String, val entry: String)

/** Provided around tutorial screens; SimpleTutorialScreen and the step tutorial show the link when it is set. */
val LocalAiSolve = compositionLocalOf<AiSolveContext?> { null }

/** Tutorial sources (start, daily, in_game, help) to the link's entry: only a tutorial reopened with "?" is help. */
fun aiSolveEntry(source: String): String = if (source == "help") "help" else "tutorial"

/** "▶ Watch AI solve it": hidden when the game has no video yet. Opens YouTube (the app when installed, else the browser). */
@Composable
fun WatchAiSolveLink(
    puzzleType: String?,
    entry: String,
    color: Color = Color.White,
    modifier: Modifier = Modifier
) {
    val url = AiSolveVideos.urlFor(puzzleType) ?: return
    val context = LocalContext.current
    TextButton(
        onClick = { openAiSolveVideo(context, puzzleType!!, entry, url) },
        modifier = modifier.heightIn(min = 48.dp)
    ) {
        Text(stringResource(R.string.ai_solve_watch), color = color, fontSize = 15.sp, fontWeight = FontWeight.Bold)
    }
}

internal fun openAiSolveVideo(context: Context, puzzleType: String, entry: String, url: String) {
    if (!AiSolveVideos.isAllowed(url)) return
    PuzzleEvents.aiSolveVideoOpened(puzzleType, entry)
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
    } catch (_: Throwable) { }
}

/**
 * Tutorials with their own interactive layout (not SimpleTutorialScreen / StepTutorialScreen), keyed by dispatch key.
 * Their card has no room for the "Watch AI solve it" link, so these games show it as a play button under the in-play
 * "?" instead. `AiSolveVideosTest` fails when this list and PuzzleTutorial.kt disagree.
 */
object PuzzleTutorialLayout {
    val INTERACTIVE: Set<String> = setOf(
        "imagepuzzle", "crypto", "wordsnake", "mathestimation", "division", "conversion", "discounts",
        "memorysquares", "synonyms", "antonyms", "antonymballoon", "crossword", "pinballdeflector",
    )

    fun isInteractive(type: String?): Boolean {
        val t = type?.trim()?.lowercase().orEmpty()
        return t in INTERACTIVE || TutorialRegistry.dispatchKey(t) in INTERACTIVE
    }
}
