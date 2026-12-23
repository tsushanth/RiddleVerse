package com.kreativekoala.riddleverse

import android.content.Context
import org.json.JSONObject

// --- daily puzzle (feat/daily-puzzle-share) --- turns a DailyPuzzleSpec into the normal Puzzle record the existing
// game screens already render. The seed travels in Puzzle.question, exactly as it does for ordinary play, so no
// game screen needed to change.

class DailyBuiltPuzzle(val spec: DailyPuzzleSpec, val puzzle: Puzzle, val screenType: String)

object DailyPuzzleFactory {

    /** May load word lists from assets for the word games, so call off the main thread. */
    fun build(context: Context, spec: DailyPuzzleSpec): DailyBuiltPuzzle {
        val d = DailyPuzzleSchedule.DIFFICULTY
        val type = spec.type
        val grid = GridGame.fromKey(type)
        return when {
            grid != null -> DailyBuiltPuzzle(
                spec,
                GridPuzzleFactory.createPuzzle(grid, d, spec.seed).copy(puzzleId = id(spec)),
                "Grid Puzzle Screen",
            )
            type in SpatialPuzzles.TYPES -> DailyBuiltPuzzle(
                spec,
                Puzzle(
                    puzzleId = id(spec),
                    puzzleType = type,
                    question = JSONObject().put("seed", spec.seed).put("difficulty", d).put("game", type).toString(),
                    answer = "completed",
                    hint = context.getString(R.string.done_daily_hint),
                    difficulty = d,
                    options = emptyList(),
                ),
                SpatialPuzzles.screenOption(type),
            )
            type in WordPuzzleRegistry.TYPES -> DailyBuiltPuzzle(
                spec,
                WordPuzzleRegistry.createPuzzle(type, d, context, spec.seed).copy(puzzleId = id(spec)),
                WordPuzzleRegistry.screenTypeName(type),
            )
            else -> throw IllegalArgumentException("Not a daily game: $type")
        }
    }

    /** Every daily puzzle id starts with this (telemetry uses it for is_daily). */
    const val ID_PREFIX = "daily_"

    private fun id(spec: DailyPuzzleSpec) = "$ID_PREFIX${spec.number}_${spec.type}"
}
