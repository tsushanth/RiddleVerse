package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/**
 * Color Shape Match round generator. It used to make only matches on Beginner/Easy and about 2/3 matches above.
 * Now it follows the web's colorMatchLogic.js (PR #348): 50/50 at every level, at most 3 of the same answer in a row,
 * and harder no-match rounds as the level rises.
 */
class ColorShapeMatchGeneratorTest {

    private val nameOf = COLOR_MATCH_COLORS.associate { it.first to it.second }
    private val rounds = 2000

    private class Stats(var yes: Int = 0, var no: Int = 0, var similar: Int = 0, var lure: Int = 0, var maxRun: Int = 0)

    private fun play(level: Int, seed: Int, check: (ColorShapeChallenge) -> Unit = {}): Stats {
        val random = Random(seed)
        val recent = mutableListOf<Boolean>()
        val s = Stats()
        var run = 0
        repeat(rounds) {
            val c = generateColorMatchChallenge(level, recent, random)
            run = if (recent.isNotEmpty() && recent.last() == c.isCorrectMatch) run + 1 else 1
            s.maxRun = maxOf(s.maxRun, run)
            recent.add(c.isCorrectMatch)
            val shapeName = nameOf.getValue(c.shapeColor)
            if (c.isCorrectMatch) s.yes++ else {
                s.no++
                if (c.colorNameText in COLOR_MATCH_SIMILAR.getValue(shapeName)) s.similar++
                if (c.colorNameFontColor == c.shapeColor) s.lure++
            }
            check(c)
        }
        return s
    }

    @Test
    fun aboutHalfMatchesAtEveryLevel() {
        for (level in 1..5) {
            val s = play(level, seed = level * 7919 + 1)
            val ratio = s.yes.toDouble() / rounds
            assertTrue("level $level: ${s.yes} matches / ${s.no} no-matches", ratio > 0.42 && ratio < 0.58)
        }
    }

    @Test
    fun neverMoreThanThreeOfTheSameAnswerInARow() {
        for (level in 1..5) for (seed in 1..5) {
            val s = play(level, seed = seed * 31 + level)
            assertTrue("level $level seed $seed: run of ${s.maxRun}", s.maxRun <= COLOR_MATCH_MAX_RUN)
        }
    }

    @Test
    fun threeInARowForcesTheOtherKind() {
        for (level in 1..5) for (seed in 0 until 200) {
            val r = Random(seed)
            assertFalse(generateColorMatchChallenge(level, listOf(false, true, true, true), r).isCorrectMatch)
            assertTrue(generateColorMatchChallenge(level, listOf(true, false, false, false), r).isCorrectMatch)
        }
    }

    @Test
    fun yesIsRightExactlyWhenTheWordNamesTheShapeColour() {
        for (level in 1..5) {
            var sawMatch = false
            var sawNoMatch = false
            play(level, seed = level) { c ->
                val wordNamesShape = c.colorNameText == nameOf.getValue(c.shapeColor)
                assertEquals("isCorrectMatch follows the word, not the ink", wordNamesShape, c.isCorrectMatch)
                assertEquals(wordNamesShape, isColorMatchAnswerRight(c, saidYes = true))
                assertEquals(!wordNamesShape, isColorMatchAnswerRight(c, saidYes = false))
                if (c.isCorrectMatch) sawMatch = true else sawNoMatch = true
            }
            assertTrue("level $level has both kinds", sawMatch && sawNoMatch)
        }
    }

    @Test
    fun difficultyRisesWithLevel() {
        // Beginner: a matching word is in its own colour; a wrong word is in its own colour, never the shape's.
        val beginner = play(1, seed = 11) { c ->
            if (c.isCorrectMatch) assertEquals(c.shapeColor, c.colorNameFontColor)
            else assertEquals(c.colorNameText, nameOf.getValue(c.colorNameFontColor))
        }
        assertEquals(0, beginner.lure)
        // Medium (3): matches always in another ink; about half the wrong words a similar hue.
        val medium = play(3, seed = 13) { c ->
            if (c.isCorrectMatch) assertTrue(c.colorNameFontColor != c.shapeColor)
        }
        val mediumSimilar = medium.similar.toDouble() / medium.no
        assertTrue("medium similar share $mediumSimilar", mediumSimilar > 0.45 && mediumSimilar < 0.8)
        // Hard / Expert: mostly similar hues, many written in the shape's own colour.
        for (level in 4..5) {
            val s = play(level, seed = 17 + level)
            assertTrue("level $level: ${s.similar} similar, ${s.lure} lures of ${s.no}",
                s.similar.toDouble() / s.no > 0.6 && s.lure.toDouble() / s.no > 0.4)
        }
    }

    @Test
    fun configWrapperUsesTheConfigLevel() {
        val config = AdaptiveColorShapeConfig(totalChallenges = 8, complexityLevel = 1, colorDistractorChance = 0.3f, name = "Beginner")
        repeat(200) {
            val c = generateAdaptiveChallenge(config, emptyList(), Random(it))
            if (c.isCorrectMatch) assertEquals(c.shapeColor, c.colorNameFontColor)
        }
    }
}
