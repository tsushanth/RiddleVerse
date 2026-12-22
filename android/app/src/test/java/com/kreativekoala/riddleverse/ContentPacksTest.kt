package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class ContentPacksTest {
    private class MemStore : RiddleStore {
        val m = HashMap<String, String>()
        override fun getString(key: String) = m[key]
        override fun putString(key: String, value: String) { m[key] = value }
    }

    private fun entry(id: String, lang: String, week: Int, kind: String = "riddles") = PackEntry(id, "packs/$id.json", lang, kind, week)

    private fun riddle(id: String, tier: RiddleTier, pack: String, starter: Boolean = false) =
        Riddle(id, tier, "Question $id?", "ans$id", emptyList(), listOf("a", "b", "c"), "why", packId = pack, starter = starter)

    private fun pack(e: PackEntry, riddles: List<Riddle> = emptyList(), ladders: List<LadderItem> = emptyList()) = LoadedPack(e, riddles, ladders)

    private fun ladder(id: String, starter: Boolean = false) = LadderItem(id, "cat", "dog", 3, 3, listOf("cat", "cot", "dot", "dog"), starter)

    // ---- schedule ----
    @Test fun packsUnlockOneWeekAtATimeFromTheLaunchDay() {
        val m = PackManifest(null, listOf(entry("a", "fr", 0), entry("w1", "fr", 1), entry("w2", "fr", 2)))
        val launch = 20_000L
        assertEquals(listOf("a"), PackSchedule.available(m, launch, launch).map { it.id })
        assertEquals(listOf("a"), PackSchedule.available(m, launch, launch + 6).map { it.id })
        assertEquals(listOf("a", "w1"), PackSchedule.available(m, launch, launch + 7).map { it.id })
        assertEquals(listOf("a", "w1", "w2"), PackSchedule.available(m, launch, launch + 400).map { it.id })
        assertEquals(emptyList<String>(), PackSchedule.available(m, launch, launch - 1).map { it.id })
    }

    @Test fun launchDayIsTheManifestDateWhenSetElseFirstSeen() {
        assertEquals(PackSchedule.epochDay("2026-12-07"), PackSchedule.launchDay("2026-12-07", 123L))
        assertEquals(123L, PackSchedule.launchDay(null, 123L))
        assertEquals(19_698L, PackSchedule.epochDay("2023-12-07"))
    }

    // ---- manifest and pack parsing ----
    @Test fun manifestParsingIsStrictAboutMissingFields() {
        val m = ContentPackFormat.parseManifest("""{"version":1,"launchDate":null,"packs":[{"id":"x","file":"packs/x.json","lang":"fr","kind":"riddles","weeksAfterLaunch":1},{"id":"bad"}]}""")
        assertEquals(listOf("x"), m.packs.map { it.id })
        assertNull(m.launchDate)
        assertTrue(ContentPackFormat.parseManifest("not json").packs.isEmpty())
    }

    // ---- flag ----
    @Test fun flagIsOffUnlessExplicitlyTrue() {
        assertFalse(ContentPackFormat.parseFlag(null))
        assertFalse(ContentPackFormat.parseFlag("{}"))
        assertFalse(ContentPackFormat.parseFlag("""{"content_packs":"true"}"""))
        assertFalse(ContentPackFormat.parseFlag("garbage"))
        assertTrue(ContentPackFormat.parseFlag("""{"supporter_offer":false,"content_packs":true}"""))
    }

    // ---- picker ----
    @Test fun starterRiddlesComeFirstInOrderThenNewestPackFirst() {
        val a = entry("riddles_fr_a", "fr", 0); val w1 = entry("riddles_fr_w1", "fr", 1)
        val packs = listOf(
            pack(a, listOf(riddle("fra-e002", RiddleTier.EASY, "riddles_fr_a", true), riddle("fra-e001", RiddleTier.EASY, "riddles_fr_a", true), riddle("fra-e011", RiddleTier.EASY, "riddles_fr_a"))),
            pack(w1, listOf(riddle("frw1-e001", RiddleTier.EASY, "riddles_fr_w1"))),
        )
        val p = ContentPackPicker(MemStore(), packs)
        val rnd = Random(3)
        assertEquals("fra-e001", p.nextRiddle(RiddleTier.EASY, "fr", rnd)!!.id)
        assertEquals("fra-e002", p.nextRiddle(RiddleTier.EASY, "fr", rnd)!!.id)
        assertEquals("frw1-e001", p.nextRiddle(RiddleTier.EASY, "fr", rnd)!!.id) // newest pack before the older one
        assertEquals("fra-e011", p.nextRiddle(RiddleTier.EASY, "fr", rnd)!!.id)
        assertNull(p.nextRiddle(RiddleTier.EASY, "fr", rnd)) // exhausted: the caller falls back to the default bank
    }

    @Test fun otherLanguagesAndTiersAreNotMixedIn() {
        val packs = listOf(pack(entry("riddles_fr_a", "fr", 0), listOf(riddle("fra-m001", RiddleTier.MEDIUM, "riddles_fr_a"))),
            pack(entry("riddles_ar_a", "ar", 0), listOf(riddle("ara-e001", RiddleTier.EASY, "riddles_ar_a", true))))
        val p = ContentPackPicker(MemStore(), packs)
        assertNull(p.nextRiddle(RiddleTier.EASY, "fr", Random(1)))
        assertNull(p.nextRiddle(RiddleTier.MEDIUM, "en", Random(1)))
        assertEquals("ara-e001", p.nextRiddle(RiddleTier.EASY, "ar", Random(1))!!.id)
    }

    @Test fun servedRiddlesAreRememberedAcrossPickers() {
        val store = MemStore()
        val packs = listOf(pack(entry("riddles_fr_a", "fr", 0), (1..3).map { riddle("fra-m00$it", RiddleTier.MEDIUM, "riddles_fr_a") }))
        val seen = (1..3).map { ContentPackPicker(store, packs).nextRiddle(RiddleTier.MEDIUM, "fr", Random(it))!!.id }
        assertEquals(3, seen.toSet().size)
        assertNull(ContentPackPicker(store, packs).nextRiddle(RiddleTier.MEDIUM, "fr", Random(9)))
    }

    @Test fun ladderStarterFirstThenNewestPack() {
        val s = entry("starter10_en", "en", 0, "mixed"); val w = entry("ladders_en_w1", "en", 1, "ladders")
        val packs = listOf(pack(s, ladders = listOf(ladder("s10en-l02", true), ladder("s10en-l01", true))), pack(w, ladders = listOf(ladder("len1-l01"))))
        val p = ContentPackPicker(MemStore(), packs)
        assertEquals(listOf("s10en-l01", "s10en-l02", "len1-l01"), (1..3).map { p.nextLadder()!!.id })
        assertNull(p.nextLadder())
    }

    @Test fun ladderJsonMatchesTheGameShape() {
        val j = ladder("x").toJson()
        val parsed = WordLadderPuzzle.fromJson(j)
        assertEquals(WordLadderPuzzle("cat", "dog", 3, 3, listOf("cat", "cot", "dot", "dog")), parsed)
        assertEquals("wordladder", j.getString("game"))
        assertEquals("Easy", j.getString("difficulty"))
    }

    // ---- telemetry tag ----
    @Test fun telemetryNamesStarterRiddlesByLanguageAndOthersByPack() {
        assertEquals("starter10_fr", ContentPackFormat.telemetryId(riddle("fra-e001", RiddleTier.EASY, "riddles_fr_a", true), "fr"))
        assertEquals("riddles_fr_w1", ContentPackFormat.telemetryId(riddle("frw1-e001", RiddleTier.EASY, "riddles_fr_w1"), "fr"))
        assertEquals("starter10_en", ContentPackFormat.telemetryId(riddle("s10en-e001", RiddleTier.EASY, "starter10_en", true), "en"))
    }

    @Test fun packTagIsLookedUpByPuzzleIdAndBounded() {
        ContentPackTelemetry.clear()
        ContentPackTelemetry.tag("riddles_x_1", "riddles_fr_a")
        assertEquals("riddles_fr_a", ContentPackTelemetry.packFor("riddles_x_1"))
        assertNull(ContentPackTelemetry.packFor("riddles_y_1"))
        repeat(500) { ContentPackTelemetry.tag("p$it", "pack") }
        assertTrue(ContentPackTelemetry.size() <= 100)
        assertNotEquals("riddles_fr_a", ContentPackTelemetry.packFor("riddles_x_1")) // oldest tags are dropped
    }

    // ---- promo ----
    @Test fun promoIsTheStarterSetFirstThenTheNewestPackWithItemsLeft() {
        val s = entry("starter10_en", "en", 0, "mixed"); val w1 = entry("ladders_en_w1", "en", 1, "ladders"); val w2 = entry("riddles_en_w2", "en", 2)
        val packs = listOf(
            pack(s, listOf(riddle("s10en-e001", RiddleTier.EASY, "starter10_en", true)), listOf(ladder("s10en-l01", true))),
            pack(w1, ladders = listOf(ladder("len1-l01"))),
            pack(w2, listOf(riddle("ren2-e001", RiddleTier.EASY, "riddles_en_w2"))),
        )
        val store = MemStore()
        assertEquals(ContentPackPromo("starter10_en", "starter", 2, "riddles", "Easy"), ContentPackPromo.next(store, packs, "en"))
        store.putString(ContentPackPicker.SEEN_RIDDLES, "s10en-e001")
        assertEquals(ContentPackPromo("starter10_en", "starter", 1, "wordladder", "Easy"), ContentPackPromo.next(store, packs, "en"))
        store.putString(ContentPackPicker.SEEN_LADDERS, "s10en-l01")
        assertEquals(ContentPackPromo("riddles_en_w2", "riddles", 1, "riddles", "Easy"), ContentPackPromo.next(store, packs, "en"))
        store.putString(ContentPackPicker.SEEN_RIDDLES, "s10en-e001,ren2-e001")
        assertEquals(ContentPackPromo("ladders_en_w1", "ladders", 1, "wordladder", "Easy"), ContentPackPromo.next(store, packs, "en"))
        store.putString(ContentPackPicker.SEEN_LADDERS, "s10en-l01,len1-l01")
        assertNull(ContentPackPromo.next(store, packs, "en"))
        assertNull(ContentPackPromo.next(MemStore(), listOf(pack(entry("riddles_fr_a", "fr", 0), listOf(riddle("fra-e001", RiddleTier.EASY, "riddles_fr_a", true)))), "ar"))
    }
}
