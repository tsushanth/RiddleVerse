package com.kreativekoala.riddleverse

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

class LinkupEasyTest {
    private class MemStore : WordPuzzleKeyValueStore {
        val m = HashMap<String, Int>()
        override fun getInt(key: String, default: Int) = m[key] ?: default
        override fun putInt(key: String, value: Int) { m[key] = value }
    }

    private val bank: LinkupBank by lazy {
        val f = listOf("src/main/assets/linkup/puzzles.json", "app/src/main/assets/linkup/puzzles.json", "android/app/src/main/assets/linkup/puzzles.json")
            .map { File(it) }.first { it.isFile }
        LinkupBank.parse(f.readText())
    }

    @Test fun trickTitlesAreRecognised() {
        for (t in listOf("Hide an animal", "Sound like a letter", "Silent B", "Palindromes", "Anagrams of each other",
            "Only Roman numeral letters", "Two pairs of double letters", "Start with a metal", "Add S to the front for a new word",
            "Typed on the top row only", "Letters in alphabetical order", "Spell a word backwards")) {
            assertTrue(t, LinkupEasy.isTrick(LinkupGroup(4, t, emptyList())))
        }
        for (t in listOf("Citrus fruits", "Shades of green", "Words before FLY", "Things you can crack", "Programming languages")) {
            assertFalse(t, LinkupEasy.isTrick(LinkupGroup(1, t, emptyList())))
        }
    }

    /** Every Easy puzzle, once its shown-solved group is taken out, has no trick group left. */
    @Test fun easyPoolLeavesOnlyPlainGroups() {
        val pool = LinkupEasy.pool(bank)
        println("Linkup Easy pool: ${pool.size} of ${bank.puzzles.size}, ${pool.count { it.second >= 0 }} with one group shown solved")
        assertTrue("pool ${pool.size}", pool.size >= 100)
        for ((i, solved) in pool) {
            val p = bank.puzzles[i]
            val left = p.groups.indices.filter { it != solved }.map { p.groups[it] }
            assertTrue("${p.id} still has a trick group", left.none { LinkupEasy.isTrick(it) })
        }
    }

    @Test fun easyJsonOpensWithTheTrickGroupSolved() {
        val store = MemStore()
        repeat(20) {
            val json = LinkupGenerator.generateJson(bank, store, "Easy")
            val p = LinkupPuzzle.fromJson(JSONObject(json))
            val s = LinkupRules.initialState(p)
            assertEquals(p.presolved, s.solved)
            assertTrue(p.presolved.size <= 1)
            assertTrue(p.groups.indices.filter { it !in s.solved }.none { LinkupEasy.isTrick(p.groups[it]) })
            assertFalse(LinkupRules.isOver(s))
            // the three remaining groups still win the game
            var st = s
            for (g in p.groups.indices.filter { it !in st.solved }) {
                p.groups[g].words.forEach { w -> st = LinkupRules.toggle(p, st, w) }
                st = LinkupRules.submit(p, st).first
            }
            assertTrue(LinkupRules.isWon(st))
        }
    }

    @Test fun easyKeepsItsOwnPositionAndMediumIsUnchanged() {
        val store = MemStore()
        val medium = LinkupPuzzle.fromJson(JSONObject(LinkupGenerator.generateJson(bank, store, "Medium")))
        assertTrue(medium.presolved.isEmpty())
        repeat(5) { LinkupGenerator.generateJson(bank, store, "Easy") }
        assertEquals(1, store.m[LinkupProgress.KEY_CURSOR])
        assertEquals(5, store.m[LinkupProgress.KEY_EASY_CURSOR])
        // easy never repeats within one pass over the pool
        val ids = (1..LinkupEasy.pool(bank).size - 5).map { LinkupPuzzle.fromJson(JSONObject(LinkupGenerator.generateJson(bank, store, "Easy"))).id }
        assertEquals(ids.size, ids.toSet().size)
    }

    @Test fun presolvedSurvivesJsonAndIgnoresBadIndexes() {
        val g = List(4) { LinkupGroup(it + 1, "G$it", listOf("A$it", "B$it", "C$it", "D$it")) }
        val p = LinkupPuzzle("x", g)
        assertEquals(listOf(3), LinkupPuzzle.fromJson(p.toJson(1, "Easy", listOf(3))).presolved)
        assertTrue(LinkupPuzzle.fromJson(p.toJson(1, "Medium")).presolved.isEmpty())
        val bad = p.toJson(1, "Easy").put("presolved", org.json.JSONArray(listOf(7, -1)))
        assertTrue(LinkupPuzzle.fromJson(bad).presolved.isEmpty())
    }
}
