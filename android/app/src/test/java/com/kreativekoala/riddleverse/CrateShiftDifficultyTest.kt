package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Medium and Hard Crate Shift used to fall back to the hand-made 6x5 one-crate level almost every time, so they
 * played like Easy. Generate many levels with fixed seeds and check the generator really delivers each difficulty.
 */
class CrateShiftDifficultyTest {

    private val seeds = 1L..40L

    private fun crates(l: CrateLevel) = l.boxes.count { it }

    private class Stats(val fallbacks: Int, val levels: List<CrateLevel>)

    private fun run(difficulty: String): Stats {
        var fallbacks = 0
        val levels = ArrayList<CrateLevel>()
        val t0 = System.nanoTime()
        for (seed in seeds) {
            val l = CrateShiftEngine.generateOrNull(difficulty, seed)
            if (l == null) fallbacks++ else levels.add(l)
        }
        val ms = (System.nanoTime() - t0) / 1_000_000
        println(
            "CrateShift $difficulty: fallbacks=$fallbacks/${seeds.count()} avgPushes=" +
                "${levels.map { it.minPushes }.average()} minPushes=${levels.minOfOrNull { it.minPushes }} " +
                "crates=${levels.map { crates(it) }.distinct()} size=${levels.map { "${it.w}x${it.h}" }.distinct()} ${ms}ms"
        )
        return Stats(fallbacks, levels)
    }

    @Test fun mediumAndHardRarelyFallBackAndAreBiggerThanEasy() {
        val easy = run("Easy"); val medium = run("Medium"); val hard = run("Hard")
        val n = seeds.count()
        for ((name, s) in listOf("Easy" to easy, "Medium" to medium, "Hard" to hard)) {
            assertTrue("$name fell back ${s.fallbacks}/$n times", s.fallbacks <= n / 40)   // at most 1 in 40
        }
        val easyCrates = easy.levels.maxOf { crates(it) }
        val easyCells = easy.levels.maxOf { it.w * it.h }
        val easyPushes = easy.levels.map { it.minPushes }.average()
        for ((name, s) in listOf("Medium" to medium, "Hard" to hard)) {
            for (l in s.levels) {
                assertTrue("$name has ${crates(l)} crates", crates(l) > easyCrates)
                assertTrue("$name board ${l.w}x${l.h} not bigger than Easy", l.w * l.h > easyCells)
            }
            assertTrue("$name not harder than Easy", s.levels.map { it.minPushes }.average() > easyPushes)
        }
        assertTrue("Hard not harder than Medium",
            hard.levels.map { it.minPushes }.average() > medium.levels.map { it.minPushes }.average())
        assertTrue(hard.levels.minOf { crates(it) } > medium.levels.maxOf { crates(it) })
    }

    @Test fun generatedHardAndMediumLevelsAreSolvable() {
        for (d in listOf("Medium", "Hard")) {
            for (seed in 100L..110L) {
                val l = CrateShiftEngine.generate(d, seed)
                val sol = CrateShiftEngine.solve(l, 600_000)
                assertNotNull("$d $seed unsolvable", sol)
                val s = CrateShiftState(l)
                for (m in sol!!) assertTrue("illegal move", s.move(m))
                assertTrue("$d $seed not solved", s.solved())
                assertEquals(l.minPushes, s.pushes)
            }
        }
    }
}
