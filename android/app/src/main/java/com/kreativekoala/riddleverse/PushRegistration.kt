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

/**
 * Registers this device's push token for the signed-in account. Guests have no account, so nothing is sent.
 *
 * With the remote flag `push_campaign` off (the default, see [PushCampaignFlag]) this behaves exactly as it did before the
 * staged push campaigns: registered on every launch and when the account changes, the body has no install id and no
 * notification state, and there is no timed refresh. With the flag on the token is also sent again from Home at most every
 * 12 hours per process and carries whether the system shows our notifications; the anonymous install id is a second,
 * separate switch (`push_campaign_install_id`).
 */
object PushRegistration {
    private const val TAG = "PushRegistration"
    private const val URL = "https://puzzleverseai.com/register-fcm-token"
    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "push-registration").apply { isDaemon = true } }
    /** The account whose token this process already sent. */
    @Volatile private var sentForUid: String? = null
    /** When this process last sent a token (0 = never). Memory only; read only while the campaign flag is on. */
    @Volatile private var sentAtMs: Long = 0L
    /** A long-lived process refreshes the server's "last used" time at most this often (campaign flag on). */
    const val REFRESH_GAP_MS = 12 * 3600_000L

    // Seams for tests (the defaults are what the app uses).
    internal var uidProvider: () -> String? = { FirebaseAuth.getInstance().currentUser?.uid }
    internal var clock: () -> Long = { System.currentTimeMillis() }
    internal var registerAction: (Context) -> Unit = { registerCurrent(it) }

    internal fun resetForTest() {
        sentForUid = null; sentAtMs = 0L
        uidProvider = { FirebaseAuth.getInstance().currentUser?.uid }
        clock = { System.currentTimeMillis() }
        registerAction = { registerCurrent(it) }
    }
    internal fun setSentForTest(uid: String?, atMs: Long) { sentForUid = uid; sentAtMs = atMs }

    /**
     * Pure: register when the account changed (the old rule), and, only when [refreshEnabled] (campaign flag on), also when this
     * process never has or the last send is older than [REFRESH_GAP_MS].
     */
    fun shouldRegister(lastSentAtMs: Long, nowMs: Long, accountChanged: Boolean, refreshEnabled: Boolean = true): Boolean =
        accountChanged || (refreshEnabled && (lastSentAtMs <= 0L || nowMs < lastSentAtMs || nowMs - lastSentAtMs >= REFRESH_GAP_MS))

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
            // Only with the campaign flags on: whether the system will show our notifications, and (second switch) the anonymous
            // install id that analytics events carry.
            if (!installId.isNullOrEmpty()) put("installId", installId)
            if (notificationsEnabled != null) put("notificationsEnabled", notificationsEnabled)
            if (reminderChosen) put("serverDailyReminder", false)
        }

    /**
     * What the registration request carries under [flags]. The two lookups are lazy so that with the flags off neither the
     * notification state nor the install id is even read.
     */
    internal fun requestFields(
        flags: PushCampaignFlags, email: String, uid: String, token: String, language: String, reminderChosen: Boolean,
        notificationsEnabled: () -> Boolean?, installId: () -> String?,
    ): Map<String, Any> = payload(
        email, uid, token, language, reminderChosen,
        installId = if (flags.installId) installId() else null,
        notificationsEnabled = if (flags.campaign) notificationsEnabled() else null,
    )

    /**
     * Registers when this process has not yet done so for the signed-in account (right after a sign-in) and, with the campaign
     * flag on, again once the last send is [REFRESH_GAP_MS] old, so a player who keeps the app open still counts as reachable.
     */
    fun registerIfNewAccount(context: Context) {
        try {
            val uid = uidProvider() ?: return
            val campaign = PushCampaignFlag.isOn(context)
            if (shouldRegister(sentAtMs, clock(), accountChanged = uid != sentForUid, refreshEnabled = campaign)) registerAction(context)
        } catch (e: Exception) {
            Log.w(TAG, "Push registration failed: ${e.javaClass.simpleName}")
        }
    }

    /** Fetches the current token and registers it. Safe to call often; never throws. */
    fun registerCurrent(context: Context) {
        val app = context.applicationContext
        try {
            val user = FirebaseAuth.getInstance().currentUser ?: return
            val campaign = PushCampaignFlag.isOn(app)
            // Campaign flag on: marked at request time so the launch path and Home do not both register within the same second;
            // a failed fetch or send clears it again. Off: as before, only a completed send marks it.
            if (campaign) { sentForUid = user.uid; sentAtMs = clock() }
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if (task.isSuccessful) send(app, task.result)
                else {
                    if (campaign) { sentForUid = null; sentAtMs = 0L }
                    Log.w(TAG, "Fetching the push token failed", task.exception)
                }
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
        sentAtMs = clock()
        io.execute {
            try {
                val chosen = DailyReminder.offerShown(app) || DailyReminder.isEnabled(app)
                val fields = requestFields(
                    PushCampaignFlag.flags(app), email, uid, token, ContentLanguage.current(), chosen,
                    notificationsEnabled = { try { androidx.core.app.NotificationManagerCompat.from(app).areNotificationsEnabled() } catch (_: Exception) { null } },
                    installId = { PuzzleEvents.installIdForPush(app) },
                )
                val body = JSONObject(fields).toString()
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
