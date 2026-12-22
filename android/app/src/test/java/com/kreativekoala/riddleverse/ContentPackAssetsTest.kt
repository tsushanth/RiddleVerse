package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/** Content checks on the shipped assets/packs files, from the app's side (the Python validator covers the same ground from the authoring side). */
class ContentPackAssetsTest {
    private val packs = ContentPackTestSupport.allPacks
    private val riddles = packs.flatMap { p -> p.riddles.map { p.entry.lang to it } }

    @Test fun everyEntryParses() {
        val raw = ContentPackTestSupport.manifest.packs.sumOf { e ->
            val o = org.json.JSONObject(java.io.File(ContentPackTestSupport.packsDir, e.file.substringAfter('/')).readText(Charsets.UTF_8))
            (o.optJSONArray("riddles")?.length() ?: 0) + (o.optJSONArray("ladders")?.length() ?: 0)
        }
        assertEquals(raw, packs.sumOf { it.riddles.size + it.ladders.size })
        assertEquals(12, packs.size)
        assertEquals(166, riddles.size)
        assertEquals(14, packs.sumOf { it.ladders.size })
    }

    @Test fun idsAreUnique() {
        val ids = riddles.map { it.second.id } + packs.flatMap { p -> p.ladders.map { it.id } }
        assertEquals(ids.size, ids.toSet().size)
    }

    @Test fun everyAcceptedFormIsAcceptedByItsOwnRiddle() {
        for ((_, r) in riddles) for (f in r.acceptedAnswers) assertTrue("${r.id} rejects '$f'", RiddleMatcher.isCorrect(f, r))
    }

    @Test fun accentsAndArticlesAreForgivenOnEveryAnswer() {
        for ((lang, r) in riddles) {
            val plain = r.answer.let { a -> java.text.Normalizer.normalize(a, java.text.Normalizer.Form.NFD).replace(Regex("\\p{Mn}"), "") }
            assertTrue("${r.id} should accept the unaccented '$plain'", RiddleMatcher.isCorrect(plain, r))
            val article = when (lang) { "en" -> "the "; "fr" -> "le "; "ar" -> "ال"; else -> "" }
            if (article.isNotEmpty() && RiddleMatcher.normalize(r.answer, r.profile).size == 1 && !r.answer.startsWith("ال")) {
                assertTrue("${r.id} should accept '$article${r.answer}'", RiddleMatcher.isCorrect(article + r.answer, r))
            }
        }
    }

    /** Typing riddle B's answer into riddle A must not count as correct, inside a language and against the shipped English bank. */
    @Test fun noRiddleAcceptsAnotherRiddlesAnswer() {
        for (lang in listOf("en", "fr", "ar", "fa")) {
            val inLang = riddles.filter { it.first == lang }.map { it.second }
            for (a in inLang) for (b in inLang) {
                if (a.id == b.id) continue
                for (f in b.acceptedAnswers) assertFalse("${a.id} (${a.answer}) wrongly accepts '$f' from ${b.id}", RiddleMatcher.isCorrect(f, a))
            }
        }
    }

    @Test fun thirdHintNamesTheFirstLetter() {
        for ((lang, r) in riddles) {
            val first = r.answer.first { it.isLetter() }
            assertTrue("${r.id} h3 '${r.hints[2]}'", r.hints[2].contains(if (lang == "en" || lang == "fr") first.uppercaseChar() else first))
        }
    }

    @Test fun everyLanguageHasEachTierAtLaunchSoTheDeckNeverStarves() {
        val launch = ContentPackTestSupport.manifest.packs.filter { it.weeksAfterLaunch == 0 }.map { it.id }.toSet()
        for (lang in listOf("fr", "ar", "fa")) {
            val tiers = packs.filter { it.entry.id in launch && it.entry.lang == lang }.flatMap { it.riddles }.map { it.tier }.toSet()
            assertEquals("language $lang", RiddleTier.values().toSet(), tiers)
        }
    }

    @Test fun tenStarterRiddlesPerLanguageAndFourStarterLadders() {
        for (lang in listOf("fr", "ar", "fa")) assertEquals(lang, 10, riddles.count { it.first == lang && it.second.starter })
        assertEquals(6, riddles.count { it.first == "en" && it.second.starter })
        assertEquals(4, packs.flatMap { it.ladders }.count { it.starter })
        assertTrue(riddles.filter { it.second.starter }.all { it.second.tier == RiddleTier.EASY && it.second.question.length <= 110 })
    }

    @Test fun ladderStepsChangeOneLetterAndEndWhereTheyShould() {
        for (l in packs.flatMap { it.ladders }) {
            assertEquals(l.start, l.solution.first()); assertEquals(l.target, l.solution.last()); assertEquals(l.par, l.solution.size - 1)
            for ((a, b) in l.solution.zipWithNext()) assertTrue("${l.id}: $a -> $b", WordLadderRules.differsByOne(a, b))
            assertEquals(l.solution.size, l.solution.toSet().size)
        }
    }

    @Test fun ladderParIsTheShortestPathInTheGamesOwnWordList() {
        val common = java.io.File(ContentPackTestSupport.packsDir.parentFile, "word_puzzles/common_words.txt").readLines()
        val lists = WordPuzzleLists(common, emptyList())
        val graph = WordLadderGraph(WordLadderGenerator.poolFor(lists, 3))
        for (l in packs.flatMap { it.ladders }) {
            for (w in l.solution) assertTrue("${l.id}: '$w' is not in the word list", graph.contains(w))
            assertEquals("${l.id} par", l.par, graph.shortestPath(l.start, l.target)!!.size - 1)
        }
    }

    @Test fun pickerServesEveryLanguageAndTierAtLaunch() {
        val launch = ContentPackTestSupport.manifest.packs.filter { it.weeksAfterLaunch == 0 }.map { it.id }.toSet()
        val loaded = packs.filter { it.entry.id in launch }
        for (lang in listOf("fr", "ar", "fa", "en")) {
            val p = ContentPackPicker(object : RiddleStore {
                val m = HashMap<String, String>(); override fun getString(key: String) = m[key]; override fun putString(key: String, value: String) { m[key] = value }
            }, loaded)
            val first = p.nextRiddle(RiddleTier.EASY, lang, Random(1))!!
            assertTrue("$lang first easy riddle is a starter", first.starter)
        }
    }
}
