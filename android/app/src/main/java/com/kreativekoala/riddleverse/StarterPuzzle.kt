package com.kreativekoala.riddleverse

import android.content.Context
import android.content.Intent
import com.google.gson.Gson
import org.json.JSONObject

/**
 * The first puzzle a new player meets: a 4x4 Sudoku with three blanks, generated on the device (no network, no
 * language), tap only, with no lives and no time limit, so it can always be finished.
 *
 * Android 214: was five blanks placed at random (CLUES = 11). Of the likely-real new players in the 28 days to 25 Dec
 * only 12 of 98 finished it; those who did took a median 39 s for five taps, so it was not the quick first win it was
 * meant to be. Now each blank is the only gap in its row, its column and its box, so any one line shows the missing
 * number, and if the player waits the right number key pulses ([guideDigit]): three taps, about 15-30 s.
 */
object StarterPuzzle {
    const val ID_PREFIX = "starter_"
    /** puzzle_type in puzzle_events, so first-puzzle outcomes are not mixed up with ordinary easy Sudoku. */
    const val TELEMETRY_TYPE = "starter"
    const val SIZE = 4
    const val BLANKS = 3
    const val CLUES = SIZE * SIZE - BLANKS
    /** Idle time on the selected square before its number key starts to pulse. */
    const val GUIDE_DELAY_MS = 4000L

    fun create(seed: Long = System.nanoTime()): Puzzle = Puzzle(
        puzzleId = "$ID_PREFIX$seed",
        puzzleType = GridGame.SUDOKU.key,
        question = JSONObject().put("game", GridGame.SUDOKU.key).put("difficulty", "easy").put("seed", seed).toString(),
        answer = "completed",
        hint = GridPuzzleFactory.hintFor(GridGame.SUDOKU),
        difficulty = "Easy",
        options = emptyList()
    )

    fun isStarter(puzzle: Puzzle?): Boolean = puzzle?.puzzleId?.startsWith(ID_PREFIX) == true

    fun spec(seed: Long): GridSpec {
        val full = SudokuGenerator.generate(SIZE, 2, 2, SIZE * SIZE, seed) // full grid: nothing removed
        val given = full.solution.copyOf()
        blankCells(seed).forEach { given[it] = 0 }
        return GridSpec(GridGame.SUDOKU, SIZE, "easy", given, full.solution, boxRows = 2, boxCols = 2)
    }

    /**
     * [BLANKS] cells, no two sharing a row, a column or a 2x2 box: rows 0..3 get columns p[0..3] where the two rows of
     * each box band use different column halves; one row is then left full.
     */
    fun blankCells(seed: Long): List<Int> {
        val rnd = kotlin.random.Random(seed xor 0x5EED_57A2L)
        val perms = permutations(listOf(0, 1, 2, 3)).filter { p -> p[0] / 2 != p[1] / 2 && p[2] / 2 != p[3] / 2 }
        val p = perms[rnd.nextInt(perms.size)]
        val skip = rnd.nextInt(SIZE)
        return (0 until SIZE).filter { it != skip }.take(BLANKS).map { r -> r * SIZE + p[r] }
    }

    private fun permutations(xs: List<Int>): List<List<Int>> =
        if (xs.size <= 1) listOf(xs) else xs.flatMap { x -> permutations(xs - x).map { listOf(x) + it } }

    /**
     * The number key to pulse on the starter board: the answer for the selected square while it is still open or
     * wrong. Null on any other board, or when nothing is waiting.
     */
    fun guideDigit(state: GridPlayState): Int? {
        val i = state.selected
        if (!state.forgiving || state.status != GridStatus.PLAYING || i < 0 || state.isGiven(i)) return null
        return if (state.values[i] == state.spec.solution[i]) null else state.spec.solution[i]
    }
}

/**
 * Who gets the starter puzzle without pressing Play: a brand-new install that reached Home (for example by signing
 * in from the first screen) and has not been shown any puzzle yet. Once per install.
 */
object StarterOffer {
    private const val PREFS = "starter_v1"
    private const val K_PLAYED = "any_puzzle_shown"
    private const val K_OFFERED = "offered"
    const val NEW_INSTALL_WINDOW_MS = 24 * 3600 * 1000L

    fun shouldAutoStart(installAgeMs: Long, playedAny: Boolean, offered: Boolean): Boolean =
        installAgeMs in 0..NEW_INSTALL_WINDOW_MS && !playedAny && !offered

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun markPuzzleShown(c: Context) {
        val p = prefs(c)
        if (!p.getBoolean(K_PLAYED, false)) p.edit().putBoolean(K_PLAYED, true).apply()
    }

    fun markOffered(c: Context) { prefs(c).edit().putBoolean(K_OFFERED, true).apply() }

    /** Reads disk: call off the main thread. True at most once; the caller then opens [intent]. */
    fun claim(c: Context, now: Long = System.currentTimeMillis()): Boolean = try {
        val installed = c.packageManager.getPackageInfo(c.packageName, 0).firstInstallTime
        val p = prefs(c)
        shouldAutoStart(now - installed, p.getBoolean(K_PLAYED, false), p.getBoolean(K_OFFERED, false))
            .also { if (it) markOffered(c) }
    } catch (_: Throwable) { false }

    fun intent(context: Context, puzzle: Puzzle = StarterPuzzle.create()): Intent =
        Intent(context, PuzzleActivity::class.java).apply {
            putExtra("puzzle", Gson().toJson(puzzle))
            putExtra("screenType", FirstRunPlan.SCREEN_TYPE)
            putExtra("difficulty", "Easy")
            putExtra("score", 0)
            putExtra("targetPuzzleCount", FirstRunPlan.TARGET_PUZZLE_COUNT)
            putExtra("startTime", System.currentTimeMillis())
            putExtra("puzzleSource", "starter")
            putExtra(FirstRun.EXTRA_IS_FIRST_RUN_PUZZLE, true)
        }
}
