package com.kreativekoala.riddleverse

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasText
import androidx.compose.ui.text.TextLayoutResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.annotation.Config

/** A long word on a narrow phone: the tile text stops at 10 sp and wraps, it is never drawn smaller. */
class LinkupTileTextScreenTest : LayoutMatrixBase() {
    // Wider than any tile. (Robolectric measures text with a fixed width per character, so a real long word would not overflow:
    // this one does, which is what drives the shrink-then-wrap path.)
    private val long = "W".repeat(200)
    private val json = LinkupPuzzle("t", listOf(
        LinkupGroup(1, "One", listOf(long, "B1", "B2", "B3")),
        LinkupGroup(2, "Two", listOf("C1", "C2", "C3", "C4")),
        LinkupGroup(3, "Three", listOf("D1", "D2", "D3", "D4")),
        LinkupGroup(4, "Four", listOf("E1", "E2", "E3", "E4")),
    )).toJson(1L, "Medium").toString()

    private fun layoutOf(word: String): TextLayoutResult {
        val node = compose.onAllNodes(hasText(word), useUnmergedTree = true).fetchSemanticsNodes().first()
        val out = mutableListOf<TextLayoutResult>()
        node.config[SemanticsActions.GetTextLayoutResult].action!!.invoke(out)
        return out.first()
    }

    @Test @Config(qualifiers = Devices.SMALL_PHONE) fun aWordWiderThanTheTileStopsAtTenSpAndWraps() {
        render { LinkupScreen(json, "1/1", {}, { _, _ -> }) }
        compose.waitForIdle()
        val l = layoutOf(long)
        assertEquals("size", 10f, l.layoutInput.style.fontSize.value, 0f)
        // Robolectric does not break lines, so what is checked is the layout it was asked for: wrapping on, up to three lines.
        assertTrue("softWrap", l.layoutInput.softWrap)
        assertEquals("maxLines", LinkupTileText.MAX_LINES_WHEN_WRAPPING, l.layoutInput.maxLines)
        assertEquals("the whole word is still drawn", long, l.layoutInput.text.text)
    }

    @Test @Config(qualifiers = Devices.TYPICAL_PHONE) fun aShortWordKeepsItsNormalSize() {
        render { LinkupScreen(json, "1/1", {}, { _, _ -> }) }
        compose.waitForIdle()
        assertEquals(15f, layoutOf("B1").layoutInput.style.fontSize.value, 0f)
        assertEquals(false, layoutOf("B1").layoutInput.softWrap)
        assertEquals(1, layoutOf("B1").layoutInput.maxLines)
    }
}
