package com.kreativekoala.riddleverse

import android.content.Context
import com.google.android.gms.tasks.Tasks
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** The signed-in player's bearer token: the Firebase ID token, else the Supabase-fallback session's. Blocking; call off main. */
object AccountToken {
    fun bearer(context: Context?): String? {
        val user = FirebaseReady.currentUser()
        if (user != null) return runCatching { Tasks.await(user.getIdToken(false), 10, TimeUnit.SECONDS).token }.getOrNull()
        return context?.let { com.kreativekoala.riddleverse.auth.SupabaseAuth.supabaseOnlyAccessToken(it.applicationContext) }
    }
}

/**
 * "Leaderboard name" input rules, the same as the server's (web/backend/services/leaderboardNames.js): 2..20 characters,
 * letters (any script), digits, spaces and . _ ' -, starting with a letter or digit. The field drops anything else as it is
 * typed, so it never needs an error message. Pure, so JVM tests check it.
 */
object LeaderboardNameRules {
    const val MAX = 20
    private val disallowed = Regex("[^\\p{L}\\p{M}\\p{N} ._'-]")
    private val leading = Regex("^[^\\p{L}\\p{N}]+")

    fun clean(input: String): String {
        val kept = java.text.Normalizer.normalize(input, java.text.Normalizer.Form.NFC)
            .replace(disallowed, "").replace(Regex("\\s+"), " ").replace(leading, "")
        val cps = kept.codePoints().toArray()
        return if (cps.size <= MAX) kept else String(cps, 0, MAX)
    }

    /** Ready to send: "" (clears the choice) or 2..20 characters after trimming; null when not. */
    fun savable(input: String): String? {
        val t = clean(input).trim()
        val n = t.codePointCount(0, t.length)
        return if (n == 0 || n in 2..MAX) t else null
    }
}

/** GET / POST https://puzzleverseai.com/api/leaderboard/name with the account token. Blocking; call off main. */
object LeaderboardNameApi {
    private const val URL = "https://puzzleverseai.com/api/leaderboard/name"

    data class Current(val name: String?, val defaultName: String?)

    fun load(context: Context): Current? {
        val token = AccountToken.bearer(context) ?: return null
        return runCatching {
            val req = Request.Builder().url(URL).header("Authorization", "Bearer $token").build()
            FailureReporterInterceptor.newClient().newCall(req).execute().use { r ->
                if (!r.isSuccessful) return null
                val j = JSONObject(r.body?.string() ?: return null)
                Current(j.optString("name").takeIf { !j.isNull("name") && it.isNotBlank() }, j.optString("defaultName").takeIf { it.isNotBlank() })
            }
        }.getOrNull()
    }

    /** The saved name ("" when cleared), or null when the server refused it or could not be reached. */
    fun save(context: Context, name: String): String? {
        val token = AccountToken.bearer(context) ?: return null
        return runCatching {
            val body = JSONObject().put("name", name).toString().toRequestBody("application/json".toMediaType())
            val req = Request.Builder().url(URL).header("Authorization", "Bearer $token").post(body).build()
            FailureReporterInterceptor.newClient().newCall(req).execute().use { r ->
                if (!r.isSuccessful) return null
                val j = JSONObject(r.body?.string() ?: return null)
                if (!j.optBoolean("success")) null else if (j.isNull("name")) "" else j.optString("name")
            }
        }.getOrNull()
    }
}
