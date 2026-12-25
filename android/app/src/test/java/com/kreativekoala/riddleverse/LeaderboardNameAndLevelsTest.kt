package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 215: "Leaderboard name" input rules (same as the server's), the level -> stored pool mapping, and the score token. */
class LeaderboardNameAndLevelsTest {
    @Test fun nameFieldDropsWhatTheServerRefuses() {
        assertEquals("memail.com", LeaderboardNameRules.clean("me@mail.com"))
        assertEquals("bHib", LeaderboardNameRules.clean("<b>Hi</b>"))
        assertEquals("Pro Player", LeaderboardNameRules.clean("  _Pro  Player"))
        assertEquals(20, LeaderboardNameRules.clean("x".repeat(30)).length)
        assertEquals("Μιχάλης", LeaderboardNameRules.clean("Μιχάλης"))
        assertEquals("O'Neil-2", LeaderboardNameRules.clean("O'Neil-2"))
    }

    @Test fun savableIsEmptyOrTwoToTwenty() {
        assertEquals("", LeaderboardNameRules.savable(""))
        assertNull(LeaderboardNameRules.savable("A"))
        assertEquals("Ann", LeaderboardNameRules.savable(" Ann "))
    }

    @Test fun expertAndMasterReadTheHardPool() {
        assertEquals("easy", ServerDifficulty.of("Easy"))
        assertEquals("medium", ServerDifficulty.of("medium"))
        for (l in listOf("Hard", "Expert", "expert", "Master", "MASTER", "4", "5")) assertEquals(l, "hard", ServerDifficulty.of(l))
        assertEquals("mixed", ServerDifficulty.of("mixed"))
    }

    @Test fun memoryPreviousPairExpertPlaysHardNotEasy() {
        // Expert / Master used to fall back to the Easy settings (10 screens); hard has 20.
        fun screens(level: String) = Regex("\"totalScreens\"\\s*:\\s*(\\d+)").find(MemoryPreviousPairGenerator.generatePuzzle(level).first)?.groupValues?.get(1)
        assertEquals(screens("hard"), screens("Expert"))
        assertEquals(screens("hard"), screens("Master"))
        assertTrue(screens("easy") != screens("Expert"))
    }

    @Test fun scoreRequestCarriesTheSignInToken() {
        val src = listOf("src/main/java", "app/src/main/java").map { File(it, "com/kreativekoala/riddleverse/FeedbackComponents.kt") }.first { it.isFile }.readText()
        assertTrue(src.contains("AccountToken.bearer(appContext)?.let { header(\"Authorization\", \"Bearer \$it\") }"))
    }
}
