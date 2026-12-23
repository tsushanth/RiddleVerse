package com.kreativekoala.riddleverse

import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

/** How a tutorial closed: read to the end, skipped, backed out of, or the type has none. */
enum class TutorialEnd { DONE, SKIP, BACK, NONE }

/**
 * The tutorial of any game type, as the start screen shows it on first launch and from its "?" (moved here from
 * StartPuzzleScreen in Android 210 so the game screen can show the same tutorial on every other entry path and from its
 * in-play "?"; see [PuzzleHelpGate]). [onFinish] is called once with how it closed.
 */
@Composable
fun PuzzleTutorial(type: String, onFinish: (TutorialEnd) -> Unit) {
    val context = LocalContext.current
    when (TutorialRegistry.dispatchKey(type)) {
        // Step-by-step tutorials with a worked example (tutorials/StepTutorial.kt); before the group cards below.
        in StepTutorialKeys.VERSIONS.keys -> {
            val done = { onFinish(TutorialEnd.DONE) }
            val tutorial = remember(type) { stepTutorialFor(type) }
            if (tutorial != null) StepTutorialScreen(tutorial, onComplete = done, onSkip = done) else done()
        }
        // --- word puzzles (feat/puzzles-word) ---
        in WordPuzzleRegistry.TYPES -> {
            WordPuzzleTutorialScreen(
                type = type,
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) }
            )
        }

        "imagepuzzle", "image puzzle", "\uD83D\uDDBC\uFE0F image puzzle" -> {
            ImagePuzzleTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_image), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }


        "crypto" -> {
            CryptoPuzzleTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_crypto), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "wordsnake" -> {
            WordSnakePuzzleTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_wordsnake), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "mathestimation" -> {
            MathEstimationTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_generic), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "division" -> {
            DivisionTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_division), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "conversion" -> {
            ConversionTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_conversion), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "discounts" -> {
            DiscountPriceTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_discount), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "memorysquares" -> {
            MemorySquaresTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_memorysquares), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "synonyms" -> {
            SynonymGroupingTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_synonym), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "antonyms", "antonymballoon" -> {
            AntonymBalloonTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_antonym), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "crossword" -> {
            CrosswordPuzzleTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_crossword), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "pinballdeflector" -> {
            PinballDeflectorTutorialScreen(
                onTutorialComplete = {
                    onFinish(TutorialEnd.DONE)
                    Toast.makeText(context, context.getString(R.string.done_tutorial_completed_pinball), Toast.LENGTH_SHORT).show()
                },
                onTutorialSkipped = {
                    onFinish(TutorialEnd.SKIP)
                },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // ============ SIMPLE TUTORIALS ============

        // Wave 1: Number Sum, Symbol Swipe, Word Search, Averages
        "numbersum" -> {
            NumberSumTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "symbolswipe" -> {
            SymbolSwipeTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "wordsearch" -> {
            WordSearchTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "averages" -> {
            AveragesTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // --- classic puzzles (feat/puzzles-classic) ---
        in ClassicPuzzles.types -> {
            ClassicTutorialScreen(
                type = type,
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) }
            )
        }

        // Wave 2: Symmetry, Color Text Matching, Number Sequence, Percentage
        // --- grid puzzles (feat/puzzles-grid) ---
        "sudoku", "binarygrid", "cagemath", "signgrid" -> {
            GridTutorialScreen(
                type = type,
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) }
            )
        }
        "symmetry" -> {
            SymmetryTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "colortextmatching" -> {
            ColorTextMatchingTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "numbersequence" -> {
            NumberSequenceTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "percentage" -> {
            PercentageTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // Wave 3: Math puzzles
        "purchasing" -> {
            PurchasingTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "subtraction" -> {
            SubtractionTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "mathcomparison" -> {
            MathComparisonTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "mathexpression" -> {
            MathExpressionTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "mathcrossword" -> {
            MathCrosswordTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "tipbubble" -> {
            TipBubbleTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // Wave 3: Memory puzzles
        "memorystory" -> {
            MemoryStoryTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "memorysequencing" -> {
            MemorySequencingTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "memoryretention" -> {
            MemoryRetentionTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "memoryprevioussingle" -> {
            MemoryPreviousSingleTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "memorypreviouspair" -> {
            MemoryPreviousPairTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "triangledotmemory" -> {
            TriangleDotMemoryTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // Wave 3: Word/Language puzzles
        "swipeword" -> {
            SwipeWordTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "jumbleinput" -> {
            JumbleInputTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "wordprefix" -> {
            WordPrefixTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "letterset" -> {
            LetterSetTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "sentencetransitions" -> {
            SentenceTransitionsTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // Wave 3: Matching/Pattern puzzles
        "colorshapematching" -> {
            ColorShapeMatchingTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "imagematch" -> {
            ImageMatchTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "match" -> {
            MatchScreenTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // Wave 3: Visual/Image puzzles
        "imagevortex" -> {
            ImageVortexTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "imagequestion" -> {
            ImageQuestionTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "finddifferences" -> {
            FindDifferencesTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "findobject" -> {
            FindObjectTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "waldopuzzle" -> {
            WaldoPuzzleTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "uniqueobject" -> {
            UniqueObjectTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "progressivereveal" -> {
            ProgressiveRevealTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "realorai" -> {
            RealOrAiTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // --- spatial puzzles (feat/puzzles-spatial) ---
        in SpatialPuzzles.TYPES -> {
            SpatialTutorialScreen(
                type = type,
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) }
            )
        }

        // Wave 3: Logic/Other puzzles
        "flowpuzzle" -> {
            FlowPuzzleTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "contextswitch" -> {
            ContextSwitchTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "dualcard" -> {
            DualCardTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "multimatchmusic" -> {
            MultiMatchMusicTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "geographycity" -> {
            GeographyCityTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "geographycountry" -> {
            GeographyCountryTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        // Basic puzzle types
        "qa" -> {
            QATutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }
        "multiplechoice" -> {
            MultipleChoiceTutorialScreen(
                onTutorialComplete = { onFinish(TutorialEnd.DONE) },
                onTutorialSkipped = { onFinish(TutorialEnd.SKIP) },
                onBack = { onFinish(TutorialEnd.BACK) }
            )
        }

        else -> {
            // No tutorial available for this type, mark as seen to avoid showing again
            SideEffect { onFinish(TutorialEnd.NONE) }
        }
    }
}
