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
