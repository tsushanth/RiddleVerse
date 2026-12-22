package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** City and Country Geography scoring: placement follows the tapped cell; the two country-scoring loopholes are closed. */
class GeographyScoringTest {

    private fun allCells(): List<GridCell> = (0 until 6).flatMap { r -> (0 until 8).map { c -> GridCell(r, c) } }

    @Test
    fun cityScoreFollowsTheTappedCell() {
        val right = GeographyGridSystem.getCorrectGridCell("amsterdam")
        assertNotNull(right)
        right!!
        assertEquals(50, GeographyGridSystem.calculateGridScore("amsterdam", right).score)
        assertTrue(GeographyGridSystem.calculateGridScore("amsterdam", right).isCorrect)
        // A cell two steps away scores 35, a far one 5: a wrong tap no longer earns the full 50
        val twoAway = GridCell((right.row + 2) % 6, right.col)
        val d = kotlin.math.abs(twoAway.row - right.row)
        val expected = mapOf(0 to 50, 1 to 45, 2 to 35, 3 to 25, 4 to 20, 5 to 15)[d]!!
        assertEquals(expected, GeographyGridSystem.calculateGridScore("amsterdam", twoAway).score)
        val far = allCells().maxByOrNull { kotlin.math.abs(it.row - right.row) + kotlin.math.abs(it.col - right.col) }!!
        assertTrue(GeographyGridSystem.calculateGridScore("amsterdam", far).score <= 10)
        assertFalse(GeographyGridSystem.calculateGridScore("amsterdam", far).isCorrect)
    }

    @Test
    fun aOneCellCountryNoLongerScores45ForAnySelection() {
        val belgium = GeographyCountryGridSystem.getCorrectGridCells("belgium")!!
        assertEquals(1, belgium.size)
        assertEquals(50, GeographyCountryGridSystem.calculateGridScore("belgium", belgium).score)
        val far = allCells().maxByOrNull { kotlin.math.abs(it.row - belgium[0].row) + kotlin.math.abs(it.col - belgium[0].col) }!!
        assertTrue(GeographyCountryGridSystem.calculateGridScore("belgium", listOf(far)).score < 45)
    }

    @Test
    fun selectingMostOfTheGridIsCappedAt15() {
        for (id in listOf("belgium", "brazil", "australia", "canada")) {
            val score = GeographyCountryGridSystem.calculateGridScore(id, allCells()).score
            assertTrue("$id select-all scored $score", score <= 15)
        }
        // An exact selection of a big country still scores 50
        val brazil = GeographyCountryGridSystem.getCorrectGridCells("brazil")!!
        assertEquals(50, GeographyCountryGridSystem.calculateGridScore("brazil", brazil).score)
    }

    @Test
    fun samoaAndTongaAreNeverAsked() {
        // The question pool is the countries that have grid cells (GeographyCountryDragDropPuzzleScreen)
        val pool = GeographyCountryDatabase.countries.filter { GeographyCountryGridSystem.getCorrectGridCells(it.id) != null }.map { it.id }
        assertFalse(pool.contains("samoa"))
        assertFalse(pool.contains("tonga"))
        assertEquals(103, pool.size)
    }
}
