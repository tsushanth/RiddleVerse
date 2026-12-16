package com.kreativekoala.riddleverse

import com.kreativekoala.riddleverse.ui.breaksMidWord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

/** The Categories title must not split a word, and the English filter chip names the language in the app language. */
class TitleAndFilterTextTest {

    @Test fun detectsABreakInsideAWord() {
        // "Quiz-Kategorie|n" and "Tietovisaluoka|t", as on the German and Finnish screenshots.
        assertTrue(breaksMidWord("Quiz-Kategorien", listOf(14)))
        assertTrue(breaksMidWord("Tietovisaluokat", listOf(14)))
    }

    @Test fun breaksAtSpacesAndHyphensAreFine() {
        assertFalse(breaksMidWord("Mga Kategorya ng Quiz", listOf(14)))  // after "Kategorya "
        assertFalse(breaksMidWord("Quiz-Kategorien", listOf(5)))         // after "Quiz-"
        assertFalse(breaksMidWord("Quiz Categories", emptyList()))       // one line
    }

    @Test fun ignoresOffsetsOutsideTheText() {
        assertFalse(breaksMidWord("Quiz", listOf(0, 4, 9)))
    }

    @Test fun englishIsNamedInTheAppLanguage() {
        assertEquals("Englisch", CatalogText.languageDisplayName("en", Locale.GERMAN))
        assertEquals("Englanti", CatalogText.languageDisplayName("en", Locale.forLanguageTag("fi")))
        assertEquals("英語", CatalogText.languageDisplayName("en", Locale.JAPANESE))
        assertEquals("Английский", CatalogText.languageDisplayName("en", Locale.forLanguageTag("ru")))
        assertEquals("English", CatalogText.languageDisplayName("en", Locale.ENGLISH))
    }

    @Test fun languageNamesAreCapitalisedForALabel() {
        // French and Spanish write language names in lower case; a chip label starts with a capital.
        assertEquals("Anglais", CatalogText.languageDisplayName("en", Locale.FRENCH))
        assertEquals("Inglés", CatalogText.languageDisplayName("en", Locale.forLanguageTag("es")))
    }

    @Test fun unknownLanguageFallsBackToTheTag() {
        assertEquals("zz", CatalogText.languageDisplayName("zz", Locale.GERMAN).lowercase(Locale.ROOT))
    }
}
