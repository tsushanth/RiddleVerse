package com.kreativekoala.riddleverse

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** recordSolve saves with apply() (no blocking disk write); it must still be idempotent within the same day. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DailyPuzzleStoreTest {
    @Test fun recordSolveTwiceSameDay_paysOnceAndSecondIsNotFirstSolve() {
        val c = ApplicationProvider.getApplicationContext<Application>()
        val day = DailyPuzzleStore.today()
        val coinsBefore = DailyStreakManager.getDailyData(c).coins

        val first = DailyPuzzleStore.recordSolve(c, day, "sudoku", 42)
        assertTrue(first.firstSolve)
        val reward = first.reward!!
        assertEquals(coinsBefore + reward.coins, DailyStreakManager.getDailyData(c).coins)
        assertEquals(first.result, DailyPuzzleStore.resultFor(c, day))
        assertEquals(first.result.streak, DailyPuzzleStore.streakState(c).current)

        val second = DailyPuzzleStore.recordSolve(c, day, "sudoku", 99)
        assertFalse(second.firstSolve)
        assertNull(second.reward)
        assertEquals(first.result, second.result)
        assertEquals(coinsBefore + reward.coins, DailyStreakManager.getDailyData(c).coins)
    }
}
