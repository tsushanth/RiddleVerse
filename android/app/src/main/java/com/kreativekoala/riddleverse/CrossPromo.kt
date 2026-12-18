package com.kreativekoala.riddleverse

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.widget.Toast
import androidx.core.content.pm.PackageInfoCompat
import okhttp3.Request
import java.time.ZoneId
import java.util.concurrent.TimeUnit

/**
 * Android side of "More from us" (rules and parsing: CrossPromoRules.kt). Ships DISABLED: with no file on the server, an
 * unexpected file or `"enabled": false` nothing is drawn anywhere and nothing is sent.
 *
 * Privacy: the only things that leave the device are the plain GET of the static config file and the anonymous
 * promo_shown / promo_tap / promo_dismiss events (same queue and install id as every other puzzle event, no account).
 * The Play link carries a fixed source, medium, campaign and surface; never the install id or any advertising id.
 * Whether a promoted app is installed is never checked, and language, region and session counts stay on the device.
 */
object CrossPromo {
    const val CONFIG_URL = "https://puzzleverseai.com/app-promos.json"
    private const val PLAY_PACKAGE = "com.android.vending"
    private const val PREFS = "cross_promo_v1"
    private const val MIN_VIEWPORT_DP = 480

    private class PrefsStore(private val c: Context) : PromoStore {
        private val p get() = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        override fun get(key: String): String? = p.getString(key, null)
        override fun put(key: String, value: String) { p.edit().putString(key, value).apply() }
    }

    private fun ledger(c: Context) = PromoLedger(PrefsStore(c))

    /** Parsed config cache, keyed by the raw text, so a recomposition does not re-parse. */
    @Volatile private var parsedFor: String? = null
    @Volatile private var parsed: PromoConfig? = null

    /** First foreground of a process: counts one session and refreshes the config when due. Background thread only. Never throws. */
    fun onForeground(c: Context) {
        try {
            val l = ledger(c)
            l.addSession()
            l.sync(System.currentTimeMillis()) { fetch() }
        } catch (_: Throwable) { }
    }

    /** The static file as text, or null on any failure (the caller then keeps the last known config). */
    private fun fetch(): String? = try {
        val client = HttpClientProvider.client.newBuilder().callTimeout(15, TimeUnit.SECONDS).build()
        client.newCall(Request.Builder().url(CONFIG_URL).build()).execute().use { r ->
            // An oversized file is read only up to one byte past the cap, then rejected by the parser (feature off).
            if (!r.isSuccessful) null else r.body?.source()?.let { String(readUpTo(it), Charsets.UTF_8) }
        }
    } catch (_: Throwable) { null }

    private fun readUpTo(src: okio.BufferedSource): ByteArray {
        val limit = PromoLimits.MAX_CONFIG_CHARS.toLong() + 1
        val buf = okio.Buffer()
        while (buf.size < limit && src.read(buf, 8192) != -1L) { /* keep reading */ }
        return buf.readByteArray()
    }

    private fun config(c: Context): PromoConfig? {
        val raw = PrefsStore(c).get(PromoLedger.K_CONFIG)
        if (raw == parsedFor && raw != null) return parsed
        val cfg = PromoConfig.parse(raw)
        parsed = cfg; parsedFor = raw
        return cfg
    }

    private fun language(c: Context): String {
        val l = c.resources.configuration.locales.get(0).language.lowercase()
        return when (l) { "iw" -> "he"; "in" -> "id"; "ji" -> "yi"; else -> l }
    }

    private fun online(c: Context): Boolean = try {
        val cm = c.getSystemService(ConnectivityManager::class.java)
        val caps = cm?.getNetworkCapabilities(cm.activeNetwork)
        caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    } catch (_: Throwable) { false }

    private fun env(c: Context, subscriber: Boolean = false, tall: Boolean = true): PromoEnv {
        val now = System.currentTimeMillis()
        val l = ledger(c)
        val pi = try { c.packageManager.getPackageInfo(c.packageName, 0) } catch (_: Throwable) { null }
        val installAge = pi?.let { ((now - it.firstInstallTime) / PromoLimits.DAY_MS).toInt() } ?: 0
        return PromoEnv(
            nowMs = now, zone = ZoneId.systemDefault(),
            appVersion = pi?.let { PackageInfoCompat.getLongVersionCode(it).toInt() } ?: 0,
            ownPackage = c.packageName, language = language(c), online = online(c),
            configFetchedAtMs = l.configFetchedAtMs, sessions = l.sessions, installAgeDays = installAge,
            subscriber = subscriber, tallViewport = tall,
        )
    }

    fun minViewportDp(): Int = MIN_VIEWPORT_DP

    /** Settings list: every promo live for this device. Empty (so nothing is drawn) unless everything is on. */
    fun settingsCards(c: Context): List<PromoCard> = try {
        PromoRules.settingsList(config(c), env(c))
    } catch (_: Throwable) { emptyList() }

    /** The result-screen card for this completion, or null. Read-only: the impression is recorded by [recordCardShown]. */
    fun resultCard(c: Context, subscriber: Boolean, viewportHeightDp: Int): PromoCard? = try {
        PromoRules.resultCard(config(c), env(c, subscriber, viewportHeightDp >= MIN_VIEWPORT_DP), ledger(c).state())
    } catch (_: Throwable) { null }

    /** Same card again after a rotation, without a second impression. Null when the config no longer allows it. */
    fun resultCardById(c: Context, id: String): PromoCard? = try {
        PromoRules.cardById(config(c), env(c), id)
    } catch (_: Throwable) { null }

    fun recordCardShown(c: Context, card: PromoCard) {
        try {
            ledger(c).recordCardShown(card.id, System.currentTimeMillis())
            emit(PromoEvents.SHOWN, card.id, PromoLimits.SURFACE_RESULT)
        } catch (_: Throwable) { }
    }

    /** Once per promo per local day while the Settings list is on screen. */
    fun recordSettingsShown(c: Context, cards: List<PromoCard>) {
        try {
            val l = ledger(c)
            val now = System.currentTimeMillis()
            for (card in cards) if (l.recordSettingsShown(card.id, now)) emit(PromoEvents.SHOWN, card.id, PromoLimits.SURFACE_SETTINGS)
        } catch (_: Throwable) { }
    }

    fun dismissCard(c: Context, card: PromoCard) {
        try {
            val g = config(c)?.global ?: return
            ledger(c).recordDismiss(card.id, System.currentTimeMillis(), g)
            emit(PromoEvents.DISMISS, card.id, PromoLimits.SURFACE_RESULT)
        } catch (_: Throwable) { }
    }

    /** Records the tap and opens the Play listing: https link, Play app only (setPackage), browser fallback, toast if neither exists. */
    fun open(c: Context, card: PromoCard, surface: String) {
        try {
            ledger(c).recordTap(card.id)
            emit(PromoEvents.TAP, card.id, surface)
        } catch (_: Throwable) { }
        val url = PromoLinks.playUrl(card.targetPackage, card.campaign, surface) ?: return
        val view = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            c.startActivity(Intent(view).setPackage(PLAY_PACKAGE))
        } catch (_: ActivityNotFoundException) {
            try { c.startActivity(view) } catch (_: Throwable) {
                Toast.makeText(c, c.getString(R.string.promo_open_failed), Toast.LENGTH_LONG).show()
            }
        } catch (_: Throwable) { }
    }

    private fun emit(type: String, promoId: String, surface: String) {
        PromoLinks.eventChannel(promoId, surface)?.let { PuzzleEvents.promo(type, it) }
    }
}
