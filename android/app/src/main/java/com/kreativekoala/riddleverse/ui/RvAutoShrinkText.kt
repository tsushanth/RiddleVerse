package com.kreativekoala.riddleverse.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp

/** Pure rule: next font size to try when text of [current]sp does not fit, or null once [min] is reached. */
fun nextShrinkSize(current: Float, min: Float, factor: Float = 0.9f): Float? =
    if (current <= min + 0.01f) null else maxOf(min, current * factor)

/**
 * Pure rule: true when a line of [text] ends inside a word, i.e. the line break falls between two letters or digits
 * (German "Quiz-Kategorie|n", Finnish "Tietovisaluoka|t"). [lineEnds] are the exclusive end offsets of every line
 * but the last. A break after a space or a hyphen is a normal word break.
 */
fun breaksMidWord(text: String, lineEnds: List<Int>): Boolean = lineEnds.any { end ->
    end in 1 until text.length && text[end - 1].isLetterOrDigit() && text[end].isLetterOrDigit()
}

/**
 * Text that wraps to at most [maxLines] lines and, if it still overflows or a long word has to be split across
 * lines, shrinks in 10% steps down to [minSize] (never below it). At [minSize] a word that still does not fit is
 * hyphenated in the text's language (Hyphens.Auto) and, past [maxLines], ellipsised. For titles that must show
 * every word on a 320dp phone, including long German and Finnish compounds.
 */
@Composable
fun AutoShrinkText(
    text: String,
    maxSize: TextUnit,
    minSize: TextUnit,
    modifier: Modifier = Modifier,
    maxLines: Int = 2,
    color: Color = Color.Unspecified,
    fontWeight: FontWeight? = null,
    textAlign: TextAlign? = null,
) {
    var size by remember(text, maxSize) { mutableStateOf(maxSize.value) }
    Text(
        text = text,
        modifier = modifier.fillMaxWidth(),
        fontSize = size.sp,
        lineHeight = (size * 1.15f).sp,
        maxLines = maxLines,
        softWrap = true,
        overflow = TextOverflow.Ellipsis,
        color = color,
        fontWeight = fontWeight,
        textAlign = textAlign,
        style = TextStyle(hyphens = Hyphens.Auto, lineBreak = LineBreak.Heading),
        onTextLayout = { r ->
            val split = r.lineCount > 1 && breaksMidWord(text, (0 until r.lineCount - 1).map { r.getLineEnd(it) })
            if (r.hasVisualOverflow || split) nextShrinkSize(size, minSize.value)?.let { size = it }
        }
    )
}
