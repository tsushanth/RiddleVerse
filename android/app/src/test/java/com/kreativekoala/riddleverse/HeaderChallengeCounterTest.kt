package com.kreativekoala.riddleverse

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Screens with no round limit must not show a made-up "Challenge X of Y" counter in the header. */
class HeaderChallengeCounterTest {
    private val dir = listOf("src/main/java/com/kreativekoala/riddleverse", "app/src/main/java/com/kreativekoala/riddleverse")
        .map(::File).first { it.isDirectory }

    @Test
    fun unlimitedScreens_passNoChallengeCounter() {
        for (name in listOf(
            "AdaptiveNumberSequencePuzzleScreen.kt",
            "AdaptiveSubscriptionPuzzleScreen.kt",
            "AdaptiveSymmetryPuzzleScreen.kt",
            "AdaptiveSubtractionPuzzleScreen.kt",
            "AdaptiveUniqueObjectPuzzleScreen.kt",
        )) {
            val src = File(dir, name).readText()
            assertTrue("$name passes challengeNumber = null", src.contains("challengeNumber = null"))
            assertTrue("$name passes totalChallenges = null", src.contains("totalChallenges = null"))
        }
    }

    @Test
    fun noScreenHardCodesAChallengeTotalInTheHeader() {
        val offenders = dir.listFiles { f -> f.name.endsWith(".kt") }!!.filter { f ->
            Regex("""AdaptiveUnifiedHeader\([\s\S]{0,1500}?totalChallenges\s*=\s*\d+""").containsMatchIn(f.readText())
        }.map { it.name }
        assertFalse("Hard-coded header totals in $offenders", offenders.isNotEmpty())
    }
}
