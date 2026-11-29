package com.kreativekoala.riddleverse.referrer

import android.app.Application
import android.content.Context
import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import com.kreativekoala.riddleverse.HttpClientProvider
import com.kreativekoala.riddleverse.PuzzleEvents
import okhttp3.Request
import org.json.JSONObject
import java.net.URLDecoder
import java.util.concurrent.Executors

/**
 * Pure parsing and bookkeeping for the Play Install Referrer, JVM-testable (no Android types).
 *
 * The referrer string is reduced to ONE short label ([LABELS]). The raw string, any invite code and any URL stay on the
 * device and are never stored or sent: only the label leaves, as the channel of one `install_referrer` event.
 */
object InstallReferrerParser {
    const val FLAG_KEY = "install_referrer_read"
    val LABELS = setOf("none", "organic", "invite", "share", "ads", "other")
    private const val MAX_CHARS = 1024

    /** Anything unexpected means OFF. */
    fun parseFlag(json: String?): Boolean = try {
        json != null && JSONObject(json).opt(FLAG_KEY) == true // a real JSON true only, not the string "true"
    } catch (_: Throwable) { false }

    private fun decode(s: String): String = try { URLDecoder.decode(s, "UTF-8") } catch (_: Throwable) { s }

    /** Maps a raw Play referrer string to one of [LABELS]. Never throws. */
    fun sourceOf(raw: String?): String {
        return try {
            val text = raw?.trim().orEmpty()
            if (text.isEmpty()) return "none"
            // Play sends the value URL-encoded once; some links are encoded twice. Decode up to twice.
            var s = text.take(MAX_CHARS)
            repeat(2) { if (s.contains('%')) s = decode(s) }
            val kv = HashMap<String, String>()
            for (part in s.split('&')) {
                val i = part.indexOf('=')
                if (i <= 0) continue
                kv.putIfAbsent(part.substring(0, i).trim().lowercase(), part.substring(i + 1).trim().lowercase())
            }
            val medium = kv["utm_medium"]
            val source = kv["utm_source"]
            when {
                medium == "invite" || kv.containsKey("ref") -> "invite"
                source == "share" || kv["src"] == "share" -> "share"
                kv.containsKey("gclid") || medium == "cpc" -> "ads"
                source == "google-play" && medium == "organic" -> "organic"
                else -> "other"
            }
        } catch (_: Throwable) { "other" }
    }

    /** Only installs this young report a referral source: the cohort is "new installs", and Play keeps the data for 90 days. */
    const val MAX_INSTALL_AGE_MS = 7 * 24 * 3600 * 1000L
    fun eligible(installTimeMs: Long, nowMs: Long): Boolean = nowMs - installTimeMs in 0..MAX_INSTALL_AGE_MS
}

/** Once-per-install bookkeeping. */
class InstallReferrerState(private val store: Store) {
    interface Store {
        fun get(key: String): String?
        fun put(key: String, value: String)
    }

    private companion object { const val K_SOURCE = "referrer_source" }

    fun shouldRead(): Boolean = store.get(K_SOURCE) == null

    /** Remembers [label] (anything outside [InstallReferrerParser.LABELS] becomes "other"). */
    fun record(label: String) {
        store.put(K_SOURCE, if (label in InstallReferrerParser.LABELS) label else "other")
    }

    /** The recorded `referrer_source` label, or null before the one read happened. */
    fun source(): String? = store.get(K_SOURCE)
}

/**
 * Reads the Play Install Referrer once per install and reports one `install_referrer` event whose channel is the
 * `referrer_source` label. Join it to the install's `first_open` funnel row by install id (see the referrer_cohorts view).
 *
 * Behind a remote flag that defaults OFF (app-flags.json `install_referrer_read`, same file and 12 h cache as the supporter
 * offer). While the flag is off or unreachable nothing is read, stored or sent. Everything runs on one background thread;
 * nothing here touches the main thread and every failure is swallowed.
 */
object InstallReferrer {
    private const val FLAG_URL = "https://puzzleverseai.com/app-flags.json"
    private const val PREFS = "install_referrer_v1"
    private const val K_FLAG = "flag_on"
    private const val K_FLAG_AT = "flag_at"
    private const val FLAG_TTL_MS = 12 * 3600 * 1000L
    @Volatile private var started = false
    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "install-referrer").apply { isDaemon = true } }

    /** Call once from Application.onCreate. Does no work on the calling thread. */
    fun init(app: Application) {
        try {
            if (started) return
            started = true
            io.execute { try { run(app) } catch (_: Throwable) { } }
        } catch (_: Throwable) { }
    }

    /** The recorded `referrer_source` label, or null if not read (flag off, old install, or not yet read). */
    fun referrerSource(context: Context): String? = try { state(context).source() } catch (_: Throwable) { null }

    private fun state(c: Context): InstallReferrerState {
        val p = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return InstallReferrerState(object : InstallReferrerState.Store {
            override fun get(key: String) = p.getString(key, null)
            override fun put(key: String, value: String) { p.edit().putString(key, value).apply() }
        })
    }

    private fun flagOn(c: Context): Boolean {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (System.currentTimeMillis() - p.getLong(K_FLAG_AT, 0L) > FLAG_TTL_MS) {
            val body = try {
                HttpClientProvider.client.newCall(Request.Builder().url(FLAG_URL).build()).execute().use {
                    if (it.isSuccessful) it.body?.string() else null
                }
            } catch (_: Throwable) { null }
            if (body != null) p.edit().putBoolean(K_FLAG, InstallReferrerParser.parseFlag(body)).apply()
            p.edit().putLong(K_FLAG_AT, System.currentTimeMillis()).apply()
        }
        return p.getBoolean(K_FLAG, false)
    }

    /** Runs on [io]. */
    private fun run(app: Application) {
        val st = state(app)
        if (!st.shouldRead()) return
        if (!flagOn(app)) return
        val installTime = try { app.packageManager.getPackageInfo(app.packageName, 0).firstInstallTime } catch (_: Throwable) { return }
        if (!InstallReferrerParser.eligible(installTime, System.currentTimeMillis())) return
        val client = InstallReferrerClient.newBuilder(app).build()
        client.startConnection(object : InstallReferrerStateListener {
            override fun onInstallReferrerSetupFinished(responseCode: Int) {
                // The callback arrives on the main thread: hand the IPC read to the worker.
                try {
                    io.execute {
                        try {
                            if (responseCode == InstallReferrerClient.InstallReferrerResponse.OK) {
                                val label = InstallReferrerParser.sourceOf(client.installReferrer.installReferrer)
                                st.record(label)
                                PuzzleEvents.installReferrer(label)
                            }
                            // Other codes (feature not supported, service unavailable): try again on the next launch.
                        } catch (_: Throwable) {
                        } finally {
                            try { client.endConnection() } catch (_: Throwable) { }
                        }
                    }
                } catch (_: Throwable) { }
            }
            override fun onInstallReferrerServiceDisconnected() {}
        })
    }
}
