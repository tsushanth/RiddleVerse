// UniqueObjectRound.kt
package com.kreativekoala.riddleverse

/**
 * Answer handling shared by every Unique Object screen, so they all behave the same way.
 *
 * Rule (owner, 2026-12-23): the board stays until the player taps the odd one out or runs out of hearts.
 * - Wrong pick: costs one heart, that object is marked wrong and can't be tapped again, the player keeps trying.
 * - Timer runs out with nothing picked: costs one heart, same as a wrong pick, and the timer restarts.
 *   The board never closes on its own while hearts remain.
 * - Last heart lost (by a wrong pick or by the timer): the round ends, the odd one out is revealed, then the
 *   normal "not solved" completion runs.
 * - Right pick: the round ends solved, then the normal success completion runs.
 *
 * Immutable: each call returns the next round plus what happened, so it is easy to test and to hold in Compose state.
 */
data class UniqueObjectRound(
    val correctIndex: Int?,
    val heartsLeft: Int,
    val wrongPicks: Set<Int> = emptySet(),
    val timeouts: Int = 0,
    val outcome: Outcome? = null,
    /** Set once the screen has handed the result on (advance). Guards against reporting one round twice. */
    val advanced: Boolean = false
) {
    enum class Outcome { SOLVED, OUT_OF_HEARTS }

    /** What a tap or a timer expiry did. */
    sealed interface Event {
        /** Wrong pick; the board stays. */
        data class Wrong(val index: Int, val heartsLeft: Int) : Event
        /** Timer ran out; one heart lost, the board stays and the timer restarts. */
        data class TimedOut(val heartsLeft: Int) : Event
        /** Right pick; the round is over. */
        data class Solved(val index: Int) : Event
        /** Last heart gone; the round is over and the odd one out is revealed. */
        data class OutOfHearts(val byTimeout: Boolean) : Event
        /** Tap on an object already marked wrong, or anything after the round ended. Nothing changes. */
        data object Ignored : Event
    }

    /** How one object should look. */
    enum class Mark { NONE, WRONG, CORRECT }

    val isOver: Boolean get() = outcome != null
    val mistakes: Int get() = wrongPicks.size + timeouts

    fun pick(index: Int): Pair<UniqueObjectRound, Event> {
        if (isOver || index in wrongPicks) return this to Event.Ignored
        if (correctIndex != null && index == correctIndex) {
            return copy(outcome = Outcome.SOLVED) to Event.Solved(index)
        }
        val hearts = (heartsLeft - 1).coerceAtLeast(0)
        val next = copy(heartsLeft = hearts, wrongPicks = wrongPicks + index)
        return if (hearts == 0) {
            next.copy(outcome = Outcome.OUT_OF_HEARTS) to Event.OutOfHearts(byTimeout = false)
        } else {
            next to Event.Wrong(index, hearts)
        }
    }

    fun timeUp(): Pair<UniqueObjectRound, Event> {
        if (isOver) return this to Event.Ignored
        val hearts = (heartsLeft - 1).coerceAtLeast(0)
        val next = copy(heartsLeft = hearts, timeouts = timeouts + 1)
        return if (hearts == 0) {
            next.copy(outcome = Outcome.OUT_OF_HEARTS) to Event.OutOfHearts(byTimeout = true)
        } else {
            next to Event.TimedOut(hearts)
        }
    }

    /**
     * Claim the single hand-off to the next puzzle. Returns the round marked advanced and true the first time
     * it is called after the round ended; afterwards (or before the round ended) it returns false.
     */
    fun claimAdvance(): Pair<UniqueObjectRound, Boolean> =
        if (isOver && !advanced) copy(advanced = true) to true else this to false

    fun markFor(index: Int): Mark = when {
        index in wrongPicks -> Mark.WRONG
        // The odd one out is shown once the round is over, whether solved or revealed after the last heart.
        isOver && index == correctIndex -> Mark.CORRECT
        else -> Mark.NONE
    }

    fun canTap(index: Int): Boolean = !isOver && index !in wrongPicks

    companion object {
        fun start(correctIndex: Int?, hearts: Int) =
            UniqueObjectRound(correctIndex = correctIndex, heartsLeft = hearts.coerceAtLeast(1))
    }
}

/** Index of the only object whose shape+colour pair appears once, or null if there is none. */
fun uniqueObjectCorrectIndex(objects: List<UniqueObject>): Int? =
    objects.withIndex()
        .groupBy { "${it.value.shape}-${it.value.color}" }
        .values
        .firstOrNull { it.size == 1 }
        ?.first()?.index
