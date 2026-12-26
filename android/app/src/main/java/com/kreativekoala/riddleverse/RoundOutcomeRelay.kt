package com.kreativekoala.riddleverse

/**
 * Carries a round result reported by a screen (onSubmitAnswer(Boolean), or onRoundResult on screens whose
 * onSubmitAnswer hands over the raw answer) over to its fetchNextPuzzle callback, which only gets the score.
 *
 * [take] returns the last reported result and clears it for the next round. No reported result counts as a loss:
 * the screens that skip the report on their way to fetchNextPuzzle do so on time-up or out-of-hearts.
 *
 * The win flag feeds PuzzleCompletionHandler: correct count, streak, score and coins, UserStatsManager isWin, group
 * completion, the puzzle_finished/puzzle_completed_enhanced analytics. Moving on to the next puzzle does not depend on it.
 */
internal class RoundOutcomeRelay {
    private var last: Boolean? = null

    fun record(correct: Boolean) {
        last = correct
    }

    fun take(): Boolean = (last ?: false).also { last = null }

    /** fetchNextPuzzle body for a wrapper: reports the round with the screen's real result instead of a hardcoded win. */
    fun complete(score: Int, handlePuzzleCompletion: (Boolean, Boolean, Int) -> Unit) {
        handlePuzzleCompletion(take(), true, score)
    }
}
