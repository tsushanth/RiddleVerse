package com.kreativekoala.riddleverse

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.appcompat.app.AlertDialog
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import okhttp3.Request
import java.lang.ref.WeakReference
import java.util.concurrent.Executors

private typealias PlayHost = UpdateHost<Activity, ActivityResultLauncher<IntentSenderRequest>>

/** The host's screen, unless it is going away. */
private fun PlayHost.usableActivity(): Activity? = activity()?.takeIf { !it.isFinishing && !it.isDestroyed }

/** [UpdateClient] over Google Play's AppUpdateManager. Every call is guarded: a Play failure is a quiet "no info". */
internal class PlayUpdateClient(
    private val manager: AppUpdateManager,
    private val executor: java.util.concurrent.Executor,
    private val host: () -> PlayHost?,
) : UpdateClient {
    @Volatile private var last: AppUpdateInfo? = null

    override fun fetchInfo(onResult: (PlayUpdateInfo?) -> Unit) {
        try {
            manager.appUpdateInfo
                .addOnSuccessListener(executor) { info -> last = info; onResult(try { map(info) } catch (_: Throwable) { null }) }
                .addOnFailureListener(executor) { onResult(null) }
        } catch (_: Throwable) { onResult(null) }
    }

    private fun map(info: AppUpdateInfo): PlayUpdateInfo {
        val downloaded = info.installStatus() == InstallStatus.DOWNLOADED
        val running = info.installStatus() == InstallStatus.PENDING || info.installStatus() == InstallStatus.DOWNLOADING ||
            info.installStatus() == InstallStatus.INSTALLING ||
            info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
        val has = info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE || running || downloaded
        return PlayUpdateInfo(
            availableVersionCode = if (has) info.availableVersionCode() else 0,
            stalenessDays = info.clientVersionStalenessDays(),
            flexibleAllowed = info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE),
            downloaded = downloaded,
            inProgress = running && !downloaded,
        )
    }

    override fun start(info: PlayUpdateInfo, onStarted: (Boolean) -> Unit) {
        Handler(Looper.getMainLooper()).post {
            val ok = try {
                val h = host()
                val raw = last
                val launcher = h?.launcher()
                if (h?.usableActivity() == null || launcher == null || raw == null) false else {
                    manager.startUpdateFlowForResult(raw, launcher, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build())
                }
            } catch (_: Throwable) { false }
            onStarted(ok)
        }
    }

    override fun completeFlexible() { try { manager.completeUpdate() } catch (_: Throwable) { } }
}

/**
 * Google Play in-app update prompt. OFF unless the remote flag `in_app_update` in app-flags.json is true (default and
 * every failure mean off). The decision rules are in [InAppUpdateRules]; see docs/in-app-update.md.
 *
 * Calm moment: a puzzle ended ([noteGameEnded]) and the player is back on Home ([onHomeResumed]). Never mid-play, never
 * at launch. Play shows its own consent dialog; nothing is downloaded unless the player taps Update. A finished flexible
 * download is offered once (at most once a day, 3 times per version) as a small "Restart" dialog at the next calm moment.
 * No new permission. Events: update_prompt_shown, update_accepted, update_completed (once per install each).
 */
object InAppUpdate {
    private const val PREFS = "in_app_update_v1"
    private const val K_FLAGS = "flags_json"
    private const val K_FLAGS_AT = "flags_at"
    private const val FLAG_URL = "https://puzzleverseai.com/app-flags.json"
    private const val FLAG_TTL_MS = 12 * 3600 * 1000L

    // Disk and network work (SharedPreferences, the flag file, Play's listeners) runs on this thread, never on the main thread.
    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "in-app-update").apply { isDaemon = true } }
    @Volatile private var app: Application? = null
    @Volatile private var controller: InAppUpdateController? = null
    private val hostHolder = UpdateHostHolder<Activity, ActivityResultLauncher<IntentSenderRequest>>()
    @Volatile private var calm = false
    private var observed: WeakReference<Activity>? = null // main thread only
    @Volatile private var flags = UpdateFlags()

    private fun guarded(block: () -> Unit) { try { block() } catch (_: Throwable) { } }

    /** Application.onCreate. Cheap: the real work is queued on [io]. */
    fun init(application: Application) {
        if (app != null) return
        app = application
        guarded { io.execute { guarded { start(application) } } }
    }

    /** Runs on [io]. */
    private fun start(application: Application) {
        val prefs = application.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        flags = UpdateFlags.parse(prefs.getString(K_FLAGS, null))
        val store = object : UpdateStore {
            override fun get(key: String) = prefs.getString(key, null)
            override fun put(key: String, value: String) { prefs.edit().putString(key, value).apply() }
        }
        val client = PlayUpdateClient(AppUpdateManagerFactory.create(application), io) { hostHolder.get() }
        controller = InAppUpdateController(
            client = client, gate = InAppUpdateGate(store), flags = { flags },
            currentVersion = BuildConfig.VERSION_CODE, clock = { System.currentTimeMillis() },
            emit = { step -> Funnel.log(step) },
        ).also { it.onAppStart() }
    }

    // One update offer per session: Play's prompt and the WhatsNew "Update available" card never both appear.
    @Volatile private var updateCardShown = false
    @Volatile var promptedThisSession = false
        private set

    /** WhatsNew showed its "Update available" card: Play's prompt stays away for the rest of this process. */
    fun noteUpdateCardShown() { updateCardShown = true }

    /** A puzzle just ended (win, loss or skip). Only marks the moment: nothing is shown here. */
    fun noteGameEnded() { calm = true }

    /**
     * Home is in front. Acts only once after a puzzle ended. Returns true when Play's prompt may appear on this resume
     * (the caller then keeps the WhatsNew card away; the flag is only known after the async check, so any calm moment counts).
     */
    fun onHomeResumed(activity: Activity, launcher: ActivityResultLauncher<IntentSenderRequest>): Boolean {
        if (!calm) return false
        calm = false
        if (updateCardShown) return false
        guarded {
            hostHolder.set(activity, launcher)
            clearHostWhenDestroyed(activity)
            io.execute {
                guarded {
                    refreshFlagsIfStale()
                    controller?.onCalmMoment { outcome ->
                        if (outcome == CalmOutcome.Started || outcome == CalmOutcome.OfferRestart) promptedThisSession = true
                        if (outcome == CalmOutcome.OfferRestart) Handler(Looper.getMainLooper()).post { guarded { offerRestart() } }
                    }
                }
            }
        }
        return true
    }

    /** Drops the host the moment its screen is destroyed, instead of waiting for the next calm moment to replace it. */
    private fun clearHostWhenDestroyed(activity: Activity) {
        if (activity !is LifecycleOwner || observed?.get() === activity) return
        observed = WeakReference(activity)
        activity.lifecycle.addObserver(LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_DESTROY) hostHolder.clearIf(activity)
        })
    }

    /** Result of Play's dialog (RESULT_OK = the player tapped Update). */
    fun onFlowResult(resultCode: Int) {
        guarded { io.execute { guarded { controller?.onFlowResult(accepted = resultCode == Activity.RESULT_OK) } } }
    }

    private fun offerRestart() {
        val activity = hostHolder.get()?.usableActivity() as? androidx.appcompat.app.AppCompatActivity ?: return
        AlertDialog.Builder(activity)
            .setMessage(R.string.update_ready_message)
            .setPositiveButton(R.string.update_ready_restart) { _, _ -> controller?.restartNow() }
            .setNegativeButton(R.string.update_ready_later, null)
            .show()
    }

    /** Runs on [io]. Keeps the last known flags when the file cannot be fetched; the timestamp moves so a dead endpoint is not hammered. */
    private fun refreshFlagsIfStale() {
        val a = app ?: return
        val prefs: SharedPreferences = a.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (System.currentTimeMillis() - prefs.getLong(K_FLAGS_AT, 0L) <= FLAG_TTL_MS) return
        val body = try {
            HttpClientProvider.client.newCall(Request.Builder().url(FLAG_URL).build()).execute().use { if (it.isSuccessful) it.body?.string() else null }
        } catch (_: Throwable) { null }
        val e = prefs.edit().putLong(K_FLAGS_AT, System.currentTimeMillis())
        if (body != null) { e.putString(K_FLAGS, body); flags = UpdateFlags.parse(body) }
        e.apply()
    }
}
