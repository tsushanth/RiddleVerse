package com.kreativekoala.riddleverse

import android.content.Context
import android.util.Log
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.messaging.FirebaseMessaging
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.Executors

/** Registers this device's push token for the signed-in account. Guests have no account, so nothing is sent. */
object PushRegistration {
    private const val TAG = "PushRegistration"
    private const val URL = "https://puzzleverseai.com/register-fcm-token"
    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "push-registration").apply { isDaemon = true } }
    /** The account whose token this process already sent. */
    @Volatile private var sentForUid: String? = null
    /** When this process last sent a token (0 = never). */
    @Volatile private var sentAtMs: Long = 0L
    /** A long-lived process refreshes the server's "last used" time at most this often. */
    const val REFRESH_GAP_MS = 12 * 3600_000L

    /** Pure: register when this process never has, the account changed, or the last send is older than [REFRESH_GAP_MS]. */
    fun shouldRegister(lastSentAtMs: Long, nowMs: Long, accountChanged: Boolean): Boolean =
        accountChanged || lastSentAtMs <= 0L || nowMs < lastSentAtMs || nowMs - lastSentAtMs >= REFRESH_GAP_MS

    /**
     * [reminderChosen]: the player has answered the reminder question (on, off or "Not now"). The server must then not
     * send its own daily reminder: either the on-device one covers this player or they said no. Only ever sends false.
     */
    fun payload(
        email: String, uid: String, token: String, language: String, reminderChosen: Boolean,
        installId: String? = null, notificationsEnabled: Boolean? = null,
    ): Map<String, Any> =
        buildMap {
            put("userEmail", email)
            put("userId", uid)
            put("fcmToken", token)
            put("platform", "android")
            put("language", language)
            // The anonymous install id (the one analytics events carry) and whether the system will show our notifications.
            if (!installId.isNullOrEmpty()) put("installId", installId)
            if (notificationsEnabled != null) put("notificationsEnabled", notificationsEnabled)
            if (reminderChosen) put("serverDailyReminder", false)
        }

    /**
     * Registers when this process has not yet done so for the signed-in account (right after a sign-in), and again once the
     * last send is [REFRESH_GAP_MS] old, so a player who keeps the app open still counts as reachable.
     */
    fun registerIfNewAccount(context: Context) {
        try {
            val uid = FirebaseAuth.getInstance().currentUser?.uid ?: return
            if (shouldRegister(sentAtMs, System.currentTimeMillis(), accountChanged = uid != sentForUid)) registerCurrent(context)
        } catch (e: Exception) {
            Log.w(TAG, "Push registration failed: ${e.javaClass.simpleName}")
        }
    }

    /** Fetches the current token and registers it. Safe to call often; never throws. */
    fun registerCurrent(context: Context) {
        val app = context.applicationContext
        try {
            val user = FirebaseAuth.getInstance().currentUser ?: return
            // Marked at request time so the launch path and Home do not both register within the same second;
            // a failed fetch or send clears it again.
            sentForUid = user.uid
            sentAtMs = System.currentTimeMillis()
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if (task.isSuccessful) send(app, task.result)
                else { sentForUid = null; sentAtMs = 0L; Log.w(TAG, "Fetching the push token failed", task.exception) }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Push registration failed: ${e.javaClass.simpleName}")
        }
    }

    fun send(context: Context, token: String) {
        val app = context.applicationContext
        val user = FirebaseAuth.getInstance().currentUser
        val email = user?.email ?: return
        val uid = user.uid
        sentForUid = uid
        sentAtMs = System.currentTimeMillis()
        io.execute {
            try {
                val chosen = DailyReminder.offerShown(app) || DailyReminder.isEnabled(app)
                val enabled = try { androidx.core.app.NotificationManagerCompat.from(app).areNotificationsEnabled() } catch (_: Exception) { null }
                val body = JSONObject(payload(email, uid, token, ContentLanguage.current(), chosen, PuzzleEvents.installId(app), enabled)).toString()
                val request = Request.Builder().url(URL)
                    .post(body.toRequestBody("application/json".toMediaType()))
                    .build()
                HttpClientProvider.client.newCall(request).execute().use {
                    if (!it.isSuccessful) { sentForUid = null; sentAtMs = 0L; Log.w(TAG, "Push token registration answered ${it.code}") }
                }
            } catch (e: Exception) {
                sentForUid = null
                sentAtMs = 0L
                Log.w(TAG, "Push registration failed: ${e.javaClass.simpleName}")
            }
        }
    }
}
