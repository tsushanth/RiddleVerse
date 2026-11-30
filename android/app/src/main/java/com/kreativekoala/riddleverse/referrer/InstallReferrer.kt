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
 *
 * This is the ONE reader and the ONE label scheme for the install referrer (docs/install-referrer.md). Anything that builds a
 * Play link with a `referrer=` parameter (the web /play pages, the shared-game page) is checked against this parser through the
 * shared cases in web/backend/test/fixtures/install-referrer-labels.json, which both this module's test and those producers' tests read.
 */
object InstallReferrerParser {
    const val FLAG_KEY = "install_referrer_read"
    /** Keep in step with `INSTALL_REFERRER_LABELS` in web/backend/services/puzzleMonitoring.js and the fixture's `labels`. */
    val LABELS = setOf("none", "organic", "invite", "share", "web", "ads", "other")
    private const val MAX_CHARS = 1024

    /** Anything unexpected means OFF. */
    fun parseFlag(json: String?): Boolean = try {
        json != null && JSONObject(json).opt(FLAG_KEY) == true // a real JSON true only, not the string "true"
    } catch (_: Throwable) { false }

    private fun decode(s: String): String = try { URLDecoder.decode(s, "UTF-8") } catch (_: Throwable) { s }

    /**
     * Maps a raw Play referrer string to one of [LABELS]. Never throws.
     *
     * Play normally returns the value of the store link's `referrer` parameter already decoded once (`utm_source=rv_share&utm_medium=...`).
     * A link that was encoded one time too many arrives as `utm_source%3Drv_share%26...` (no `=` at all), so a value without `=` is
     * decoded, at most twice, before it is split. Keys and values are decoded after the split so an encoded `&` inside a value cannot
     * start a new parameter. Rules, first match wins (see docs/install-referrer.md):
     *  1. utm_source=rv_share (the shared-game page)                -> share
     *  2. utm_medium=invite                                         -> invite
     *  3. utm_source=share or src=share                             -> share
     *  4. gclid present or utm_medium=cpc                           -> ads
     *  5. utm_source=web (the web /play pages)                      -> web
     *  6. utm_source=google-play and utm_medium=organic             -> organic
     *  7. utm_source=(not set) and utm_medium=(not set)             -> none (Play had no campaign data for this install)
     *  8. anything else, including more than [MAX_CHARS] characters -> other
     * A missing or blank string is `none`.
     */
    fun sourceOf(raw: String?): String {
        return try {
            val text = raw?.trim().orEmpty()
            if (text.isEmpty()) return "none"
            if (text.length > MAX_CHARS) return "other"
            var s = text
            repeat(2) { if (!s.contains('=') && s.contains('%')) s = decode(s) }
            val kv = HashMap<String, String>()
            for (part in s.split('&')) {
                val i = part.indexOf('=')
                if (i <= 0) continue
                kv.putIfAbsent(decode(part.substring(0, i)).trim().lowercase(), decode(part.substring(i + 1)).trim().lowercase())
            }
            val medium = kv["utm_medium"]
            val source = kv["utm_source"]
            when {
                source == "rv_share" -> "share"
                medium == "invite" -> "invite"
                source == "share" || kv["src"] == "share" -> "share"
                kv.containsKey("gclid") || medium == "cpc" -> "ads"
                source == "web" -> "web"
                source == "google-play" && medium == "organic" -> "organic"
                source == "(not set)" && medium == "(not set)" -> "none"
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
 * offer). While the flag is off or unreachable the Play referrer is not read and no event is sent. The code is not inert though:
 * on every launch a daemon thread starts, reads this object's SharedPreferences and, at most every 12 h, fetches app-flags.json
 * (stored as `flag_on` / `flag_at`); no identifier is sent with that request. Everything runs on that one background thread;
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
