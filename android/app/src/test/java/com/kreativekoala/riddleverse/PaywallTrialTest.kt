package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File

class PaywallTrialTest {
    @Test fun `trial days come from the offer's free phase`() {
        // RiddleVerse's yearly-trial and monthly-trial offers are P7D (Play Developer API, 2026-12-18).
        assertEquals(7, PaywallTrial.days("DAY", 7))
        assertEquals(3, PaywallTrial.days("DAY", 3))
        assertEquals(14, PaywallTrial.days("WEEK", 2))
    }

    @Test fun `months, years and empty periods give no day count`() {
        // promo-1month-free is P1M: "30-day" would not be exact, and the paywall never sells it anyway.
        assertNull(PaywallTrial.days("MONTH", 1))
        assertNull(PaywallTrial.days("YEAR", 1))
        assertNull(PaywallTrial.days("DAY", 0))
    }

    private fun mainSources(): List<File> {
        val root = listOf(File("src/main/java"), File("app/src/main/java")).first { it.exists() }
        return root.walkTopDown().filter { it.extension == "kt" }.toList()
    }

    @Test fun `the paywall never states a hard-coded trial length`() {
        val offenders = mainSources().filter { f -> f.readLines().any { Regex("""\btrialDays\s*=.*\b\d+\b""").containsMatchIn(it) } }
        assertEquals(emptyList<String>(), offenders.map { it.name })
    }

    @Test fun `no Play redeem link carries an offer id as a code`() {
        // An offer id is not a promo code: play.google.com/redeem?code=<offer id> only shows an error.
        val offenders = mainSources().filter { f -> f.readText().contains("play.google.com/redeem?code=") }
        assertEquals(emptyList<String>(), offenders.map { it.name })
    }
}
