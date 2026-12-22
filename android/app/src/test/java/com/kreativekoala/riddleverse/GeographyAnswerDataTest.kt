package com.kreativekoala.riddleverse

import java.io.File
import java.security.MessageDigest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The app's City and Country Geography answer cells must be exactly what web/frontend/scripts/build-geography-maps.mjs --phone
 * worked out for the phone pictures (src/test/resources/geography/phone-answer-cells.json, written by the same run as
 * GeographyAnswerData.kt), and the pictures must be the ones the cells were computed for.
 */
class GeographyAnswerDataTest {

    private val json: String = javaClass.classLoader!!.getResource("geography/phone-answer-cells.json")!!.readText().replace(Regex("\\s"), "")

    /** The `"key":{...}` object of the top-level JSON (no nested braces inside the sections read here except pictures'). */
    private fun section(key: String): String {
        val start = json.indexOf("\"$key\":{")
        assertTrue("section $key in phone-answer-cells.json", start >= 0)
        var depth = 0
        var i = json.indexOf('{', start)
        val from = i
        while (true) {
            when (json[i]) { '{' -> depth++; '}' -> { depth--; if (depth == 0) return json.substring(from + 1, i) } }
            i++
        }
    }

    private val scriptCities: Map<String, GridCell> =
        Regex("\"([a-z_]+)\":\\[(\\d+),(\\d+)]").findAll(section("cities")).associate { m ->
            m.groupValues[1] to GridCell(m.groupValues[2].toInt(), m.groupValues[3].toInt())
        }

    private val scriptCountries: Map<String, List<GridCell>> =
        Regex("\"([a-z_]+)\":\\[((?:\\[\\d+,\\d+],?)+)]").findAll(section("countries")).associate { m ->
            m.groupValues[1] to Regex("\\[(\\d+),(\\d+)]").findAll(m.groupValues[2]).map { GridCell(it.groupValues[1].toInt(), it.groupValues[2].toInt()) }.toList()
        }

    @Test
    fun cityCellsMatchTheScript() {
        assertEquals(50, scriptCities.size)
        assertEquals(GeographyCityDatabase.cities.map { it.id }.toSet(), scriptCities.keys)
        for ((id, cell) in scriptCities) assertEquals(id, cell, GeographyGridSystem.getCorrectGridCell(id))
    }

    @Test
    fun countryCellsMatchTheScript() {
        assertEquals(103, scriptCountries.size)
        for ((id, cells) in scriptCountries) {
            assertNotNull("$id is in the phone database", GeographyCountryDatabase.getCountryById(id))
            assertEquals(id, cells, GeographyCountryGridSystem.getCorrectGridCells(id))
        }
        // Every country the game can ask has script cells (Samoa and Tonga are off the Oceania picture)
        val asked = GeographyCountryDatabase.countries.filter { GeographyCountryGridSystem.getCorrectGridCells(it.id) != null }.map { it.id }.toSet()
        assertEquals(scriptCountries.keys, asked)
    }

    @Test
    fun picturesAreTheOnesTheCellsWereComputedFor() {
        val pictures = section("pictures")
        for (continent in Continent.values()) {
            val m = Regex("\"${continent.name}\":\\{\"drawable\":\"([a-z_.]+)\",\"sha256\":\"([0-9a-f]+)\",\"width\":([\\d.]+),\"height\":([\\d.]+)").find(pictures)
            assertNotNull("picture entry for $continent", m)
            val (drawable, sha, w, h) = m!!.destructured
            val file = listOf(File("src/main/res/drawable/$drawable"), File("app/src/main/res/drawable/$drawable")).first { it.exists() }
            val actual = MessageDigest.getInstance("SHA-256").digest(file.readBytes()).joinToString("") { "%02x".format(it) }
            assertEquals("$drawable changed since the cells were computed: rerun build-geography-maps.mjs --phone", sha, actual)
            assertEquals(w.toFloat() / h.toFloat(), GeographyAnswerData.pictureAspect(continent), 1e-4f)
        }
    }

    @Test
    fun theReportedMistakesAreGone() {
        fun row(id: String) = GeographyGridSystem.getCorrectGridCell(id)!!.row
        fun col(id: String) = GeographyGridSystem.getCorrectGridCell(id)!!.col
        // Hand-entered cells had Amsterdam south of Paris, Stockholm south of Berlin, Prague south of Vienna
        assertTrue("Amsterdam is not south of Paris", row("amsterdam") <= row("paris"))
        assertTrue("Stockholm is north of Berlin", row("stockholm") < row("berlin"))
        assertTrue("Prague is not south of Vienna", row("prague") <= row("vienna"))
        assertTrue("Madrid is west of Rome", col("madrid") < col("rome"))
        assertTrue("Cape Town is south of Nairobi", row("cape_town") > row("nairobi"))
        assertTrue("Los Angeles is west of New York", col("los_angeles") < col("new_york"))
    }
}
