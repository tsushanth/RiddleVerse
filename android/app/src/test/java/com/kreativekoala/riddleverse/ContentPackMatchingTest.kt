package com.kreativekoala.riddleverse

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Typo tolerance, diacritics and per-language fillers for the content packs. The cases are in
 * scripts/content_packs/fixtures/matching_cases.json and the Python mirror (scripts/content_packs/tests/test_matching.py)
 * runs the same file, so the two implementations cannot drift apart.
 */
class ContentPackMatchingTest {
    private val fixture = JSONObject(ContentPackTestSupport.fixtures.readText(Charsets.UTF_8))

    @Test fun everySharedFixtureCase() {
        val profiles = fixture.getJSONObject("profiles").let { p -> p.keys().asSequence().associateWith { MatchProfile.fromJson(p.getJSONObject(it)) } }
        val cases = fixture.getJSONArray("cases")
        val failures = ArrayList<String>()
        for (i in 0 until cases.length()) {
            val c = cases.getJSONArray(i)
            val accepted = c.getJSONArray(2).let { a -> (0 until a.length()).map { a.getString(it) } }
            val got = accepted.any { RiddleMatcher.matchesForm(c.getString(1), it, profiles.getValue(c.getString(0))) }
            if (got != c.getBoolean(3)) failures += "${c.getString(0)}: '${c.getString(1)}' vs $accepted expected ${c.getBoolean(3)} got $got"
        }
        assertEquals(emptyList<String>(), failures)
    }

    @Test fun legacyProfileKeepsTheOldBudget() {
        assertFalse(RiddleMatcher.matchesForm("cloak", "clock"))
        assertTrue(RiddleMatcher.matchesForm("elephnat", "elephant"))
        assertEquals(0, RiddleMatcher.typoBudget("clock"))
        assertEquals(1, RiddleMatcher.typoBudget("elephant"))
    }

    @Test fun strictRiddlesGetNoTypoTolerance() {
        val en = MatchProfile.fromJson(JSONObject("""{"typoMinLen":5}"""))
        assertTrue(RiddleMatcher.matchesForm("cloak", "clock", en))
        assertFalse(RiddleMatcher.matchesForm("cloak", "clock", en, strict = true))
        assertTrue(RiddleMatcher.matchesForm("clock", "clock", en, strict = true))
    }

    @Test fun profileSurvivesAJsonRoundTrip() {
        val p = MatchProfile.fromJson(JSONObject("""{"fillers":["le","l"],"splitApostrophe":true,"prefixes":["ال"],"typoMinLen":6}"""))
        assertEquals(p, MatchProfile.fromJson(p.toJson()))
        assertEquals(MatchProfile.LEGACY, MatchProfile.fromJson(null))
    }

    @Test fun riddleCarriesItsProfileThroughThePuzzleJson() {
        val fr = MatchProfile.fromJson(fixture.getJSONObject("profiles").getJSONObject("fr"))
        val r = Riddle("fra-e001", RiddleTier.EASY, "Q ?", "horloge", emptyList(), listOf("a", "b", "c"), "why", profile = fr, packId = "riddles_fr_a", starter = true)
        val back = Riddle.fromJson(JSONObject(r.toJson().toString()))
        assertEquals(r, back)
        assertTrue(RiddleMatcher.isCorrect("L'horloge", back))
        assertTrue(RiddleMatcher.isCorrect("une horloge", back))
        assertFalse(RiddleMatcher.isCorrect("une horloge", back.copy(profile = MatchProfile.LEGACY)))
    }

    @Test fun legacyRiddleJsonIsUnchanged() {
        val r = Riddle("e001", RiddleTier.EASY, "Q?", "clock", listOf("watch"), listOf("a", "b", "c"), "why")
        val j = r.toJson()
        assertFalse(j.has("match")); assertFalse(j.has("pack")); assertFalse(j.has("starter")); assertFalse(j.has("strict"))
    }
}
