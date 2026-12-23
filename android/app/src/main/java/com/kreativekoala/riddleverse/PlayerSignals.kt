package com.kreativekoala.riddleverse

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.provider.Settings
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.saveable.rememberSaveable

// Android 210: in-game signals (solve, hint, tutorial) and the "first games of a type are easier" counters.

/**
 * Called by a game the moment its result shows (before Continue), so `complete` / `fail` is sent at solve time even if
 * the player never taps Continue. Provided by PuzzleScreen; elsewhere it does nothing.
 */
val LocalPuzzleResult = compositionLocalOf<(success: Boolean, score: Int, mistakes: Int?, reason: String?) -> Unit> { { _, _, _, _ -> } }

/** Called by a game when the player uses a hint. Provided by PuzzleScreen; elsewhere it does nothing. */
val LocalPuzzleHint = compositionLocalOf<() -> Unit> { {} }

/** True while the open puzzle is the shared daily puzzle. Provided by PuzzleScreen. */
val LocalPuzzleIsDaily = compositionLocalOf { false }

/** Test devices whose events must not count as players. */
object TestDevice {
    fun detect(context: Context): Boolean = try {
        // Firebase Test Lab sets this on its devices; Play's pre-launch report runs on Test Lab.
        Settings.System.getString(context.contentResolver, "firebase.test.lab") == "true" ||
            ActivityManager.isUserAMonkey() ||
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ActivityManager.isRunningInUserTestHarness()
            else @Suppress("DEPRECATION") ActivityManager.isRunningInTestHarness()
    } catch (_: Throwable) { false }
}

/**
 * How many games of a type (and of a type at one difficulty) this install has started and won. Local only
 * (SharedPreferences "first_games"), never sent. Counted in PuzzleEvents.puzzleShown / puzzleFinished.
 */
object FirstGames {
    private const val PREFS = "first_games"
    @Volatile private var ctx: Context? = null

    fun init(context: Context) { ctx = context.applicationContext }

    private fun prefs() = ctx?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun starts(type: String, difficulty: String? = null): Int = prefs()?.getInt("start_" + key(type, difficulty), 0) ?: 0
    fun wins(type: String, difficulty: String? = null): Int = prefs()?.getInt("win_" + key(type, difficulty), 0) ?: 0

    fun recordStart(type: String, difficulty: String?) = bump("start_", type, difficulty)
    fun recordWin(type: String, difficulty: String?) = bump("win_", type, difficulty)

    private fun bump(prefix: String, type: String, difficulty: String?) {
        val p = prefs() ?: return
        val keys = listOfNotNull(key(type, null), difficulty?.let { key(type, it) })
        val e = p.edit()
        for (k in keys) e.putInt(prefix + k, (p.getInt(prefix + k, 0) + 1).coerceAtMost(1_000_000))
        e.apply()
    }

    private fun key(type: String, difficulty: String?) =
        type.lowercase() + (difficulty?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }?.let { "_$it" } ?: "")

    /** First Pixel Logic boards (Medium/Hard) are 5x5 until the first win, at most [StarterRules.PIXEL_LOGIC_STARTS]. */
    fun pixelLogicStarterSize(difficulty: String): Int =
        if (StarterRules.pixelLogic(difficulty, starts(SpatialPuzzles.PIXEL_LOGIC), wins(SpatialPuzzles.PIXEL_LOGIC))) StarterRules.PIXEL_LOGIC_SIZE else 0

    /** First Medium Crowns boards are 6x6 with the easiest logic. */
    fun crownsStarterSize(difficulty: String): Int =
        if (StarterRules.crownsMedium(difficulty, starts(CrownsGame.TYPE, "medium"), wins(CrownsGame.TYPE, "medium"))) StarterRules.CROWNS_MEDIUM_SIZE else 0

    /** True until the player's first-ever anagram has been shown (Android 210): that one is a short, common word. */
    fun anagramStarterPending(): Boolean = prefs()?.getBoolean(K_ANAGRAM_STARTER, false) == false

    fun markAnagramStarterShown() { prefs()?.edit()?.putBoolean(K_ANAGRAM_STARTER, true)?.apply() }

    private const val K_ANAGRAM_STARTER = "anagram_starter_done"

    /** First Linkup boards (Medium/Hard) come from the easy pool: no letter-trick group left to find. */
    fun linkupStarter(difficulty: String): Boolean =
        StarterRules.linkup(difficulty, starts(WordPuzzleRegistry.LINKUP), wins(WordPuzzleRegistry.LINKUP))
}

/** Pure rules for the easier first games. Later games are unchanged. */
object StarterRules {
    const val PIXEL_LOGIC_SIZE = 5
    const val PIXEL_LOGIC_STARTS = 3
    const val CROWNS_MEDIUM_SIZE = 6
    const val CROWNS_MEDIUM_WINS = 2
    const val CROWNS_MEDIUM_STARTS = 4
    const val LINKUP_STARTS = 3

    private fun isEasy(d: String) = d.trim().equals("easy", ignoreCase = true)

    /** Easy is already 5x5. Until the first win, for at most 3 boards. */
    fun pixelLogic(difficulty: String, starts: Int, wins: Int) = !isEasy(difficulty) && wins < 1 && starts < PIXEL_LOGIC_STARTS

    /** Medium only, counted on Medium Crowns games: until 2 Medium wins, for at most 4 Medium boards. */
    fun crownsMedium(difficulty: String, mediumStarts: Int, mediumWins: Int) =
        difficulty.trim().equals("medium", ignoreCase = true) && mediumWins < CROWNS_MEDIUM_WINS && mediumStarts < CROWNS_MEDIUM_STARTS

    /** Easy already serves the easy pool. Until the first win, for at most 3 boards. */
    fun linkup(difficulty: String, starts: Int, wins: Int) = !isEasy(difficulty) && wins < 1 && starts < LINKUP_STARTS
}

/**
 * Sends tutorial_shown once when the calling composable first appears (kept across rotation) and returns the dismiss
 * callback, which sends tutorial_dismissed once: done = true when read to the end / Got it, false when skipped, null when
 * the screen only knows it closed (channel "close"). Call it inside the branch that shows the tutorial, so every opening
 * is its own pair.
 */
@Composable
fun rememberTutorialTracking(type: String, source: String, isDaily: Boolean = false): (done: Boolean?) -> Unit {
    val sessionId = rememberSaveable(type, source) { PuzzleEventsClient.newId() }
    val shownAt = rememberSaveable(type, source) { System.currentTimeMillis() }
    val reported = rememberSaveable(type, source) { booleanArrayOf(false, false) } // shown, dismissed
    val puzzleType = PuzzleEventsClient.sanitizePuzzleType(type)
    LaunchedEffect(sessionId) {
        if (puzzleType != null && !reported[0]) { reported[0] = true; PuzzleEvents.tutorialShown(puzzleType, source, sessionId, isDaily) }
    }
    return { done ->
        if (puzzleType != null && !reported[1]) {
            reported[1] = true
            PuzzleEvents.tutorialDismissed(puzzleType, when (done) { true -> "done"; false -> "skip"; null -> "close" }, System.currentTimeMillis() - shownAt, sessionId, isDaily)
        }
    }
}

/** Short in-game rules for the word games that have no step tutorial (Code Cracker has one). */
object WordRules {
    @StringRes
    fun rulesRes(type: String?): Int? = when (type?.lowercase()) {
        WordPuzzleRegistry.WORD_HIVE -> R.string.word_rules_wordhive
        WordPuzzleRegistry.LINKUP -> R.string.word_rules_linkup
        WordPuzzleRegistry.WORD_GUESS -> R.string.word_rules_wordguess
        WordPuzzleRegistry.WORD_LADDER -> R.string.word_rules_wordladder
        WordPuzzleRegistry.LETTER_BALLOONS -> R.string.word_rules_letterballoons
        RiddlePack.TYPE -> R.string.word_rules_riddle
        else -> null
    }

    fun has(type: String?) = rulesRes(type) != null && !StepTutorialKeys.has(type)
}

/**
 * "Tutorial seen" for a game, whatever key the entry path used: the catalog key (start screen), the puzzle's type (game
 * screen) or the tutorial's dispatch key can differ for older games, so all three are checked and marked.
 */
object TutorialSeen {
    private fun keys(type: String): Set<String> =
        linkedSetOf(type.trim(), type.trim().lowercase(), TutorialRegistry.dispatchKey(type)).filter { it.isNotEmpty() }.toSet()

    fun isSeen(prefs: TutorialPreferences, type: String) = keys(type).any { prefs.hasSeenTutorial(it) }
    fun mark(prefs: TutorialPreferences, type: String) = keys(type).forEach { prefs.markTutorialSeen(it) }
}

/**
 * Where a player reopens a game's tutorial during play (Android 210 owner rule: every game has one). The registry test
 * fails when a catalog game has none.
 */
object PuzzleHelp {
    enum class Entry { STEP_HEADER, WORD_HEADER, SPATIAL_HEADER, GRID_RULES, CLASSIC_HEADER, FLOATING, NONE }

    fun entry(type: String?): Entry {
        val t = type?.trim()?.lowercase().orEmpty()
        return when {
            t.isEmpty() || !TutorialRegistry.hasTutorial(t) -> Entry.NONE
            StepTutorialKeys.has(t) -> Entry.STEP_HEADER
            WordRules.has(t) || WordPuzzleRegistry.isWordPuzzleType(t) -> Entry.WORD_HEADER
            SpatialPuzzles.isSpatial(t) -> Entry.SPATIAL_HEADER
            GridPuzzleFactory.isGridType(t) -> Entry.GRID_RULES
            ClassicPuzzles.isClassic(t) -> Entry.CLASSIC_HEADER
            else -> Entry.FLOATING
        }
    }
}

/** The easy first anagram (Android 210): a short, common word from res/values/arrays_anagram_starter.xml. */
object AnagramStarter {
    data class Word(val word: String, val clue: String)

    /** "WORD|clue" items; malformed ones are skipped. */
    fun parse(items: Array<String>): List<Word> = items.mapNotNull { item ->
        val parts = item.split('|', limit = 2)
        val w = parts.getOrNull(0)?.trim().orEmpty()
        val c = parts.getOrNull(1)?.trim().orEmpty()
        if (w.length in 4..5 && w.all { it.isLetter() } && c.isNotEmpty()) Word(w, c) else null
    }

    /** The letters of [word] in a shuffled order that never spells the word itself (when that is possible). */
    fun scramble(word: String, random: kotlin.random.Random): String {
        if (word.toSet().size < 2) return word
        repeat(20) {
            val s = word.toList().shuffled(random).joinToString("")
            if (!s.equals(word, ignoreCase = true)) return s
        }
        return word.drop(1) + word.first() // rotate: differs from the word because it has two or more distinct letters
    }
}
