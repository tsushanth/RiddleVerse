package com.kreativekoala.riddleverse

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Step tutorials for the most-played games that still had a one-card tutorial (batch 3, ranked by Android starts in
 * puzzle_events): Anagram, Word Prefixes, Riddles, Sudoku, Pixel Logic, Color Shape Match.
 *
 * Every number in the texts comes from the game's own code (PuzzleScoring, WordPrefixScoring, RiddlePack, GridPlayState,
 * NonogramState, DifficultyManager, calculateUnifiedAdaptiveScore) and Batch3TutorialTest checks the worked examples
 * against it. Game data stays in English, as in the games (anagram words and clues, prefix words, riddles, colour words).
 */
object Batch3Tutorials {
    const val ANAGRAM = "anagram"
    const val WORD_PREFIX = "wordprefix"
    const val COLOR_MATCH = "colormatching"

    /** Anagram: a first-anagram starter word (res/values/arrays_anagram_starter.xml). */
    object Anagram {
        const val WORD = "HOUSE"
        const val CLUE = "A place where people live" // i18n-ok: game data (the starter word's English clue)
        const val LETTERS = "SOUHE"
        /** JumbleInputScreenWrapper's timer. */
        const val SECONDS = 60
        const val SOLVED_IN = 8
        val bases get() = listOf("easy", "medium", "hard", "expert").map { PuzzleScoring.basePoints(it) }
        val fastest get() = PuzzleScoring.SPEED_TIERS.first().first
        val fastBonusEasy get() = (PuzzleScoring.basePoints("easy") * PuzzleScoring.SPEED_TIERS.first().second).toInt()
        val streakStart get() = PuzzleScoring.STREAK_TIERS.minOf { it.first }
        val score get() = PuzzleScoring.points("easy", SOLVED_IN, inTime = true, streak = 0)
    }

    /** Word Prefixes: a real Easy puzzle (prefix STY, 120 s, targets 33/66/99) from the puzzle pool. */
    object Prefix {
        const val PREFIX = "STY"
        const val TYPED = "LE"
        const val WORD = "STYLE"
        const val WORD_POINTS = 14
        const val RARE_WORD = "STYLES"
        const val RARE_POINTS = 21
        const val RARE_RARITY = "uncommon"
        const val SECONDS = 120
        val TARGETS = listOf(33, 66, 99)
        /** WordPrefixPuzzleScreenWrapper's hearts. */
        const val HEARTS = 3
        /** A slow find (no quick-find bonus) with no run before it. */
        val wordScore get() = WordPrefixScoring.wordScore(WORD_POINTS, "common", "easy", streak = 0, timeElapsed = 9)
        val rareScore get() = WordPrefixScoring.wordScore(RARE_POINTS, RARE_RARITY, "easy", streak = 0, timeElapsed = 9)
        val bonuses get() = listOf("bronze", "silver", "gold").map { WordPrefixScoring.achievementBonus("easy", it) }
    }

    /** Riddles: the bank's first Easy riddle (assets/riddles/riddles_v1.json, e001). */
    object Riddle {
        const val ID = "e001"
        const val QUESTION = "I have hands but I cannot clap. I have a face but I cannot smile. What am I?" // i18n-ok: game data (English riddle)
        const val ANSWER = "clock"
        const val FIRST_HINT = "You can find me on a wall or on a wrist." // i18n-ok: game data (English riddle hint)
        const val LOOSE_GUESS = "The Clocks"
        const val HINTS = 3
        const val HINTS_USED = 1
        val stars get() = RiddlePack.stars(HINTS_USED)
        val score get() = RiddlePack.points(RiddleTier.EASY, HINTS_USED, solved = true)
        val perStar get() = RiddlePack.points(RiddleTier.EASY, 1, true) - RiddlePack.points(RiddleTier.EASY, 2, true)
        val mediumExtra get() = RiddlePack.points(RiddleTier.MEDIUM, 0, true) - RiddlePack.points(RiddleTier.EASY, 0, true)
        val hardExtra get() = RiddlePack.points(RiddleTier.HARD, 0, true) - RiddlePack.points(RiddleTier.EASY, 0, true)
        val minStars get() = RiddlePack.stars(HINTS)
    }

    /** Sudoku: an Easy 4x4 grid with 8 clues (SudokuGenerator's Easy size and clue count) and one solution. */
    object Sudoku {
        const val N = 4
        val PUZZLE = intArrayOf(1, 0, 0, 4, 0, 4, 1, 0, 2, 0, 0, 3, 0, 3, 2, 0)
        val SOLUTION = intArrayOf(1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1)
        /** Row 1, column 2: the row has 1 and 4, the column 4 and 3, so it is 2. */
        const val SURE_CELL = 1
        val ROW_HAS = listOf(1, 4)
        const val COLUMN_HAS = 3
        val sureDigit get() = SOLUTION[SURE_CELL]
        const val SOLVED_IN = 75
        const val MISTAKES = 1
        fun spec(difficulty: String) = GridSpec(GridGame.SUDOKU, N, difficulty, PUZZLE, SOLUTION, boxRows = 2, boxCols = 2)
        /** GridPlayState.score for a win after [seconds] with [mistakes] and [hints]. */
        fun score(difficulty: String = "easy", seconds: Int = 1, mistakes: Int = 0, hints: Int = 0): Int =
            GridPlayState(spec(difficulty)).also { it.elapsedSeconds = seconds; it.mistakes = mistakes; it.hintsUsed = hints }.score()
        val sizes get() = listOf("easy", "medium", "hard").map { SudokuGenerator.configFor(it)[0] }
        /** Long past twice par: no speed bonus, so the score is the tier's base. */
        private const val SLOW = 100_000
        val bases get() = listOf("easy", "medium", "hard").map { score(it, seconds = SLOW) }
        /** GridPlayState.score's Sudoku par on Easy. */
        const val PAR_EASY = 90
        val parBonus get() = score(seconds = PAR_EASY) - score(seconds = SLOW)
        val doubleParBonus get() = score(seconds = PAR_EASY * 2) - score(seconds = SLOW)
        val mistakeCost get() = score() - score(mistakes = 1)
        val hintCost get() = score() - score(hints = 1)
        val example get() = score(seconds = SOLVED_IN, mistakes = MISTAKES)
    }

    /** Pixel Logic: a 5x5 house, solvable by line logic alone (like every generated board). */
    object Pixel {
        const val N = 5
        private val ROWS = listOf("..#..", ".###.", "#####", ".#.#.", ".###.")
        val SOLUTION = BooleanArray(N * N) { ROWS[it / N][it % N] == '#' }
        val puzzle: NonogramPuzzle get() = NonogramEngine.cluesFor(N, SOLUTION).let { (r, c) -> NonogramPuzzle(N, SOLUTION, r, c) }
        const val FULL_ROW = 2
        const val MIDDLE_COLUMN = 2
        val middleClue get() = puzzle.colClues[MIDDLE_COLUMN].joinToString(" ")
        val middleNeeds get() = puzzle.colClues[MIDDLE_COLUMN].sum() + puzzle.colClues[MIDDLE_COLUMN].size - 1
        val sizes get() = listOf("easy", "medium", "hard").map { NonogramEngine.sizeFor(it) }
        /** NonogramState.score for a board of [size] after [hints] hints (the score depends on nothing else). */
        fun score(size: Int, hints: Int): Int {
            val full = BooleanArray(size * size) { true }
            val (r, c) = NonogramEngine.cluesFor(size, full)
            val s = NonogramState(NonogramPuzzle(size, full, r, c))
            repeat(hints) { s.hint() }
            return s.score()
        }
        /** PixelLogicScreen's stars: no hints = 3. */
        const val NO_HINT_STARS = 3
    }

    /** Color Shape Match: DifficultyManager's colorShapeMatching levels and the game's unified score. */
    object ColorMatch {
        const val ANSWER_SECONDS = 2
        private fun level(name: String) = DifficultyManager().getPuzzleConfig("colorShapeMatching")!!.levels.first { it.name == name }
        val easy get() = level("Easy")
        val medium get() = level("Medium")
        /** A right first answer on Easy after [ANSWER_SECONDS] s, as AdaptiveColorShapeMatchingPuzzleScreen scores it. */
        val firstAnswerEasy get() = easy.let {
            calculateUnifiedAdaptiveScore(
                isCorrect = true, timeSpent = ANSWER_SECONDS * 1000L, difficulty = it,
                challengeComplexity = generateAdaptiveColorShapeConfig(it).complexityLevel, currentStreak = 1,
                challengesCompleted = 1, timeLimit = it.timeLimit, puzzleType = "colorShapeMatching"
            )
        }
    }
}

private val b3Ink = Color(0xFF231B4A)
private val b3Tile = Color(0xFF6C4CF1)

// ---------------------------------------------------------------------------------------------- Anagram

internal fun anagramTutorial(): StepTutorial {
    val a = Batch3Tutorials.Anagram
    return StepTutorial(
        type = Batch3Tutorials.ANAGRAM, emoji = "🔤", titleRes = R.string.cat_anagram_title,
        colors = listOf(Color(0xFF4FB3D9), Color(0xFF2B7FB0)),
        steps = listOf(
            StepTutorialStep(R.string.tut_an_s1_title, R.string.tut_an_s1_body) { AnagramBoard(a.LETTERS, "") },
            StepTutorialStep(R.string.tut_an_s2_title, R.string.tut_an_s2_body, listOf(a.WORD)) { AnagramBoard(a.LETTERS, a.WORD.take(3)) },
            StepTutorialStep(R.string.tut_an_s3_title, R.string.tut_an_s3_body, listOf(a.SECONDS)) { AnagramBoard(a.LETTERS, a.WORD) },
            StepTutorialStep(
                R.string.tut_an_s4_title, R.string.tut_an_s4_body,
                a.bases + listOf(a.fastest, a.fastBonusEasy, a.streakStart, a.WORD, a.SOLVED_IN, a.score)
            ),
        )
    )
}

@Composable
private fun AnagramBoard(letters: String, typed: String) {
    val a = Batch3Tutorials.Anagram
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(a.CLUE, fontSize = 14.sp, color = b3Ink, textAlign = TextAlign.Center,
            modifier = Modifier.background(Color(0xFFDEF6FC), RoundedCornerShape(8.dp)).padding(horizontal = 12.dp, vertical = 6.dp))
        val shown = typed.padEnd(a.WORD.length, '_').toList().joinToString(" ")
        Text(shown, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Color.White, letterSpacing = 2.sp,
            modifier = Modifier.background(b3Ink, RoundedCornerShape(8.dp)).padding(horizontal = 16.dp, vertical = 6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            letters.forEach { c -> LetterBox(c.toString(), b3Tile, Color.White) }
        }
    }
}

@Composable
private fun LetterBox(text: String, bg: Color, fg: Color, size: Dp = 34.dp, border: Color = bg) {
    Box(
        Modifier.size(size).background(bg, RoundedCornerShape(6.dp)).border(2.dp, border, RoundedCornerShape(6.dp)),
        contentAlignment = Alignment.Center
    ) { Text(text, fontSize = (size.value * 0.45f).sp, fontWeight = FontWeight.Bold, color = fg) }
}

// ---------------------------------------------------------------------------------------------- Word Prefixes

internal fun wordPrefixTutorial(): StepTutorial {
    val p = Batch3Tutorials.Prefix
    return StepTutorial(
        type = Batch3Tutorials.WORD_PREFIX, emoji = "🌱", titleRes = R.string.cat_wordprefix_title,
        colors = listOf(Color(0xFF43A047), Color(0xFF2E7D32)),
        steps = listOf(
            StepTutorialStep(R.string.tut_wp_s1_title, R.string.tut_wp_s1_body, listOf(p.PREFIX, p.TYPED, p.WORD)) { PrefixWord(p.PREFIX, p.TYPED) },
            StepTutorialStep(R.string.tut_wp_s2_title, R.string.tut_wp_s2_body, listOf(p.WORD, p.wordScore, p.RARE_WORD, p.rareScore)) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    PrefixWord(p.PREFIX, p.WORD.drop(p.PREFIX.length), points = p.wordScore)
                    PrefixWord(p.PREFIX, p.RARE_WORD.drop(p.PREFIX.length), points = p.rareScore)
                }
            },
            StepTutorialStep(R.string.tut_wp_s3_title, R.string.tut_wp_s3_body, listOf(p.SECONDS) + p.TARGETS + p.bonuses) { Medals(p.TARGETS) },
            StepTutorialStep(
                R.string.tut_wp_s4_title, R.string.tut_wp_s4_body,
                listOf(WordPrefixScoring.DISCOVERY_BONUS, WordPrefixScoring.WRONG_PER_HEART, p.HEARTS)
            ) { Text("❤️".repeat(p.HEARTS), fontSize = 24.sp) },
        )
    )
}

@Composable
private fun PrefixWord(prefix: String, typed: String, points: Int? = null) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        prefix.forEach { LetterBox(it.toString(), Color(0xFF2E7D32), Color.White, size = 30.dp) }
        typed.forEach { LetterBox(it.toString(), Color.White, b3Ink, size = 30.dp, border = Color(0xFF2E7D32)) }
        if (points != null) Text("+$points", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = b3Ink, modifier = Modifier.padding(start = 8.dp))
    }
}

@Composable
private fun Medals(targets: List<Int>) {
    val colors = listOf(Color(0xFFCD7F32), Color(0xFFC0C0C0), Color(0xFFFFD700))
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        targets.forEachIndexed { i, t ->
            Box(Modifier.size(46.dp).background(colors[i], CircleShape), contentAlignment = Alignment.Center) {
                Text("$t", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = b3Ink)
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Riddles

internal fun riddlesTutorial(): StepTutorial {
    val r = Batch3Tutorials.Riddle
    return StepTutorial(
        type = RiddlePack.TYPE, emoji = "🧩", titleRes = R.string.cat_riddles_title,
        colors = listOf(Color(0xFF6C5CE7), Color(0xFF4834B8)),
        steps = listOf(
            StepTutorialStep(R.string.tut_rd_s1_title, R.string.tut_rd_s1_body) { RiddleCard(r.QUESTION) },
            StepTutorialStep(R.string.tut_rd_s2_title, R.string.tut_rd_s2_body, listOf(r.LOOSE_GUESS, r.ANSWER)) {
                RiddleCard(r.LOOSE_GUESS + "  ✓")
            },
            StepTutorialStep(R.string.tut_rd_s3_title, R.string.tut_rd_s3_body, listOf(r.HINTS, r.minStars)) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Stars(r.stars)
                    RiddleCard("1. " + r.FIRST_HINT)
                }
            },
            StepTutorialStep(
                R.string.tut_rd_s4_title, R.string.tut_rd_s4_body,
                listOf(r.perStar, r.mediumExtra, r.hardExtra, r.stars, r.score)
            ) { Stars(r.stars) },
        )
    )
}

@Composable
private fun RiddleCard(text: String) {
    Text(text, fontSize = 15.sp, lineHeight = 20.sp, color = b3Ink, textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(10.dp)).padding(12.dp))
}

@Composable
private fun Stars(n: Int) {
    Text("★".repeat(n) + "☆".repeat(RiddlePack.MAX_STARS - n), fontSize = 26.sp, color = Color(0xFFFFC83D))
}

// ---------------------------------------------------------------------------------------------- Sudoku

internal fun sudokuTutorial(): StepTutorial {
    val s = Batch3Tutorials.Sudoku
    val st = GridPlayState.MAX_LIVES
    return StepTutorial(
        type = GridGame.SUDOKU.key, emoji = GridGame.SUDOKU.emoji, titleRes = R.string.cat_sudoku_title,
        colors = listOf(Color(0xFF2193B0), Color(0xFF1B6F8A)),
        steps = listOf(
            StepTutorialStep(R.string.tut_sd_s1_title, R.string.tut_sd_s1_body, s.sizes) { SudokuBoard(s.PUZZLE, highlight = -1) },
            StepTutorialStep(R.string.tut_sd_s2_title, R.string.tut_sd_s2_body, s.ROW_HAS + listOf(s.COLUMN_HAS, s.sureDigit)) {
                SudokuBoard(s.PUZZLE.copyOf().also { it[s.SURE_CELL] = s.sureDigit }, highlight = s.SURE_CELL)
            },
            StepTutorialStep(R.string.tut_sd_s3_title, R.string.tut_sd_s3_body, listOf(st, GridPlayState.MAX_HINTS)) { SudokuBoard(s.SOLUTION, highlight = -1) },
            StepTutorialStep(
                R.string.tut_sd_s4_title, R.string.tut_sd_s4_body,
                s.bases + listOf(s.PAR_EASY, s.parBonus, s.doubleParBonus, s.mistakeCost, s.hintCost, s.SOLVED_IN, s.example)
            ),
        )
    )
}

@Composable
private fun SudokuBoard(values: IntArray, highlight: Int) {
    val s = Batch3Tutorials.Sudoku
    Column(Modifier.border(2.dp, b3Ink)) {
        for (r in 0 until s.N) Row {
            for (c in 0 until s.N) {
                val i = r * s.N + c
                val given = s.PUZZLE[i] != 0
                val bg = when {
                    i == highlight -> Color(0xFFFFE08A)
                    (r / 2 + c / 2) % 2 == 0 -> Color.White
                    else -> Color(0xFFEAF4F8)
                }
                Box(Modifier.size(38.dp).background(bg).border(0.5.dp, Color(0xFF99AABB)), contentAlignment = Alignment.Center) {
                    val v = values[i]
                    if (v != 0) Text("$v", fontSize = 18.sp, fontWeight = if (given) FontWeight.Bold else FontWeight.Normal,
                        color = if (given) b3Ink else Color(0xFF2B6CB0))
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Pixel Logic

internal fun pixelLogicTutorial(): StepTutorial {
    val p = Batch3Tutorials.Pixel
    val sizes = p.sizes
    return StepTutorial(
        type = SpatialPuzzles.PIXEL_LOGIC, emoji = "🖼️", titleRes = R.string.cat_pixellogic_title,
        colors = listOf(Color(0xFF7B5CD6), Color(0xFF5438A8)),
        steps = listOf(
            StepTutorialStep(R.string.tut_px_s1_title, R.string.tut_px_s1_body, sizes) { PixelBoard(filled = { false }) },
            StepTutorialStep(R.string.tut_px_s2_title, R.string.tut_px_s2_body, listOf(p.N, p.middleClue, p.middleNeeds)) {
                PixelBoard(filled = { i -> (i / p.N == p.FULL_ROW || i % p.N == p.MIDDLE_COLUMN) && p.SOLUTION[i] })
            },
            StepTutorialStep(R.string.tut_px_s3_title, R.string.tut_px_s3_body) { PixelBoard(filled = { p.SOLUTION[it] }, crosses = true) },
            StepTutorialStep(
                R.string.tut_px_s4_title, R.string.tut_px_s4_body,
                sizes.map { p.score(it, 0) } + listOf(p.score(sizes[0], 0) - p.score(sizes[0], 1), p.NO_HINT_STARS, p.score(sizes[0], 1))
            ),
        )
    )
}

@Composable
private fun PixelBoard(filled: (Int) -> Boolean, crosses: Boolean = false) {
    val p = Batch3Tutorials.Pixel
    val puzzle = p.puzzle
    val cell = 30.dp
    Row(verticalAlignment = Alignment.Bottom) {
        Column(horizontalAlignment = Alignment.End) {
            for (r in 0 until p.N) Box(Modifier.height(cell).padding(end = 6.dp), contentAlignment = Alignment.CenterEnd) {
                Text(puzzle.rowClues[r].joinToString(" "), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color.White)
            }
        }
        Column {
            Row {
                for (c in 0 until p.N) Box(Modifier.width(cell).padding(bottom = 4.dp), contentAlignment = Alignment.BottomCenter) {
                    Text(puzzle.colClues[c].joinToString("\n"), fontSize = 13.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold,
                        color = Color.White, textAlign = TextAlign.Center)
                }
            }
            Canvas(Modifier.size(cell * p.N)) {
                val w = size.width / p.N
                for (i in 0 until p.N * p.N) {
                    val x = (i % p.N) * w
                    val y = (i / p.N) * w
                    val on = filled(i)
                    drawRect(if (on) b3Ink else Color.White, Offset(x, y), Size(w, w))
                    drawRect(Color(0xFF8A84A8), Offset(x, y), Size(w, w), style = androidx.compose.ui.graphics.drawscope.Stroke(1f))
                    if (crosses && !on) {
                        val m = w * 0.3f
                        drawLine(Color(0xFF8A84A8), Offset(x + m, y + m), Offset(x + w - m, y + w - m), strokeWidth = w * 0.08f)
                        drawLine(Color(0xFF8A84A8), Offset(x + w - m, y + m), Offset(x + m, y + w - m), strokeWidth = w * 0.08f)
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------- Color Shape Match

internal fun colorMatchTutorial(): StepTutorial {
    val c = Batch3Tutorials.ColorMatch
    val e = c.easy
    val m = c.medium
    return StepTutorial(
        type = Batch3Tutorials.COLOR_MATCH, emoji = "🎨", titleRes = R.string.cat_colormatching_title,
        colors = listOf(Color(0xFFEF6C57), Color(0xFFC2453A)),
        steps = listOf(
            StepTutorialStep(R.string.tut_cm_s1_title, R.string.csm_tutorial_rule) { ColorCard("BLUE", Color.Red, Color.Blue) },
            StepTutorialStep(R.string.tut_cm_s2_title, R.string.csm_tutorial_yes) { ColorCard("BLUE", Color.Red, Color.Blue, answer = "YES") },
            StepTutorialStep(R.string.tut_cm_s3_title, R.string.csm_tutorial_no) { ColorCard("GREEN", Color.Red, Color.Red, answer = "NO") },
            StepTutorialStep(
                R.string.tut_cm_s4_title, R.string.tut_cm_s4_body,
                listOf(e.targetCount, e.timeLimit, e.livesAllowed, m.targetCount, m.timeLimit, m.livesAllowed, c.ANSWER_SECONDS, c.firstAnswerEasy)
            ) { Text("❤️".repeat(e.livesAllowed), fontSize = 24.sp) },
        )
    )
}

/** The colour words are English capitals on every locale, as in the game (COLOR_MATCH_COLORS). */
@Composable
private fun ColorCard(word: String, ink: Color, shape: Color, answer: String? = null) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(word, fontSize = 26.sp, fontWeight = FontWeight.Black, color = ink,
            modifier = Modifier.background(Color.White, RoundedCornerShape(8.dp)).padding(horizontal = 14.dp, vertical = 4.dp))
        Box(Modifier.size(64.dp).background(shape, CircleShape))
        if (answer != null) Text(answer, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Color.White,
            modifier = Modifier.background(if (answer == "YES") Color(0xFF2E7D32) else Color(0xFFB3261E), RoundedCornerShape(20.dp))
                .padding(horizontal = 18.dp, vertical = 4.dp))
    }
}
