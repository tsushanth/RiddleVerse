package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/** "More from us" (CrossPromoRules.kt): config parsing, kill switch, offline, caps, dismiss persistence, link building. */
class CrossPromoRulesTest {
    private val day = PromoLimits.DAY_MS
    private val utc: ZoneId = ZoneOffset.UTC
    private val t0 = LocalDate.parse("2027-01-10").atStartOfDay(utc).toInstant().toEpochMilli() + 12 * 3600_000L

    private fun promo(
        id: String = "vb1", status: String = "live", priority: Int = 10, pkg: String = "com.example.target",
        surfaces: String = """["result","settings"]""", start: String? = "\"2026-12-20\"", end: String? = "\"2027-12-31\"",
        langs: String = """["en"]""", extra: String = "",
        text: String = """{"en":{"title":"T","body":"B","cta":"C"}}""",
    ) = """{"id":"$id","status":"$status","priority":$priority,"target_package":"$pkg","surfaces":$surfaces,
        ${if (start != null) "\"start\":$start," else ""}${if (end != null) "\"end\":$end," else ""}
        "device_languages":$langs,"text":$text$extra}"""

    private fun file(enabled: String = "true", promos: String = promo(), schema: String = "1", global: String = "", extra: String = "") =
        """{"schema":$schema,"enabled":$enabled,"min_app_version":192$extra${if (global.isNotEmpty()) ",\"global\":$global" else ""},"promos":[$promos]}"""

    private fun cfg(raw: String = file()): PromoConfig = PromoConfig.parse(raw)!!

    private fun env(
        now: Long = t0, online: Boolean = true, fetchedAt: Long = t0 - 2 * 3600_000L, sessions: Int = 5, age: Int = 10,
        lang: String = "en", version: Int = 192, subscriber: Boolean = false, tall: Boolean = true,
    ) = PromoEnv(now, utc, version, "com.kreativekoala.riddleverse", lang, online, fetchedAt, sessions, age, subscriber, tall)

    // ---- parsing -------------------------------------------------------------------------------------------------------

    @Test fun parse_validFile() {
        val c = cfg()
        assertTrue(c.enabled)
        assertEquals(192, c.minAppVersion)
        assertEquals(1, c.promos.size)
        val p = c.promos[0]
        assertEquals("vb1", p.id); assertEquals(LocalDate.parse("2026-12-20"), p.start); assertEquals("T", p.text["en"]!!.title)
        assertEquals("vb1", p.campaign)
    }

    @Test fun parse_shippedFileIsOffAndEmpty() {
        // Unit tests run with the module directory (android/app) as working directory.
        val raw = listOf("../../web/frontend/public/app-promos.json", "web/frontend/public/app-promos.json").map { java.io.File(it) }.first { it.exists() }
        val c = PromoConfig.parse(raw.readText())!!
        assertFalse("the file in the repo must ship disabled", c.enabled)
        assertTrue("and without any promo text", c.promos.isEmpty())
    }

    @Test fun parse_garbageMeansNull() {
        for (bad in listOf(null, "", "   ", "<!doctype html><html></html>", "{", "[]", "null", "{\"enabled\":true}", file(schema = "2"), file(schema = "\"1\"")))
            assertNull("should be OFF: $bad", PromoConfig.parse(bad))
    }

    @Test fun parse_oversizedFileIsRejected() {
        val big = file(extra = ",\"pad\":\"" + "x".repeat(PromoLimits.MAX_CONFIG_CHARS) + "\"")
        assertNull(PromoConfig.parse(big))
    }

    @Test fun parse_enabledMustBeARealTrue() {
        assertFalse(cfg(file(enabled = "\"true\"")).enabled)
        assertFalse(cfg(file(enabled = "1")).enabled)
        assertFalse(cfg(file(enabled = "null")).enabled)
        assertFalse(PromoConfig.parse("""{"schema":1,"promos":[${promo()}]}""")!!.enabled)
        assertFalse(cfg(file(enabled = "false")).enabled)
    }

    @Test fun parse_hardFloorsCannotBeLoosened() {
        val g = cfg(file(global = """{"min_sessions":0,"min_days_since_install":0,"max_cards_per_day":9,"global_dismiss_backoff_days":1,"dismiss_limit_before_backoff":0}""")).global
        assertEquals(PromoLimits.MIN_SESSIONS_FLOOR, g.minSessions)
        assertEquals(PromoLimits.MIN_DAYS_FLOOR, g.minDays)
        assertEquals(PromoLimits.MAX_CARDS_PER_DAY, g.maxCardsPerDay)
        assertEquals(PromoLimits.BACKOFF_DAYS_FLOOR, g.backoffDays)
        assertEquals(1, g.dismissLimit)
        val p = cfg(file(promos = promo(extra = ""","max_impressions":99,"cooldown_days":0,"dismiss_days":0"""))).promos[0]
        assertEquals(PromoLimits.MAX_IMPRESSIONS_CEIL, p.maxImpressions)
        assertEquals(PromoLimits.COOLDOWN_DAYS_FLOOR, p.cooldownDays)
        assertEquals(PromoLimits.DISMISS_DAYS_FLOOR, p.dismissDays)
    }

    @Test fun parse_badPromosAreDroppedAlone() {
        val promos = listOf(
            promo(id = "ok1"),
            promo(id = "no_start", start = null),                    // start date is required
            promo(id = "badstart", start = "\"20-12-2026\""),
            promo(id = "BAD"),                                       // upper case id
            promo(id = "waytoolongidentifier"),                      // channel would not fit
            promo(id = "badpkg", pkg = "not a package"),
            promo(id = "nosurf", surfaces = """["home"]"""),         // unknown surface only
            promo(id = "notext", text = "{}"),
            promo(id = "emptytitle", text = """{"en":{"title":" ","body":"B","cta":"C"}}"""),
            promo(id = "longbody", text = """{"en":{"title":"T","body":"${"b".repeat(PromoLimits.BODY_MAX + 1)}","cta":"C"}}"""),
            promo(id = "ok1"),                                       // duplicate id keeps the first
        ).joinToString(",")
        assertEquals(listOf("ok1"), cfg(file(promos = promos)).promos.map { it.id })
    }

    @Test fun parse_nonLiveStatusIsNotLive() {
        assertFalse(cfg(file(promos = promo(status = "paused"))).promos[0].live)
        assertFalse(cfg(file(promos = promo(status = "LIVE"))).promos[0].live)
    }

    @Test fun parse_textIsKeptPerLanguageAndControlCharsRemoved() {
        val c = cfg(file(promos = promo(text = """{"en":{"title":"A\nB","body":"B","cta":"C","label":"From us"},"hi":{"title":"x","body":"y","cta":"z"},"xx1":{"title":"x","body":"y","cta":"z"}}""")))
        val t = c.promos[0].text
        assertEquals(setOf("en", "hi"), t.keys)
        assertEquals("A B", t["en"]!!.title)
        assertEquals("From us", t["en"]!!.label)
        assertNull(t["hi"]!!.label)
    }

    // ---- kill switch, offline, stale, versions --------------------------------------------------------------------------

    @Test fun killSwitch_offHidesEverything() {
        val off = cfg(file(enabled = "false"))
        assertNull(PromoRules.resultCard(off, env(), PromoState()))
        assertTrue(PromoRules.settingsList(off, env()).isEmpty())
        assertNull(PromoRules.resultCard(null, env(), PromoState()))
        assertTrue(PromoRules.settingsList(null, env()).isEmpty())
    }

    @Test fun enabledAndEligible_showsOnBothSurfaces() {
        assertEquals("vb1", PromoRules.resultCard(cfg(), env(), PromoState())!!.id)
        assertEquals(listOf("vb1"), PromoRules.settingsList(cfg(), env()).map { it.id })
    }

    @Test fun offline_nothingShown() {
        assertNull(PromoRules.resultCard(cfg(), env(online = false), PromoState()))
        assertTrue(PromoRules.settingsList(cfg(), env(online = false)).isEmpty())
    }

    @Test fun neverFetchedOrStale_nothingShown() {
        assertNull(PromoRules.resultCard(cfg(), env(fetchedAt = 0), PromoState()))
        assertNull(PromoRules.resultCard(cfg(), env(fetchedAt = t0 - 8 * day), PromoState()))
        assertNotNull(PromoRules.resultCard(cfg(), env(fetchedAt = t0 - 6 * day), PromoState()))
        assertNull("a fetch time in the future (clock moved) is not trusted", PromoRules.resultCard(cfg(), env(fetchedAt = t0 + day), PromoState()))
    }

    @Test fun maxAgeFromTheFileIsHonouredButCapped() {
        val c = cfg(file(extra = ",\"max_age_days\":2"))
        assertNull(PromoRules.resultCard(c, env(fetchedAt = t0 - 3 * day), PromoState()))
        assertEquals(PromoLimits.MAX_AGE_DAYS_CEIL, cfg(file(extra = ",\"max_age_days\":400")).maxAgeDays)
    }

    @Test fun minAppVersion() {
        assertNull(PromoRules.resultCard(cfg(), env(version = 191), PromoState()))
        assertNotNull(PromoRules.resultCard(cfg(), env(version = 192), PromoState()))
    }

    @Test fun firstSessionsAndFirstDays_nothingShown() {
        assertNull(PromoRules.resultCard(cfg(), env(sessions = 3), PromoState()))   // default needs 4
        assertNotNull(PromoRules.resultCard(cfg(), env(sessions = 4), PromoState()))
        assertNull(PromoRules.resultCard(cfg(), env(age = 2), PromoState()))
        assertNotNull(PromoRules.resultCard(cfg(), env(age = 3), PromoState()))
        assertTrue(PromoRules.settingsList(cfg(), env(sessions = 1)).isEmpty())
        // even a file asking for session 1 cannot beat the floor
        val loose = cfg(file(global = """{"min_sessions":1,"min_days_since_install":0}"""))
        assertNull(PromoRules.resultCard(loose, env(sessions = 2), PromoState()))
        assertNull(PromoRules.resultCard(loose, env(age = 1), PromoState()))
    }

    @Test fun subscribersAndShortScreens_getNoCard_butSettingsListStays() {
        assertNull(PromoRules.resultCard(cfg(), env(subscriber = true), PromoState()))
        assertNull(PromoRules.resultCard(cfg(), env(tall = false), PromoState()))
        assertFalse(PromoRules.settingsList(cfg(), env(subscriber = true)).isEmpty())
    }

    // ---- per-promo window, language, status -----------------------------------------------------------------------------

    @Test fun startAndEndDates() {
        val c = cfg(file(promos = promo(start = "\"2027-01-11\"", end = "\"2027-01-20\"")))
        assertNull("before start", PromoRules.resultCard(c, env(now = t0), PromoState()))
        assertNotNull(PromoRules.resultCard(c, env(now = t0 + day), PromoState()))
        assertNotNull("end day is included", PromoRules.resultCard(c, env(now = t0 + 10 * day, fetchedAt = t0 + 9 * day), PromoState()))
        assertNull("after end", PromoRules.resultCard(c, env(now = t0 + 11 * day, fetchedAt = t0 + 10 * day), PromoState()))
    }

    @Test fun holdUntil1219_isEnforcedByTheStartDate() {
        val c = cfg(file(promos = promo(start = "\"2026-12-19\"", end = null)))
        val dec18 = LocalDate.parse("2026-12-18").atStartOfDay(utc).toInstant().toEpochMilli() + 12 * 3600_000L
        val dec19 = dec18 + day
        assertNull(PromoRules.resultCard(c, env(now = dec18, fetchedAt = dec18 - 3600_000L), PromoState()))
        assertNotNull(PromoRules.resultCard(c, env(now = dec19, fetchedAt = dec19 - 3600_000L), PromoState()))
    }

    @Test fun pausedPromoIsNotShown() {
        val c = cfg(file(promos = promo(status = "paused")))
        assertNull(PromoRules.resultCard(c, env(), PromoState()))
        assertTrue(PromoRules.settingsList(c, env()).isEmpty())
    }

    @Test fun language_onlyListedLanguagesWithText() {
        assertNull("not English", PromoRules.resultCard(cfg(), env(lang = "hi"), PromoState()))
        // device language listed but no text for it: nothing (never falls back to English text on a non-English UI)
        val c = cfg(file(promos = promo(langs = """["en","hi"]""")))
        assertNull(PromoRules.resultCard(c, env(lang = "hi"), PromoState()))
        // language list empty = any language that has text
        val any = cfg(file(promos = promo(langs = "[]", text = """{"en":{"title":"T","body":"B","cta":"C"},"hi":{"title":"t","body":"b","cta":"c"}}""")))
        assertEquals("t", PromoRules.resultCard(any, env(lang = "hi"), PromoState())!!.title)
        assertNull(PromoRules.resultCard(any, env(lang = "fr"), PromoState()))
    }

    @Test fun neverPromotesItself() {
        val c = cfg(file(promos = promo(pkg = "com.kreativekoala.riddleverse")))
        assertNull(PromoRules.resultCard(c, env(), PromoState()))
    }

    @Test fun surfacesAreHonoured() {
        val s = cfg(file(promos = promo(surfaces = """["settings"]""")))
        assertNull(PromoRules.resultCard(s, env(), PromoState()))
        assertEquals(1, PromoRules.settingsList(s, env()).size)
        val r = cfg(file(promos = promo(surfaces = """["result"]""")))
        assertNotNull(PromoRules.resultCard(r, env(), PromoState()))
        assertTrue(PromoRules.settingsList(r, env()).isEmpty())
    }

    @Test fun priorityDecidesTheOneCard_thenId() {
        val c = cfg(file(promos = promo(id = "aa", priority = 1) + "," + promo(id = "bb", priority = 20) + "," + promo(id = "cc", priority = 20)))
        assertEquals("bb", PromoRules.resultCard(c, env(), PromoState())!!.id)
        assertEquals(listOf("bb", "cc", "aa"), PromoRules.settingsList(c, env()).map { it.id })
    }

    // ---- caps, dismiss, tap ---------------------------------------------------------------------------------------------

    @Test fun oneCardPerDay_acrossPromos() {
        val c = cfg(file(promos = promo(id = "aa") + "," + promo(id = "bb")))
        val s = PromoState().withCardShown("aa", t0, env().day)
        assertNull("second card the same day", PromoRules.resultCard(c, env(now = t0 + 3600_000L), s))
        // next day: aa is on cooldown, bb is free
        assertEquals("bb", PromoRules.resultCard(c, env(now = t0 + day), s)!!.id)
    }

    @Test fun maxImpressionsAndCooldown() {
        val c = cfg(file(promos = promo(extra = ""","max_impressions":2,"cooldown_days":14""")))
        var s = PromoState().withCardShown("vb1", t0, env().day)
        assertNull("cooldown", PromoRules.resultCard(c, env(now = t0 + 13 * day, fetchedAt = t0 + 12 * day), s))
        assertNotNull(PromoRules.resultCard(c, env(now = t0 + 14 * day, fetchedAt = t0 + 13 * day), s))
        s = s.withCardShown("vb1", t0 + 14 * day, env(now = t0 + 14 * day).day)
        assertNull("max impressions reached", PromoRules.resultCard(c, env(now = t0 + 40 * day, fetchedAt = t0 + 39 * day), s))
    }

    @Test fun tapHidesTheCardForGood_butNotTheSettingsRow() {
        val s = PromoState().withTap("vb1")
        assertNull(PromoRules.resultCard(cfg(), env(now = t0 + 90 * day, fetchedAt = t0 + 89 * day), s))
        assertEquals(1, PromoRules.settingsList(cfg(), env()).size)
    }

    @Test fun dismissHidesThatPromoForItsWindow() {
        val g = cfg().global
        val s = PromoState().withDismiss("vb1", t0, g)
        assertNull(PromoRules.resultCard(cfg(), env(now = t0 + 29 * day, fetchedAt = t0 + 28 * day), s))
        assertNotNull(PromoRules.resultCard(cfg(), env(now = t0 + 30 * day, fetchedAt = t0 + 29 * day), s))
    }

    @Test fun twoDismissalsSilenceEverything_untilTheBackoffEnds_thenTheCountRestarts() {
        val c = cfg(file(promos = promo(id = "aa") + "," + promo(id = "bb") + "," + promo(id = "cc")))
        val g = c.global
        var s = PromoState().withDismiss("aa", t0, g).withDismiss("bb", t0 + day, g)
        assertTrue(PromoRules.silenced(s, g, t0 + 2 * day))
        assertNull("cc was never shown but all promos are silenced", PromoRules.resultCard(c, env(now = t0 + 40 * day, fetchedAt = t0 + 39 * day), s))
        val after = t0 + day + 60 * day
        assertFalse(PromoRules.silenced(s, g, after))
        // backoff over and aa's own 30-day dismiss window is over too: the highest-ranked due promo (aa, id order) is back
        assertEquals("aa", PromoRules.resultCard(c, env(now = after, fetchedAt = after - 3600_000L), s)!!.id)
        // a dismissal after the backoff counts as the first of a new run, not the third
        s = s.withDismiss("cc", after, g)
        assertEquals(1, s.dismissCount)
        assertFalse(PromoRules.silenced(s, g, after + day))
    }

    @Test fun settingsImpressionCountsOncePerDayAndNeverUsesUpTheCardCaps() {
        val d = env().day
        val s1 = PromoState().withSettingsShown("vb1", d)
        assertTrue(s1 !== PromoState())
        assertTrue("same day: unchanged", s1.withSettingsShown("vb1", d) === s1)
        assertTrue("next day: counted again", s1.withSettingsShown("vb1", d + 1) !== s1)
        assertEquals(0, s1.of("vb1").shown)
        assertNotNull(PromoRules.resultCard(cfg(), env(), s1))
    }

    @Test fun cardById_redrawsWithoutCaps_butStillHonoursTheSwitchAndLive() {
        val s = PromoState().withCardShown("vb1", t0, env().day) // today's cap is used up
        assertNull(PromoRules.resultCard(cfg(), env(), s))
        assertEquals("vb1", PromoRules.cardById(cfg(), env(), "vb1")!!.id)
        assertNull(PromoRules.cardById(cfg(file(enabled = "false")), env(), "vb1"))
        assertNull(PromoRules.cardById(cfg(), env(), "zz9"))
    }

    // ---- ledger: persistence, sync (offline / failure / kill-switch roll-out) ---------------------------------------------

    private class MemStore : PromoStore {
        val m = HashMap<String, String>()
        override fun get(key: String) = m[key]
        override fun put(key: String, value: String) { m[key] = value }
    }

    @Test fun dismissAndTapPersistAcrossLedgerInstances() {
        val store = MemStore()
        val g = cfg().global
        PromoLedger(store) { utc }.recordCardShown("vb1", t0)
        PromoLedger(store) { utc }.recordDismiss("vb1", t0, g)
        PromoLedger(store) { utc }.recordTap("sc1")
        val reloaded = PromoLedger(store) { utc }.state()   // "app restart"
        assertEquals(1, reloaded.of("vb1").shown)
        assertEquals(t0, reloaded.of("vb1").dismissedAtMs)
        assertEquals(1, reloaded.dismissCount)
        assertTrue(reloaded.of("sc1").tapped)
        assertNull(PromoRules.resultCard(cfg(), env(now = t0 + day, fetchedAt = t0), reloaded))
    }

    @Test fun ledgerSettingsDedupe() {
        val l = PromoLedger(MemStore()) { utc }
        assertTrue(l.recordSettingsShown("vb1", t0))
        assertFalse(l.recordSettingsShown("vb1", t0 + 3600_000L))
        assertTrue(l.recordSettingsShown("vb1", t0 + day))
    }

    @Test fun corruptedStateMeansEmptyState() {
        val store = MemStore().also { it.put(PromoLedger.K_STATE, "{not json") }
        assertEquals(PromoState(), PromoLedger(store).state())
    }

    @Test fun sessionsCount() {
        val l = PromoLedger(MemStore())
        assertEquals(0, l.sessions)
        l.addSession(); l.addSession()
        assertEquals(2, l.sessions)
    }

    @Test fun sync_successStoresConfigAndTime_thenWaitsForTheTtl() {
        val l = PromoLedger(MemStore())
        var calls = 0
        assertTrue(l.sync(t0) { calls++; file() })
        assertEquals(t0, l.configFetchedAtMs)
        assertTrue(l.config()!!.enabled)
        assertFalse("inside the 12 h TTL", l.sync(t0 + 3600_000L) { calls++; file(enabled = "false") })
        assertEquals(1, calls)
        assertTrue(l.sync(t0 + PromoLedger.FETCH_TTL_MS) { calls++; file(enabled = "false") })
        assertFalse("kill switch rolled out at the next refresh", l.config()!!.enabled)
    }

    @Test fun sync_offlineOrServerErrorKeepsTheLastConfig_andDoesNotHammer() {
        val l = PromoLedger(MemStore())
        l.sync(t0) { file() }
        var calls = 0
        assertFalse(l.sync(t0 + PromoLedger.FETCH_TTL_MS) { calls++; null })     // offline / timeout / non-2xx
        assertEquals(1, calls)
        assertTrue("last known config is kept", l.config()!!.enabled)
        assertEquals("fetch time did not move, so the config ages out", t0, l.configFetchedAtMs)
        assertFalse("a failed try also waits for the TTL", l.sync(t0 + PromoLedger.FETCH_TTL_MS + 3600_000L) { calls++; file() })
        assertEquals(1, calls)
        // and once the config is older than max_age_days nothing shows although the file still says enabled
        val old = t0 + 8 * day
        assertNull(PromoRules.resultCard(l.config(), env(now = old, fetchedAt = l.configFetchedAtMs), PromoState()))
    }

    @Test fun sync_throwingFetchIsAFailure() {
        val l = PromoLedger(MemStore())
        l.sync(t0) { file() }
        assertFalse(l.sync(t0 + PromoLedger.FETCH_TTL_MS) { throw java.io.IOException("boom") })
        assertTrue(l.config()!!.enabled)
    }

    @Test fun sync_unexpectedContentTurnsTheFeatureOff() {
        val l = PromoLedger(MemStore())
        l.sync(t0) { file() }
        assertTrue(l.sync(t0 + PromoLedger.FETCH_TTL_MS) { "<!doctype html><title>Not found</title>" })   // SPA fallback page
        assertNull(l.config())
        assertNull(PromoRules.resultCard(l.config(), env(now = t0 + PromoLedger.FETCH_TTL_MS, fetchedAt = l.configFetchedAtMs), PromoState()))
    }

    @Test fun noConfigEverFetched_nothingShown() {
        val l = PromoLedger(MemStore())
        assertNull(l.config())
        assertEquals(0L, l.configFetchedAtMs)
        assertTrue(PromoRules.settingsList(l.config(), env(fetchedAt = l.configFetchedAtMs)).isEmpty())
    }

    // ---- links and events -----------------------------------------------------------------------------------------------

    @Test fun playUrl_isHttpsWithEncodedReferrerAndLowerCaseUtm() {
        val u = PromoLinks.playUrl("com.kreativekoala.vibecoder", "vb1", "result")!!
        assertEquals(
            "https://play.google.com/store/apps/details?id=com.kreativekoala.vibecoder" +
                "&referrer=utm_source%3Driddleverse%26utm_medium%3Dhouse_promo%26utm_campaign%3Dvb1%26utm_content%3Dresult" +
                "&utm_source=riddleverse&utm_medium=house_promo&utm_campaign=vb1&utm_content=result", u,
        )
        val plain = u.substringAfter("&utm_source=")   // the plain utm_* parameters are lower case (UTM values are case sensitive)
        assertEquals(plain.lowercase(), plain)
        assertTrue(u.startsWith("https://"))
    }

    @Test fun playUrl_carriesNoUserIdentifiers() {
        val u = PromoLinks.playUrl("com.kreativekoala.echonote", "cv1", "settings")!!
        for (banned in listOf("install", "adid", "advertising", "gaid", "user", "email", "token", "uid", "device"))
            assertFalse("link must not mention $banned", u.contains(banned, ignoreCase = true))
        // exactly the five known parameters
        val keys = u.substringAfter('?').split('&').map { it.substringBefore('=') }
        assertEquals(listOf("id", "referrer", "utm_source", "utm_medium", "utm_campaign", "utm_content"), keys)
    }

    @Test fun playUrl_rejectsUnsafeCampaignAndSurface() {
        assertNull(PromoLinks.playUrl("com.example.app", "VB1", "result"))
        assertNull(PromoLinks.playUrl("com.example.app", "vb1&x=1", "result"))
        assertNull(PromoLinks.playUrl("com.example.app", "vb1", "re sult"))
        assertNull(PromoLinks.playUrl("com.example.app", "", "result"))
        assertNull(PromoLinks.playUrl("not a package", "vb1", "result"))
    }

    @Test fun eventChannel_isPromoIdAndSurface_andFitsTheServerRule() {
        assertEquals("vb1_result", PromoLinks.eventChannel("vb1", "result"))
        assertEquals("vb1_settings", PromoLinks.eventChannel("vb1", "settings"))
        // the longest id the parser accepts still fits with the longest surface
        assertNotNull(PromoLinks.eventChannel("a".repeat(12), "settings"))
        assertNull(PromoLinks.eventChannel("a".repeat(20), "settings"))
        assertNull(PromoLinks.eventChannel("VB1", "result"))
    }

    @Test fun promoEvents_areAcceptedByTheEventsClient_asAppLevelChannelEvents() {
        val sent = ArrayList<String>()
        val c = PuzzleEventsClient("install-1", "192.0", send = { body, _ -> sent += body; 204 })
        for (type in listOf(PromoEvents.SHOWN, PromoEvents.TAP, PromoEvents.DISMISS))
            c.enqueue(PuzzleEvent(type, "app", null, "s", ts = 1L, channel = "vb1_result"))
        c.enqueue(PuzzleEvent(PromoEvents.TAP, "sudoku", null, "s", ts = 1L, channel = "Bad Label")) // type forced to app, bad label dropped
        c.flush(force = true)
        val body = sent.single()
        for (type in listOf("promo_shown", "promo_tap", "promo_dismiss")) assertTrue(body.contains("\"type\":\"$type\""))
        assertEquals(3, Regex("\"channel\":\"vb1_result\"").findAll(body).count())
        assertFalse(body.contains("Bad Label"))
        assertEquals(4, Regex("\"puzzleType\":\"app\"").findAll(body).count())
    }
}
