package com.kreativekoala.riddleverse

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

// --- "More from us": server-driven promotion of our other apps ---
//
// Everything in this file is pure Kotlin (no Context, no network), so the rules are JVM-testable (CrossPromoRulesTest).
// Android plumbing (fetching, SharedPreferences, links, events, UI) lives in CrossPromo.kt and CrossPromoUi.kt.
//
// The config is a static JSON file next to app-flags.json (https://puzzleverseai.com/app-promos.json, source in
// web/frontend/public/app-promos.json). It ships DISABLED. The client fails closed: a missing, unparsable, stale or
// unexpected file means nothing is shown. All customer-facing text comes from that file; nothing about any promoted
// app is written in the app.

/** Hard limits the file cannot loosen: a typo in the JSON must not be able to promote on day one or on every screen. */
object PromoLimits {
    const val SCHEMA = 1
    const val MIN_SESSIONS_FLOOR = 3
    const val MIN_DAYS_FLOOR = 3
    /** At most one result-screen card per local day, across all promos. */
    const val MAX_CARDS_PER_DAY = 1
    const val MAX_IMPRESSIONS_CEIL = 5
    const val COOLDOWN_DAYS_FLOOR = 7
    const val DISMISS_DAYS_FLOOR = 14
    const val BACKOFF_DAYS_FLOOR = 30
    const val MAX_AGE_DAYS_DEFAULT = 7
    const val MAX_AGE_DAYS_CEIL = 14
    const val MAX_PROMOS = 10
    const val MAX_CONFIG_CHARS = 64_000
    const val TITLE_MAX = 60
    const val BODY_MAX = 140
    const val CTA_MAX = 24
    const val LABEL_MAX = 32
    const val SURFACE_RESULT = "result"
    const val SURFACE_SETTINGS = "settings"
    val SURFACES = setOf(SURFACE_RESULT, SURFACE_SETTINGS)
    const val DAY_MS = 86_400_000L
}

/** Text of one promo in one language. [label] is optional; the app falls back to its own "More from us" resource. */
data class PromoText(val title: String, val body: String, val cta: String, val label: String?)

data class PromoDef(
    val id: String,
    val live: Boolean,
    val priority: Int,
    val targetPackage: String,
    val surfaces: Set<String>,
    val start: LocalDate,
    val end: LocalDate?,
    val languages: Set<String>,
    val maxImpressions: Int,
    val cooldownDays: Int,
    val dismissDays: Int,
    val text: Map<String, PromoText>,
    val campaign: String,
)

data class PromoGlobal(
    val minSessions: Int,
    val minDays: Int,
    val maxCardsPerDay: Int,
    val dismissLimit: Int,
    val backoffDays: Int,
)

data class PromoConfig(
    val enabled: Boolean,
    val minAppVersion: Int,
    val maxAgeDays: Int,
    val global: PromoGlobal,
    val promos: List<PromoDef>,
) {
    companion object {
        private val ID = Regex("^[a-z0-9]{1,12}$")
        private val PACKAGE = Regex("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+$")
        private val LANG = Regex("^[a-z]{2,3}$")
        private val CAMPAIGN = Regex("^[a-z0-9_]{1,24}$")

        /** The file as parsed, or null for anything that is not a valid schema-1 file (which the client treats as OFF). */
        fun parse(raw: String?): PromoConfig? = try {
            if (raw == null || raw.isBlank() || raw.length > PromoLimits.MAX_CONFIG_CHARS) null else parseObject(JSONObject(raw))
        } catch (_: Throwable) { null }

        private fun parseObject(o: JSONObject): PromoConfig? {
            if (o.opt("schema") != PromoLimits.SCHEMA) return null
            // Strict boolean: the string "true" or the number 1 do not switch anything on.
            val enabled = o.opt("enabled") == true
            val g = o.optJSONObject("global") ?: JSONObject()
            val global = PromoGlobal(
                minSessions = intOr(g, "min_sessions", 4).coerceAtLeast(PromoLimits.MIN_SESSIONS_FLOOR),
                minDays = intOr(g, "min_days_since_install", 3).coerceAtLeast(PromoLimits.MIN_DAYS_FLOOR),
                maxCardsPerDay = intOr(g, "max_cards_per_day", 1).coerceIn(1, PromoLimits.MAX_CARDS_PER_DAY),
                dismissLimit = intOr(g, "dismiss_limit_before_backoff", 2).coerceAtLeast(1),
                backoffDays = intOr(g, "global_dismiss_backoff_days", 60).coerceAtLeast(PromoLimits.BACKOFF_DAYS_FLOOR),
            )
            val promos = ArrayList<PromoDef>()
            val arr = o.optJSONArray("promos") ?: JSONArray()
            for (i in 0 until minOf(arr.length(), PromoLimits.MAX_PROMOS)) {
                val p = arr.optJSONObject(i) ?: continue
                parsePromo(p)?.let { promos += it }
            }
            return PromoConfig(
                enabled = enabled,
                minAppVersion = intOr(o, "min_app_version", 0).coerceAtLeast(0),
                maxAgeDays = intOr(o, "max_age_days", PromoLimits.MAX_AGE_DAYS_DEFAULT).coerceIn(1, PromoLimits.MAX_AGE_DAYS_CEIL),
                global = global,
                promos = promos.distinctBy { it.id },
            )
        }

        /** A promo that is incomplete or malformed is dropped on its own; the others stay valid. */
        private fun parsePromo(p: JSONObject): PromoDef? {
            val id = p.optString("id", "").takeIf { ID.matches(it) } ?: return null
            val pkg = p.optString("target_package", "").takeIf { PACKAGE.matches(it) } ?: return null
            // `start` is required: a promo without a start date never runs (the 12-19 hold is enforced by data, not by memory).
            val start = date(p.opt("start")) ?: return null
            val end = if (p.has("end") && !p.isNull("end")) (date(p.opt("end")) ?: return null) else null
            val surfaces = strings(p.optJSONArray("surfaces")).filter { it in PromoLimits.SURFACES }.toSet()
            if (surfaces.isEmpty()) return null
            val text = HashMap<String, PromoText>()
            val tj = p.optJSONObject("text") ?: return null
            for (lang in tj.keys()) {
                if (!LANG.matches(lang)) continue
                val t = tj.optJSONObject(lang) ?: continue
                val title = clean(t.optString("title", ""), PromoLimits.TITLE_MAX) ?: continue
                val body = clean(t.optString("body", ""), PromoLimits.BODY_MAX) ?: continue
                val cta = clean(t.optString("cta", ""), PromoLimits.CTA_MAX) ?: continue
                val label = if (t.has("label")) clean(t.optString("label", ""), PromoLimits.LABEL_MAX) else null
                text[lang] = PromoText(title, body, cta, label)
            }
            if (text.isEmpty()) return null
            return PromoDef(
                id = id,
                live = p.opt("status") == "live",
                priority = intOr(p, "priority", 0),
                targetPackage = pkg,
                surfaces = surfaces,
                start = start,
                end = end,
                languages = strings(p.optJSONArray("device_languages")).filter { LANG.matches(it) }.toSet(),
                maxImpressions = intOr(p, "max_impressions", 3).coerceIn(1, PromoLimits.MAX_IMPRESSIONS_CEIL),
                cooldownDays = intOr(p, "cooldown_days", 14).coerceAtLeast(PromoLimits.COOLDOWN_DAYS_FLOOR),
                dismissDays = intOr(p, "dismiss_days", 30).coerceAtLeast(PromoLimits.DISMISS_DAYS_FLOOR),
                text = text,
                campaign = p.optString("utm_campaign", id).takeIf { CAMPAIGN.matches(it) } ?: id,
            )
        }

        private fun intOr(o: JSONObject, key: String, def: Int): Int = (o.opt(key) as? Number)?.toInt() ?: def
        private fun date(v: Any?): LocalDate? = try { if (v is String) LocalDate.parse(v) else null } catch (_: Throwable) { null }
        private fun strings(a: JSONArray?): List<String> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.opt(it) as? String }
        /** Trims, drops control characters, enforces the length cap (a longer text is rejected, not cut mid-word). */
        private fun clean(s: String, max: Int): String? {
            val t = s.map { if (it.isISOControl()) ' ' else it }.joinToString("").trim()
            return if (t.isEmpty() || t.length > max) null else t
        }
    }
}

/** What the UI needs to draw one card or row. Text is exactly what the server file said for the current language. */
data class PromoCard(
    val id: String,
    val targetPackage: String,
    val campaign: String,
    val title: String,
    val body: String,
    val cta: String,
    /** Server-provided label, or null: the UI then shows its own "More from us" resource. */
    val label: String?,
)

/** Per-promo counters for the result card. [settingsDay] dedupes the Settings list impression to once per local day. */
data class PromoCounters(
    val shown: Int = 0,
    val lastShownMs: Long = 0,
    val dismissedAtMs: Long = 0,
    val tapped: Boolean = false,
    val settingsDay: Long = -1,
)

data class PromoState(
    val promos: Map<String, PromoCounters> = emptyMap(),
    val dismissCount: Int = 0,
    val lastDismissMs: Long = 0,
    /** Local epoch day of the last result card, and how many were shown that day. */
    val cardDay: Long = -1,
    val cardsToday: Int = 0,
) {
    fun of(id: String): PromoCounters = promos[id] ?: PromoCounters()

    private fun put(id: String, c: PromoCounters) = copy(promos = promos + (id to c))

    /** A result card was on screen. */
    fun withCardShown(id: String, nowMs: Long, day: Long): PromoState {
        val c = of(id)
        return put(id, c.copy(shown = c.shown + 1, lastShownMs = nowMs))
            .copy(cardDay = day, cardsToday = if (cardDay == day) cardsToday + 1 else 1)
    }

    /** The Settings list showed this promo. Returns this when it was already counted today. */
    fun withSettingsShown(id: String, day: Long): PromoState {
        val c = of(id)
        return if (c.settingsDay == day) this else put(id, c.copy(settingsDay = day))
    }

    fun withTap(id: String): PromoState = put(id, of(id).copy(tapped = true))

    /** Dismissing hides this promo for its dismiss window. Enough dismissals silence every promo (see [PromoRules.silenced]). */
    fun withDismiss(id: String, nowMs: Long, cfg: PromoGlobal): PromoState {
        // A backoff that has already run out starts a fresh count.
        val base = if (dismissCount >= cfg.dismissLimit && nowMs - lastDismissMs >= cfg.backoffDays * PromoLimits.DAY_MS) 0 else dismissCount
        return put(id, of(id).copy(dismissedAtMs = nowMs)).copy(dismissCount = base + 1, lastDismissMs = nowMs)
    }
}

/** What the device knows right now. Nothing in here is ever sent anywhere. */
data class PromoEnv(
    val nowMs: Long,
    val zone: ZoneId,
    val appVersion: Int,
    val ownPackage: String,
    /** The language the app UI is in (two or three letters, lower case). */
    val language: String,
    val online: Boolean,
    /** When the last successful config fetch finished; 0 = never. */
    val configFetchedAtMs: Long,
    val sessions: Int,
    val installAgeDays: Int,
    val subscriber: Boolean = false,
    val tallViewport: Boolean = true,
) {
    val today: LocalDate get() = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate()
    val day: Long get() = today.toEpochDay()
}

object PromoRules {
    /** Everything that must hold before any promo can appear on any surface. */
    fun open(cfg: PromoConfig?, env: PromoEnv): Boolean {
        if (cfg == null || !cfg.enabled) return false                         // kill switch / missing / unparsable
        if (!env.online) return false                                         // offline = nothing shown
        if (env.appVersion < cfg.minAppVersion) return false
        val age = env.nowMs - env.configFetchedAtMs
        if (env.configFetchedAtMs <= 0 || age < 0 || age > cfg.maxAgeDays * PromoLimits.DAY_MS) return false // never fetched or stale
        if (env.sessions < cfg.global.minSessions) return false               // not in the first sessions
        if (env.installAgeDays < cfg.global.minDays) return false             // not in the first days
        return true
    }

    private fun live(p: PromoDef, env: PromoEnv): Boolean {
        if (!p.live || p.targetPackage == env.ownPackage) return false
        val d = env.today
        if (d.isBefore(p.start) || (p.end != null && d.isAfter(p.end))) return false
        if (p.languages.isNotEmpty() && env.language !in p.languages) return false
        return p.text[env.language] != null                                   // no text in this language = not shown
    }

    private fun card(p: PromoDef, env: PromoEnv): PromoCard {
        val t = p.text.getValue(env.language)
        return PromoCard(p.id, p.targetPackage, p.campaign, t.title, t.body, t.cta, t.label)
    }

    /** The Settings "More from us" list: every promo that is live for this device, by priority. No caps, no dismiss. */
    fun settingsList(cfg: PromoConfig?, env: PromoEnv): List<PromoCard> {
        if (!open(cfg, env)) return emptyList()
        return cfg!!.promos.filter { PromoLimits.SURFACE_SETTINGS in it.surfaces && live(it, env) }
            .sortedWith(compareByDescending<PromoDef> { it.priority }.thenBy { it.id })
            .map { card(it, env) }
    }

    /** True while the global dismissal backoff is running. */
    fun silenced(state: PromoState, g: PromoGlobal, nowMs: Long): Boolean =
        state.dismissCount >= g.dismissLimit && nowMs - state.lastDismissMs < g.backoffDays * PromoLimits.DAY_MS

    /** The one card for the result screen, or null. The caller has already excluded puzzles in progress and other asks. */
    fun resultCard(cfg: PromoConfig?, env: PromoEnv, state: PromoState): PromoCard? {
        if (!open(cfg, env) || env.subscriber || !env.tallViewport) return null
        if (state.cardDay == env.day && state.cardsToday >= cfg!!.global.maxCardsPerDay) return null
        if (silenced(state, cfg!!.global, env.nowMs)) return null
        val pick = cfg.promos
            .filter { PromoLimits.SURFACE_RESULT in it.surfaces && live(it, env) && due(it, state.of(it.id), env.nowMs) }
            .sortedWith(compareByDescending<PromoDef> { it.priority }.thenBy { it.id })
            .firstOrNull() ?: return null
        return card(pick, env)
    }

    private fun due(p: PromoDef, c: PromoCounters, now: Long): Boolean {
        if (c.tapped || c.shown >= p.maxImpressions) return false
        if (c.lastShownMs > 0 && now - c.lastShownMs < p.cooldownDays * PromoLimits.DAY_MS) return false
        if (c.dismissedAtMs > 0 && now - c.dismissedAtMs < p.dismissDays * PromoLimits.DAY_MS) return false
        return true
    }

    /** Finds a promo's current card by id (used to redraw the same card after a rotation without a new impression). */
    fun cardById(cfg: PromoConfig?, env: PromoEnv, id: String): PromoCard? {
        if (!open(cfg, env)) return null
        return cfg!!.promos.firstOrNull { it.id == id && live(it, env) }?.let { card(it, env) }
    }
}

object PromoLinks {
    const val UTM_SOURCE = "riddleverse"
    const val UTM_MEDIUM = "house_promo"
    private val PACKAGE = Regex("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+$")
    private val TOKEN = Regex("^[a-z0-9_]{1,24}$")

    /**
     * https Play listing link for [pkg], or null when an input is not safe to put in a URL. Carries only the fixed source and
     * medium, the promo's campaign and the surface: no install id, advertising id, account or any other user value.
     * The same four values go in the URL-encoded `referrer` (read by Play) and as lower-case top-level `utm_*` parameters
     * (read by the Play Console store-listing report).
     */
    fun playUrl(pkg: String, campaign: String, surface: String): String? {
        if (!PACKAGE.matches(pkg) || !TOKEN.matches(campaign) || !TOKEN.matches(surface)) return null
        val referrer = "utm_source=$UTM_SOURCE&utm_medium=$UTM_MEDIUM&utm_campaign=$campaign&utm_content=$surface"
        return "https://play.google.com/store/apps/details?id=$pkg" +
            "&referrer=" + URLEncoder.encode(referrer, "UTF-8") +
            "&utm_source=$UTM_SOURCE&utm_medium=$UTM_MEDIUM&utm_campaign=$campaign&utm_content=$surface"
    }

    /** `puzzle_events.channel` for a promo event: `<promo id>_<surface>`, at most 24 characters of [a-z0-9_]. */
    fun eventChannel(promoId: String, surface: String): String? =
        "${promoId}_$surface".takeIf { PromoEvents.CHANNEL.matches(it) }
}

object PromoEvents {
    const val SHOWN = "promo_shown"
    const val TAP = "promo_tap"
    const val DISMISS = "promo_dismiss"
    val TYPES = setOf(SHOWN, TAP, DISMISS)
    val CHANNEL = Regex("^[a-z0-9_]{1,24}$")
}

/** Key/value storage for the ledger (SharedPreferences on the device, a map in tests). */
interface PromoStore {
    fun get(key: String): String?
    fun put(key: String, value: String)
}

/**
 * The persisted side: session count, counters, dismissals and the cached config. Every write goes through here, so
 * "dismiss persists" and "fetch failure keeps the last value" are testable without Android.
 */
class PromoLedger(private val store: PromoStore, private val zone: () -> ZoneId = { ZoneId.systemDefault() }) {
    companion object {
        const val K_STATE = "state"
        const val K_SESSIONS = "sessions"
        const val K_CONFIG = "config_raw"
        const val K_OK_AT = "config_ok_at"
        const val K_TRY_AT = "config_try_at"
        const val FETCH_TTL_MS = 12 * 3600 * 1000L
    }

    private fun longOf(key: String) = store.get(key)?.toLongOrNull() ?: 0L

    val sessions: Int get() = longOf(K_SESSIONS).toInt()
    fun addSession() { store.put(K_SESSIONS, (longOf(K_SESSIONS) + 1).toString()) }

    val configFetchedAtMs: Long get() = longOf(K_OK_AT)
    fun config(): PromoConfig? = PromoConfig.parse(store.get(K_CONFIG))

    /**
     * Refreshes the config when the 12 h TTL has passed. [fetch] returns the body, or null on any failure (offline, timeout,
     * non-2xx): then the last known config stays, but it ages out through `max_age_days`. A body that is not a valid file
     * (an HTML error page, a truncated file) replaces the config with "nothing", so the feature is OFF.
     */
    fun sync(nowMs: Long, fetch: () -> String?): Boolean {
        if (nowMs - longOf(K_TRY_AT) in 0 until FETCH_TTL_MS) return false
        store.put(K_TRY_AT, nowMs.toString())            // moves even on failure, so a dead endpoint is not hammered
        val body: String? = try { fetch() } catch (_: Throwable) { null }
        if (body == null) return false
        store.put(K_CONFIG, if (PromoConfig.parse(body) != null) body else "")
        store.put(K_OK_AT, nowMs.toString())
        return true
    }

    fun state(): PromoState = try {
        val o = JSONObject(store.get(K_STATE) ?: return PromoState())
        val m = HashMap<String, PromoCounters>()
        val po = o.optJSONObject("p")
        if (po != null) for (k in po.keys()) {
            val c = po.optJSONObject(k) ?: continue
            m[k] = PromoCounters(c.optInt("n"), c.optLong("ls"), c.optLong("ds"), c.optBoolean("t"), c.optLong("sd", -1))
        }
        PromoState(m, o.optInt("dc"), o.optLong("ld"), o.optLong("cd", -1), o.optInt("ct"))
    } catch (_: Throwable) { PromoState() }

    private fun save(s: PromoState) {
        val po = JSONObject()
        for ((k, c) in s.promos) po.put(k, JSONObject().put("n", c.shown).put("ls", c.lastShownMs).put("ds", c.dismissedAtMs).put("t", c.tapped).put("sd", c.settingsDay))
        store.put(K_STATE, JSONObject().put("p", po).put("dc", s.dismissCount).put("ld", s.lastDismissMs).put("cd", s.cardDay).put("ct", s.cardsToday).toString())
    }

    private fun day(nowMs: Long) = Instant.ofEpochMilli(nowMs).atZone(zone()).toLocalDate().toEpochDay()

    fun recordCardShown(id: String, nowMs: Long) = save(state().withCardShown(id, nowMs, day(nowMs)))
    /** True when this is the first Settings impression of [id] today (the caller then emits the event). */
    fun recordSettingsShown(id: String, nowMs: Long): Boolean {
        val s = state()
        val n = s.withSettingsShown(id, day(nowMs))
        if (n === s) return false
        save(n); return true
    }
    fun recordTap(id: String) = save(state().withTap(id))
    fun recordDismiss(id: String, nowMs: Long, g: PromoGlobal) = save(state().withDismiss(id, nowMs, g))
}
