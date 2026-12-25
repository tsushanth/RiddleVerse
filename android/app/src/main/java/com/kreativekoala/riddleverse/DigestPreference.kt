package com.kreativekoala.riddleverse

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.messaging.FirebaseMessaging
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Pure rules, JVM-testable. */
object DigestPolicy {
    /** Body of POST /api/push-preferences/digest. [uid] only when the request also carries that account's sign-in. */
    fun payload(optedOut: Boolean, token: String, uid: String?): Map<String, Any> = buildMap {
        put("optedOut", optedOut)
        put("fcmToken", token)
        put("source", "android")
        if (!uid.isNullOrEmpty()) put("userId", uid)
    }

    /**
     * Whether a (new) push token must be told about the setting: always while the digest is off (an opt-out is keyed by
     * token, so a new token would otherwise get the digest again), and whenever the last change never reached the server.
     */
    fun shouldSendForToken(enabled: Boolean, pending: Boolean): Boolean = !enabled || pending
}

/**
 * Settings > Daily puzzle > "New community puzzles": the server's daily push about newly created puzzles
 * (web/backend/services/remixDigestService.js). On by default, saved on the phone; the server keeps the opt-out list
 * (POST /api/push-preferences/digest), by device token and, when signed in, by account.
 */
object DigestPreference {
    private const val TAG = "DigestPreference"
    private const val URL = "https://puzzleverseai.com/api/push-preferences/digest"
    private const val PREFS = "digest_pref_v1"
    private const val K_ENABLED = "enabled"
    /** The last change has not reached the server yet; retried on the next token registration. */
    private const val K_PENDING = "pending"
    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "digest-preference").apply { isDaemon = true } }

    private fun prefs(c: Context): SharedPreferences = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun isEnabled(c: Context): Boolean = prefs(c).getBoolean(K_ENABLED, true)
    private fun isPending(c: Context): Boolean = prefs(c).getBoolean(K_PENDING, false)

    /** Saves the switch and tells the server. Never throws. */
    fun setEnabled(c: Context, enabled: Boolean) {
        prefs(c).edit().putBoolean(K_ENABLED, enabled).putBoolean(K_PENDING, true).apply()
        val app = c.applicationContext
        try {
            val messaging = FirebaseReady.messaging()
            if (messaging == null) { Log.w(TAG, "Firebase unavailable; will retry on the next registration"); return }
            messaging.token.addOnCompleteListener { task ->
                if (task.isSuccessful && !task.result.isNullOrEmpty()) send(app, task.result)
                else Log.w(TAG, "Fetching the push token failed; will retry on the next registration")
            }
        } catch (e: Exception) {
            Log.w(TAG, "Digest preference not sent: ${e.javaClass.simpleName}")
        }
    }

    /** A new or re-registered push token: re-send the opt-out (or a change that never arrived) for it. */
    fun onToken(c: Context, token: String) {
        try {
            if (DigestPolicy.shouldSendForToken(isEnabled(c), isPending(c))) send(c.applicationContext, token)
        } catch (e: Exception) {
            Log.w(TAG, "Digest preference not sent: ${e.javaClass.simpleName}")
        }
    }

    private fun send(app: Context, token: String) {
        io.execute {
            try {
                val enabled = isEnabled(app)
                val user = FirebaseReady.currentUser()
                // The account id goes along only with its sign-in; without one, the device token alone is sent.
                val idToken = if (user != null) runCatching { Tasks.await(user.getIdToken(false), 10, TimeUnit.SECONDS).token }.getOrNull()
                    else com.kreativekoala.riddleverse.auth.SupabaseAuth.supabaseOnlyAccessToken(app) // Supabase-fallback sign-in
                val uid = if (idToken.isNullOrEmpty()) null else (user?.uid ?: FirebaseReady.uid())
                val body = JSONObject(DigestPolicy.payload(!enabled, token, uid)).toString()
                val request = Request.Builder().url(URL)
                    .post(body.toRequestBody("application/json".toMediaType()))
                    .apply { if (uid != null) header("Authorization", "Bearer $idToken") }
                    .build()
                HttpClientProvider.client.newCall(request).execute().use {
                    // Only clear the retry flag if the setting has not changed again since this request was built.
                    if (it.isSuccessful && isEnabled(app) == enabled) prefs(app).edit().putBoolean(K_PENDING, false).apply()
                    if (!it.isSuccessful) Log.w(TAG, "Digest preference answered ${it.code}")
                }
            } catch (e: Exception) {
                Log.w(TAG, "Digest preference not sent: ${e.javaClass.simpleName}")
            }
        }
    }
}
