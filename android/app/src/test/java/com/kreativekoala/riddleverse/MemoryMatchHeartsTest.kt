package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Memory Match: running out of hearts must end the round (it used to keep going with 0 hearts). */
class MemoryMatchHeartsTest {

    private val cfg = SimplifiedAdaptiveMemoryGenerator.SimpleConfig(0L, 1, "Easy", "")

    @Test fun wrongAnswerCostsAHeartAndNeverGoesNegative() {
        assertEquals(2, MemoryMatchRules.heartsAfterAnswer(3, correct = false))
        assertEquals(3, MemoryMatchRules.heartsAfterAnswer(3, correct = true))
        assertEquals(0, MemoryMatchRules.heartsAfterAnswer(0, correct = false))
    }

    @Test fun roundEndsWhenHeartsRunOutBeforeTheLastSymbol() {
        var hearts = 3
        var index = 1
        val symbols = 12
        var answered = 0
        while (true) {
            hearts = MemoryMatchRules.heartsAfterAnswer(hearts, correct = false)   // every answer wrong
            answered++
            if (MemoryMatchRules.roundOver(hearts, index, symbols)) break
            index++
        }
        assertEquals("round should end on the third wrong answer", 3, answered)
        assertEquals(0, hearts)
    }

    @Test fun roundStillEndsAfterTheLastSymbolWithHeartsLeft() {
        assertFalse(MemoryMatchRules.roundOver(3, 5, 12))
        assertTrue(MemoryMatchRules.roundOver(3, 11, 12))
        assertTrue(MemoryMatchRules.roundOver(0, 2, 12))
    }

    @Test fun outOfHeartsIsALossWhateverTheScore() {
        val full = 11 * calculateSimpleScore(cfg)
        val pass = memorySinglePassScore(11, cfg)
        assertFalse(MemoryMatchRules.passed(full, hearts = 0, passScore = pass))
        assertTrue(MemoryMatchRules.passed(full, hearts = 1, passScore = pass))
        assertTrue(MemoryMatchRules.passed(pass, hearts = 1, passScore = pass))
        assertFalse(MemoryMatchRules.passed(pass - 1, hearts = 3, passScore = pass))
    }
}
