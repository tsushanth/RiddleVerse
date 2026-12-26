package com.kreativekoala.riddleverse.lifecycle

import com.kreativekoala.usersignal.Answer
import com.kreativekoala.usersignal.AnswerResult
import com.kreativekoala.usersignal.DeviceInfo
import com.kreativekoala.usersignal.FormFamily
import com.kreativekoala.usersignal.Origin
import com.kreativekoala.usersignal.Payload
import com.kreativekoala.usersignal.PromptContext
import com.kreativekoala.usersignal.PromptResult
import com.kreativekoala.usersignal.SignalStores
import com.kreativekoala.usersignal.Transport
import com.kreativekoala.usersignal.TransportResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RiddleVerseSignalsTest {
    private class Capture : Transport {
        val sent = mutableListOf<Map<String, Any?>>()
        override val enabled = true
        override fun send(payload: Payload): TransportResult { sent += payload.toWire(); return TransportResult.Success }
    }

    private fun engine(t: Transport) = RiddleVerseSignals.create(SignalStores.inMemory(), t, DeviceInfo("201.0-debug", 34, "de-DE"))

    private fun answers(t: Capture) = t.sent.filter { it["type"] == "answer" }

    @Test fun configIsValid() {
        assertTrue(RiddleVerseSignals.config().errors.toString(), RiddleVerseSignals.config().errors.isEmpty())
    }

    @Test fun cancelSurveyAnswerHasTheSharedShapeAndNoId() {
        val t = Capture()
        val e = engine(t)
        for (id in RiddleVerseSignals.CANCEL_OPTIONS.keys) {
            val (chip, ctx) = RiddleVerseSignals.cancelAnswer(id, "release")
            val r = e.requestPrompt(RiddleVerseSignals.TRIGGER_CANCEL_SURVEY, Origin.USER_REQUESTED, FormFamily.EXIT, PromptContext(ctx = ctx))
            assertTrue(r is PromptResult.Granted)
            assertTrue((r as PromptResult.Granted).handle.answer(Answer(chips = listOf(chip))) is AnswerResult.Ok)
            e.flush()
        }
        val a = answers(t)
        // The kit allows one answer per form per day on the phone; the first one is sent.
        assertTrue(a.isNotEmpty())
        val w = a.first()
        assertEquals("riddleverse", w["app"])
        assertEquals("exit", w["form"])
        assertEquals("cancel_survey", w["trigger"])
        assertEquals(listOf("cancel_survey_too_expensive"), w["answer"])
        assertEquals(mapOf("build" to "release", "title" to "Too expensive"), w["ctx"])
        assertEquals("201.0-debug", w["app_version"])
        assertEquals("de", w["locale"])
        assertNull(w["sig_id"])
        assertFalse(w.containsKey("note"))
    }

    @Test fun unknownRevenueCatOptionIsKeptAsOther() {
        val (chip, ctx) = RiddleVerseSignals.cancelAnswer("cancel_survey_new_reason", "debug")
        assertEquals("other", chip)
        assertEquals(mapOf("build" to "debug", "rc_option" to "cancel_survey_new_reason"), ctx)
        val t = Capture()
        val e = engine(t)
        val r = e.requestPrompt(RiddleVerseSignals.TRIGGER_CANCEL_SURVEY, Origin.USER_REQUESTED, FormFamily.EXIT, PromptContext(ctx = ctx))
        assertTrue((r as PromptResult.Granted).handle.answer(Answer(chips = listOf(chip))) is AnswerResult.Ok)
        e.flush()
        assertEquals(listOf("other"), answers(t).single()["answer"])
    }

    @Test fun returnFormAcceptsEveryOption() {
        for (id in RiddleVerseSignals.RETURN_OPTIONS) {
            val t = Capture()
            val e = engine(t)
            val r = e.requestPrompt(RiddleVerseSignals.TRIGGER_RETURN, Origin.USER_ACTION, FormFamily.RETURN, PromptContext(ctx = mapOf("build" to "release")))
            assertTrue((r as PromptResult.Granted).handle.answer(Answer(chips = listOf(id))) is AnswerResult.Ok)
            e.flush()
            val w = answers(t).single()
            assertEquals("return", w["form"])
            assertEquals("return_after_inactivity", w["trigger"])
            assertEquals(listOf(id), w["answer"])
        }
    }

    private fun settingsCtx() = mapOf("build" to "release", RiddleVerseSignals.CTX_SOURCE to RiddleVerseSignals.TRIGGER_SETTINGS)

    @Test fun settingsQuestionSendsEveryOptionWithItsNote() {
        for (id in RiddleVerseSignals.SETTINGS_OPTIONS) {
            val t = Capture()
            val e = engine(t)
            val r = e.requestPrompt(RiddleVerseSignals.TRIGGER_SETTINGS, Origin.USER_REQUESTED, FormFamily.EXIT, PromptContext(ctx = settingsCtx()))
            assertTrue((r as PromptResult.Granted).handle.answer(Answer(chips = listOf(id), note = "more levels please")) is AnswerResult.Ok)
            e.flush()
            val w = answers(t).single()
            assertEquals("exit", w["form"])
            assertEquals("settings_row", w["trigger"])
            assertEquals(listOf(id), w["answer"])
            assertEquals("more levels please", w["note"])
            assertEquals(settingsCtx(), w["ctx"])
            assertNull(w["sig_id"])
        }
    }

    @Test fun onlyTheSettingsQuestionKeepsFreeText() {
        val t = Capture()
        val e = engine(t)
        val r = e.requestPrompt(RiddleVerseSignals.TRIGGER_RETURN, Origin.USER_ACTION, FormFamily.RETURN, PromptContext(ctx = mapOf("build" to "release")))
        val res = (r as PromptResult.Granted).handle.answer(Answer(chips = listOf("busy"), note = "typed text"))
        assertTrue(res is AnswerResult.Ok)
        assertTrue((res as AnswerResult.Ok).dropped.contains("note"))
        e.flush()
        assertFalse(answers(t).single().containsKey("note"))
    }

    @Test fun settingsQuestionIsCountedOpenedAndDismissed() {
        val t = Capture()
        val e = engine(t)
        val r = e.requestPrompt(RiddleVerseSignals.TRIGGER_SETTINGS, Origin.USER_REQUESTED, FormFamily.EXIT, PromptContext(ctx = settingsCtx()))
        (r as PromptResult.Granted).handle.dismiss()
        e.flush()
        val counters = t.sent.filter { it["type"] == "event" }.map { it["trigger"] to it["event"] }.toSet()
        assertEquals(setOf("settings_row" to "shown", "settings_row" to "dismissed"), counters)
        assertTrue(answers(t).isEmpty())
    }

    @Test fun settingsQuestionCanBeOpenedAgainAfterAnAnswer() {
        val e = engine(Capture())
        repeat(2) {
            val r = e.requestPrompt(RiddleVerseSignals.TRIGGER_SETTINGS, Origin.USER_REQUESTED, FormFamily.EXIT, PromptContext(ctx = settingsCtx()))
            assertTrue(r is PromptResult.Granted)
            (r as PromptResult.Granted).handle.dismiss()
        }
    }

    @Test fun everySettingsOptionHasALabel() {
        assertEquals(RiddleVerseSignals.SETTINGS_OPTIONS, SETTINGS_LABELS.keys.toList())
    }

    @Test fun sessionGapCountsDays() {
        var stored = -1L
        val g = SessionGap({ stored }, { stored = it })
        val day = 86_400_000L
        assertNull(g.onColdStart(100 * day))
        assertEquals(0L, g.onColdStart(100 * day + 5_000))
        assertEquals(14L, g.onColdStart(114 * day + 1))
        assertEquals(0L, g.onColdStart(110 * day)) // clock set back: never negative
    }
}
