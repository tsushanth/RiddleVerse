package com.kreativekoala.riddleverse

import androidx.annotation.StringRes
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Step tutorials for Home's "New games" row: Linkup, Word Hive, Word Ladder, Word Guess, Letter Balloons, Trail.
 *
 * Every worked example is checked against the game's own rules in NewGameTutorialTest (WordGuessRules.evaluate,
 * WordLadderRules, LetterBalloonsGame, WordHiveRules, LinkupRules, TrailPuzzle/TrailState and TrailEngine.penalizedScore),
 * and the example words are in the app's word lists. The word games play in English, so their example words stay English
 * (game data, like the tiles in the game); only the explanations are translated. Linkup's example tiles are translated.
 */
object NewGameTutorials {
    /** Word Guess: answer PLANT, solved on the third guess. */
    object Guess {
        const val ANSWER = "PLANT"
        val GUESSES = listOf("STARE", "CHANT", "PLANT")
        val score get() = WordGuessRules.score(GUESSES.size, hintUsed = false, hard = false)
        /** Hint penalty: WordGuessRules.score takes 30 off for a hint. */
        val hintCost get() = WordGuessRules.score(GUESSES.size, false, false) - WordGuessRules.score(GUESSES.size, true, false)
        val hardBonus get() = WordGuessRules.score(GUESSES.size, false, true) - WordGuessRules.score(GUESSES.size, false, false)
        val base get() = WordGuessRules.score(WordGuessRules.MAX_TRIES, false, false)
        val perTryLeft get() = WordGuessRules.score(WordGuessRules.MAX_TRIES - 1, false, false) - base
    }

    /** Word Ladder: CAT to DOG in three steps (par 3); the generator's own fallback ladder. */
    object Ladder {
        val CHAIN = listOf("CAT", "COT", "DOT", "DOG")
        val steps get() = CHAIN.size - 1
        val par get() = steps
        val score get() = WordLadderRules.score(steps, par, 0)
        val base get() = WordLadderRules.score(par + 3, par, 0) - 30
        const val PER_STAR = 30
        val hintCost get() = WordLadderRules.score(steps, par, 0) - WordLadderRules.score(steps, par, 1)
        /** Index of the letter changed in the first step (A in CAT). */
        const val FIRST_CHANGE = 1
    }

    /** Letter Balloons: Animals, KOALA, on Easy; one miss (E). */
    object Balloons {
        const val WORD = "KOALA"
        const val CATEGORY = "Animals"
        const val MISS = 'E'
        val GUESSES = listOf('A', MISS, 'O', 'L', 'K')
        val easyLives get() = LetterBalloonsData.lives("Easy")
        fun after(n: Int) = GUESSES.take(n).fold(LetterBalloonsGame(WORD.lowercase(), CATEGORY, easyLives)) { g, c -> g.guess(c) }
        val won get() = after(GUESSES.size)
        val baseScore get() = LetterBalloonsGame("a", CATEGORY, 0, setOf('a')).score()
        val perBalloon get() = LetterBalloonsGame("a", CATEGORY, 1, setOf('a')).score() - baseScore
        val hintCost get() = LetterBalloonsGame("a", CATEGORY, 9, setOf('a')).score() -
            LetterBalloonsGame("a", CATEGORY, 9, setOf('a'), hintsUsed = 1).score()
    }

    /** Word Hive: letters of PLAYING, A in the centre. */
    object Hive {
        const val CENTER = 'A'
        const val OUTER = "GILNPY"
        val letters get() = (OUTER + CENTER).lowercase().toSet()
        const val SHORT_WORD = "PAIN"
        const val LONG_WORD = "PLAIN"
        const val REUSE_WORD = "GANG"
        const val NO_CENTER = "PING"
        const val TOO_SHORT = "NAP"
        const val PANGRAM = "PLAYING"
        fun points(w: String) = WordHiveRules.wordScore(w.lowercase(), letters)
        /** Word Hive takes 10 off the final score per hint (WordHiveScreen finalScore). */
        const val HINT_COST = 10
    }

    /** Linkup: two of the four groups, with ORANGE fitting both on purpose. */
    object Linkup {
        @StringRes val TILES = listOf(
            R.string.tut_lk_w_apple, R.string.tut_lk_w_red, R.string.tut_lk_w_pear, R.string.tut_lk_w_blue,
            R.string.tut_lk_w_orange, R.string.tut_lk_w_green, R.string.tut_lk_w_plum, R.string.tut_lk_w_pink,
        )
        @StringRes val FRUIT = listOf(R.string.tut_lk_w_apple, R.string.tut_lk_w_pear, R.string.tut_lk_w_plum, R.string.tut_lk_w_orange)
        val easy get() = LinkupRules.profile("easy")
        val medium get() = LinkupRules.profile("medium")
        val hard get() = LinkupRules.profile("hard")
        /** LinkupRules.score: 10 off per mistake and per hint. */
        val penalty get() = LinkupRules.score(LinkupState(solved = listOf(0, 1, 2, 3)), medium) -
            LinkupRules.score(LinkupState(solved = listOf(0, 1, 2, 3), mistakes = 1), medium)
    }

    /** Trail: a 4x4 example board with four dots and two walls (cells numbered row by row). */
    object Trail {
        const val N = 4
        val SOLUTION = intArrayOf(0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12)
        val DOTS = intArrayOf(0, 7, 9, 12)
        /** Ends on the last dot with four squares (10, 11, 14, 15) uncovered. */
        val EARLY = intArrayOf(0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 13, 12)
        val puzzle: TrailPuzzle get() = TrailPuzzle(
            N, DOTS,
            wallE = BooleanArray(N * N),
            wallS = BooleanArray(N * N).also { it[1] = true; it[10] = true },
            solution = SOLUTION, band = 0, nodes = 0
        )
        val uncoveredEarly get() = N * N - EARLY.size
        const val HINT_SQUARES = 3
        val perfectEasy get() = TrailState(puzzle).score()
        val perfectEasyOneHint get() = TrailState(puzzle).also { it.hint(HINT_SQUARES) }.score()
        val earlyPercent get() = TrailEngine.penalizedScore(100, uncoveredEarly)
    }
}

private val wordColors = listOf(Color(0xFF1E8E5A), Color(0xFF14604A))
private val tutInk = Color(0xFF231B4A)
private val tileNeutral = Color(0xFFF1EEF8)

// ---------------------------------------------------------------------------------------------- Word Guess

internal fun wordGuessTutorial(): StepTutorial {
    val g = NewGameTutorials.Guess
    return StepTutorial(
        type = WordPuzzleRegistry.WORD_GUESS, emoji = "🟩", titleRes = R.string.cat_wordguess_title, colors = wordColors,
        steps = listOf(
            StepTutorialStep(R.string.tut_wg_s1_title, R.string.tut_wg_s1_body, listOf(WordGuessRules.WORD_LENGTH, WordGuessRules.MAX_TRIES)) {
                GuessRows(listOf(g.GUESSES[0]), g.ANSWER, submitted = false)
            },
            StepTutorialStep(R.string.tut_wg_s2_title, R.string.tut_wg_s2_body) {
                GuessRows(listOf(g.GUESSES[0]), g.ANSWER, submitted = true)
            },
            StepTutorialStep(R.string.tut_wg_s3_title, R.string.tut_wg_s3_body, listOf(g.GUESSES[1], g.GUESSES[2])) {
                GuessRows(g.GUESSES, g.ANSWER, submitted = true)
            },
            StepTutorialStep(
                R.string.tut_wg_s4_title, R.string.tut_wg_s4_body,
                listOf(g.hintCost, g.base, g.perTryLeft, g.hardBonus, g.GUESSES.size, g.score)
            ),
        )
    )
}

@Composable
private fun GuessRows(guesses: List<String>, answer: String, submitted: Boolean) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        guesses.forEach { w ->
            val fb = if (submitted) WordGuessRules.evaluate(w, answer) else null
            LetterRow(w, fb)
        }
    }
}

@Composable
private fun LetterRow(word: String, states: List<LetterState>?, size: Dp = 34.dp, selected: Int = -1) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        word.forEachIndexed { i, c -> LetterTile(c, states?.getOrNull(i), size, selected = i == selected) }
    }
}

@Composable
private fun LetterTile(c: Char?, state: LetterState?, size: Dp = 34.dp, selected: Boolean = false, fill: Color? = null) {
    val bg = fill ?: state?.let { WordPuzzleColors.container(it, Color.White) } ?: Color.White
    val fg = state?.let { WordPuzzleColors.content(it, tutInk) } ?: tutInk
    val border = when {
        selected -> Color(0xFF3A7BD5)
        state == null -> Color(0xFF9A93B8)
        else -> bg
    }
    Box(
        Modifier.size(size).background(bg, RoundedCornerShape(6.dp)).border(if (selected) 3.dp else 1.5.dp, border, RoundedCornerShape(6.dp)),
        contentAlignment = Alignment.Center
    ) {
        Text((c?.uppercaseChar() ?: ' ').toString(), fontSize = (size.value * 0.48f).sp, fontWeight = FontWeight.Bold, color = fg)
        if (state != null) {
            Text(WordPuzzleColors.glyph(state), fontSize = 9.sp, color = fg, modifier = Modifier.align(Alignment.TopEnd).padding(end = 3.dp))
        }
    }
}

// ---------------------------------------------------------------------------------------------- Word Ladder

internal fun wordLadderTutorial(): StepTutorial {
    val l = NewGameTutorials.Ladder
    return StepTutorial(
        type = WordPuzzleRegistry.WORD_LADDER, emoji = "🪜", titleRes = R.string.cat_wordladder_title,
        colors = listOf(Color(0xFF3AA0FF), Color(0xFF1F7BD6)),
        steps = listOf(
            StepTutorialStep(R.string.tut_wl_s1_title, R.string.tut_wl_s1_body) {
                Ladder(listOf(l.CHAIN.first(), "?", l.CHAIN.last()))
            },
            StepTutorialStep(R.string.tut_wl_s2_title, R.string.tut_wl_s2_body, listOf(l.CHAIN[0], l.CHAIN[1])) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    LetterRow(l.CHAIN[0], null, selected = l.FIRST_CHANGE)
                    Text("→", fontSize = 20.sp, color = tutInk)
                    LetterRow(l.CHAIN[1], null, selected = l.FIRST_CHANGE)
                }
            },
            StepTutorialStep(R.string.tut_wl_s3_title, R.string.tut_wl_s3_body, l.CHAIN + listOf(l.steps)) {
                Ladder(l.CHAIN)
            },
            StepTutorialStep(
                R.string.tut_wl_s4_title, R.string.tut_wl_s4_body,
                listOf(3, 2, 2, 1, l.PER_STAR, l.base, l.hintCost, l.steps, l.score)
            ),
        )
    )
}

@Composable
private fun Ladder(words: List<String>) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        words.forEachIndexed { i, w ->
            if (i > 0) Text("↓", fontSize = 12.sp, color = tutInk)
            val goal = i == words.lastIndex
            if (w == "?") Text("…", fontSize = 18.sp, color = tutInk)
            else LetterRow(w, if (goal) List(w.length) { LetterState.CORRECT } else null, size = 30.dp)
        }
    }
}

// ---------------------------------------------------------------------------------------------- Letter Balloons

internal fun letterBalloonsTutorial(): StepTutorial {
    val b = NewGameTutorials.Balloons
    val lives = listOf(LetterBalloonsData.lives("Easy"), LetterBalloonsData.lives("Medium"), LetterBalloonsData.lives("Hard"))
    return StepTutorial(
        type = WordPuzzleRegistry.LETTER_BALLOONS, emoji = "🎈", titleRes = R.string.cat_letterballoons_title,
        colors = listOf(Color(0xFFFF6B6B), Color(0xFFD94848)),
        steps = listOf(
            StepTutorialStep(R.string.tut_lb_s1_title, R.string.tut_lb_s1_body) { BalloonBoard(b.after(0)) },
            StepTutorialStep(R.string.tut_lb_s2_title, R.string.tut_lb_s2_body, listOf(b.GUESSES[0].toString())) { BalloonBoard(b.after(1)) },
            StepTutorialStep(R.string.tut_lb_s3_title, R.string.tut_lb_s3_body, lives + listOf(b.MISS.toString())) { BalloonBoard(b.after(2)) },
            StepTutorialStep(
                R.string.tut_lb_s4_title, R.string.tut_lb_s4_body,
                listOf(b.hintCost, b.baseScore, b.perBalloon, b.WORD, b.won.livesLeft, b.won.score())
            ) { BalloonBoard(b.won) },
        )
    )
}

@Composable
private fun BalloonBoard(g: LetterBalloonsGame) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("🏷️ ${g.category}", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = tutInk) // i18n-ok: game data (English category)
        Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            val palette = listOf(Color(0xFFE53935), Color(0xFF1E88E5), Color(0xFF43A047), Color(0xFFFDD835), Color(0xFF8E24AA))
            for (i in 0 until g.maxLives) {
                val up = i < g.livesLeft
                Box(Modifier.size(width = 16.dp, height = 20.dp).background(if (up) palette[i % palette.size] else Color(0xFFDDD8EA), CircleShape))
            }
        }
        LetterRowMasked(g.maskedLetters)
        if (g.wrongLetters.isNotEmpty()) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                g.wrongLetters.forEach { LetterTile(it, LetterState.ABSENT, 26.dp) }
            }
        }
    }
}

@Composable
private fun LetterRowMasked(letters: List<Char?>) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        letters.forEach { c -> LetterTile(c, if (c != null) LetterState.CORRECT else null, 32.dp) }
    }
}

// ---------------------------------------------------------------------------------------------- Word Hive

internal fun wordHiveTutorial(): StepTutorial {
    val h = NewGameTutorials.Hive
    return StepTutorial(
        type = WordPuzzleRegistry.WORD_HIVE, emoji = "🐝", titleRes = R.string.cat_wordhive_title,
        colors = listOf(Color(0xFFFFB020), Color(0xFFD98A00)),
        steps = listOf(
            StepTutorialStep(R.string.tut_wh_s1_title, R.string.tut_wh_s1_body, listOf(WordHiveRules.MIN_WORD)) { HiveLetters() },
            StepTutorialStep(
                R.string.tut_wh_s2_title, R.string.tut_wh_s2_body,
                listOf(h.CENTER.toString(), h.SHORT_WORD, h.LONG_WORD, h.REUSE_WORD, h.NO_CENTER, h.TOO_SHORT)
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    HiveLetters(small = true)
                    WordChips(listOf(h.SHORT_WORD to true, h.LONG_WORD to true, h.REUSE_WORD to true, h.NO_CENTER to false, h.TOO_SHORT to false))
                }
            },
            StepTutorialStep(
                R.string.tut_wh_s3_title, R.string.tut_wh_s3_body,
                listOf(WordHiveRules.MIN_WORD, h.points(h.SHORT_WORD), h.LONG_WORD, h.points(h.LONG_WORD), WordHiveRules.PANGRAM_BONUS, h.PANGRAM, h.points(h.PANGRAM))
            ) {
                WordChips(listOf(h.SHORT_WORD to true, h.LONG_WORD to true, h.PANGRAM to true), points = true)
            },
            StepTutorialStep(R.string.tut_wh_s4_title, R.string.tut_wh_s4_body, listOf(h.HINT_COST)),
        )
    )
}

@Composable
private fun HiveLetters(small: Boolean = false) {
    val h = NewGameTutorials.Hive
    val o = h.OUTER
    val size = if (small) 30.dp else 40.dp
    val gold = Color(0xFFFFB020)
    @Composable fun cell(c: Char, center: Boolean = false) = Box(
        Modifier.size(size).background(if (center) gold else tileNeutral, CircleShape), contentAlignment = Alignment.Center
    ) { Text(c.toString(), fontSize = (size.value * 0.45f).sp, fontWeight = FontWeight.Bold, color = tutInk) }
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { cell(o[0]); cell(o[1]) }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { cell(o[2]); cell(h.CENTER, center = true); cell(o[3]) }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { cell(o[4]); cell(o[5]) }
    }
}

@Composable
private fun WordChips(words: List<Pair<String, Boolean>>, points: Boolean = false) {
    val h = NewGameTutorials.Hive
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        words.chunked(3).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                row.forEach { (w, ok) ->
                    val color = if (ok) WordPuzzleColors.correct else Color(0xFFC62828)
                    val label = if (points) "$w +${h.points(w)}" else "$w ${if (ok) "✓" else "✗"}"
                    Text(
                        label, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = color,
                        modifier = Modifier.border(1.5.dp, color, RoundedCornerShape(12.dp)).padding(horizontal = 8.dp, vertical = 3.dp)
                    )
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Linkup

internal fun linkupTutorial(): StepTutorial {
    val k = NewGameTutorials.Linkup
    return StepTutorial(
        type = WordPuzzleRegistry.LINKUP, emoji = "🧩", titleRes = R.string.cat_linkup_title,
        colors = listOf(Color(0xFF5C6BC0), Color(0xFF3F4FA0)),
        steps = listOf(
            StepTutorialStep(
                R.string.tut_lk_s1_title, R.string.tut_lk_s1_body,
                listOf(LinkupRules.GROUPS * LinkupRules.GROUP_SIZE, LinkupRules.GROUPS, LinkupRules.GROUP_SIZE)
            ) { LinkupTiles(selected = emptySet()) },
            StepTutorialStep(R.string.tut_lk_s2_title, R.string.tut_lk_s2_body) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    LinkupTiles(selected = k.FRUIT.toSet())
                    LinkupGroupBar(1, R.string.tut_lk_g_fruit, k.FRUIT)
                }
            },
            StepTutorialStep(R.string.tut_lk_s3_title, R.string.tut_lk_s3_body, listOf(LinkupRules.MAX_MISTAKES)) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    for (tier in 1..4) {
                        Text("${LinkupRules.tierGlyph(tier)}  ${stringResource(tierName(tier))}", fontSize = 13.sp, color = tutInk) // i18n-ok: glyph + localized name
                    }
                }
            },
            StepTutorialStep(
                R.string.tut_lk_s4_title, R.string.tut_lk_s4_body,
                listOf(k.easy.maxHints, k.medium.maxHints, k.hard.maxHints, k.easy.baseScore, k.medium.baseScore, k.hard.baseScore, k.penalty)
            ),
        )
    )
}

@StringRes private fun tierName(tier: Int) = when (tier) {
    1 -> R.string.tut_lk_tier1; 2 -> R.string.tut_lk_tier2; 3 -> R.string.tut_lk_tier3; else -> R.string.tut_lk_tier4
}

@Composable
private fun LinkupTiles(selected: Set<Int>) {
    val tiles = NewGameTutorials.Linkup.TILES
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        tiles.chunked(4).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                row.forEach { id ->
                    val sel = id in selected
                    Box(
                        Modifier.weight(1f).height(38.dp)
                            .background(if (sel) Color(0xFF5C6BC0) else tileNeutral, RoundedCornerShape(8.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(stringResource(id).uppercase(), fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1,
                            color = if (sel) Color.White else tutInk, textAlign = TextAlign.Center)
                    }
                }
            }
        }
    }
}

@Composable
private fun LinkupGroupBar(tier: Int, @StringRes title: Int, words: List<Int>) {
    Column(
        Modifier.fillMaxWidth().background(Color(0xFFFFE08A), RoundedCornerShape(8.dp)).padding(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("${LinkupRules.tierGlyph(tier)}  ${stringResource(title).uppercase()}", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = tutInk) // i18n-ok
        Text(words.map { stringResource(it) }.joinToString(", "), fontSize = 12.sp, color = tutInk)
    }
}

// ---------------------------------------------------------------------------------------------- Trail

internal fun trailTutorial(): StepTutorial {
    val t = NewGameTutorials.Trail
    return StepTutorial(
        type = TrailGame.TYPE, emoji = "🧵", titleRes = R.string.cat_trail_title,
        colors = listOf(Color(0xFF7F00FF), Color(0xFFE100FF)),
        steps = listOf(
            StepTutorialStep(R.string.tut_tr_s1_title, R.string.tut_tr_s1_body) { TrailBoardExample(IntArray(0), gold = false) },
            StepTutorialStep(R.string.tut_tr_s2_title, R.string.tut_tr_s2_body) { TrailBoardExample(t.SOLUTION, gold = true) },
            StepTutorialStep(
                R.string.tut_tr_s3_title, R.string.tut_tr_s3_body,
                listOf(TrailEngine.PENALTY_PERCENT_PER_SQUARE, TrailEngine.PENALTY_FLOOR_PERCENT, t.uncoveredEarly, t.earlyPercent)
            ) { TrailBoardExample(t.EARLY, gold = false) },
            StepTutorialStep(
                R.string.tut_tr_s4_title, R.string.tut_tr_s4_body,
                listOf(t.HINT_SQUARES, t.perfectEasy, t.perfectEasyOneHint)
            ),
        )
    )
}

@Composable
private fun TrailBoardExample(line: IntArray, gold: Boolean) {
    val t = NewGameTutorials.Trail
    val p = remember { t.puzzle }
    val n = t.N
    val lineColor = if (gold) Color(0xFFFFC107) else Color(0xFF7F00FF)
    val paint = remember {
        android.graphics.Paint().apply {
            isAntiAlias = true; textAlign = android.graphics.Paint.Align.CENTER
            typeface = android.graphics.Typeface.DEFAULT_BOLD; color = android.graphics.Color.WHITE
        }
    }
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(150.dp)) {
            val cell = size.width / n
            fun center(c: Int) = Offset((c % n + 0.5f) * cell, (c / n + 0.5f) * cell)
            for (c in 0 until n * n) {
                drawRect(Color(0xFFEDE7F6), topLeft = Offset((c % n) * cell + 2f, (c / n) * cell + 2f),
                    size = androidx.compose.ui.geometry.Size(cell - 4f, cell - 4f))
            }
            for (c in 0 until n * n) {
                val x = (c % n) * cell; val y = (c / n) * cell
                if (p.wallE[c]) drawLine(tutInk, Offset(x + cell, y), Offset(x + cell, y + cell), strokeWidth = cell * 0.12f, cap = StrokeCap.Round)
                if (p.wallS[c]) drawLine(tutInk, Offset(x, y + cell), Offset(x + cell, y + cell), strokeWidth = cell * 0.12f, cap = StrokeCap.Round)
            }
            if (line.size > 1) {
                val path = Path().apply {
                    val s = center(line[0]); moveTo(s.x, s.y)
                    for (i in 1 until line.size) { val o = center(line[i]); lineTo(o.x, o.y) }
                }
                drawPath(path, lineColor, style = Stroke(cell * 0.22f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
            paint.textSize = cell * 0.38f
            p.waypoints.forEachIndexed { k, c ->
                val o = center(c)
                drawCircle(tutInk, cell * 0.3f, o)
                drawContext.canvas.nativeCanvas.drawText((k + 1).toString(), o.x, o.y + paint.textSize * 0.35f, paint)
            }
        }
    }
}
