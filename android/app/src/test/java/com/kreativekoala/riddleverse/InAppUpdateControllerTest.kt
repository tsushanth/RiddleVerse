package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class InAppUpdateControllerTest {
    private val day = 24 * 3600 * 1000L
    private var now = 100 * day
    private class Mem : UpdateStore {
        val m = HashMap<String, String>()
        override fun get(key: String) = m[key]
        override fun put(key: String, value: String) { m[key] = value }
    }
    private class FakeClient(var info: PlayUpdateInfo?) : UpdateClient {
        var fetches = 0; var started = mutableListOf<UpdateType>(); var completed = 0; var startOk = true
        override fun fetchInfo(onResult: (PlayUpdateInfo?) -> Unit) { fetches++; onResult(info) }
        override fun start(info: PlayUpdateInfo, type: UpdateType, onStarted: (Boolean) -> Unit) { started += type; onStarted(startOk) }
        override fun completeFlexible() { completed++ }
    }
    private fun info(version: Int = 190, staleness: Int? = 5, downloaded: Boolean = false) =
        PlayUpdateInfo(version, staleness, flexibleAllowed = true, immediateAllowed = true, downloaded = downloaded, inProgress = false)

    private val events = mutableListOf<String>()
    private val store = Mem()
    private var flags = UpdateFlags(enabled = true)
    private fun controller(client: UpdateClient, current: Int = 188) =
        InAppUpdateController(client, InAppUpdateGate(store, { now }, { 0L }), { flags }, current, { now }, { events += it })

    /** Two separate days and well over 24 hours on this build, like a returning player. */
    private fun returningPlayer(c: InAppUpdateController) { c.onAppStart(); now += 2 * day; c.onAppStart(); now += 1 * day }

    private fun run(c: InAppUpdateController): CalmOutcome { var out: CalmOutcome? = null; c.onCalmMoment { out = it }; return out!! }

    @Test fun flagOffNeverTouchesPlay() {
        flags = UpdateFlags()
        val client = FakeClient(info())
        val c = controller(client); returningPlayer(c)
        assertEquals(CalmOutcome.Skipped(SkipReason.FLAG_OFF), run(c))
        assertEquals(0, client.fetches)
        assertTrue(events.isEmpty())
    }

    @Test fun firstLaunchNeverStartsTheFlow() {
        val client = FakeClient(info())
        val c = controller(client); c.onAppStart()
        assertEquals(CalmOutcome.Skipped(SkipReason.TOO_NEW), run(c))
        assertTrue(client.started.isEmpty())
    }

    @Test fun qualifyingPlayerSeesOneFlowAndOneShownEvent() {
        val client = FakeClient(info())
        val c = controller(client); returningPlayer(c)
        assertEquals(CalmOutcome.Started(UpdateType.FLEXIBLE), run(c))
        assertEquals(listOf(UpdateType.FLEXIBLE), client.started)
        assertEquals(listOf("update_prompt_shown"), events)
        // Straight after, and for the next 7 days, nothing more.
        assertEquals(CalmOutcome.Skipped(SkipReason.COOLDOWN), run(c))
        now += 6 * day
        assertEquals(CalmOutcome.Skipped(SkipReason.COOLDOWN), run(c))
        assertEquals(1, client.started.size)
    }

    @Test fun cooldownIsRecordedBeforePlayIsAskedSoACrashCannotLoop() {
        val client = FakeClient(info())
        client.startOk = false
        val c = controller(client); returningPlayer(c)
        assertEquals(CalmOutcome.Failed, run(c))
        assertTrue(events.isEmpty())                       // not shown, so not counted as shown
        assertEquals(CalmOutcome.Skipped(SkipReason.COOLDOWN), run(c))
    }

    @Test fun acceptedThenCompletedAfterTheNewBuildRuns() {
        val client = FakeClient(info())
        val c = controller(client); returningPlayer(c); run(c)
        c.onFlowResult(accepted = true)
        assertEquals(listOf("update_prompt_shown", "update_accepted"), events)
        // The app restarts as the new build.
        val updated = controller(client, current = 190)
        updated.onAppStart()
        assertEquals(listOf("update_prompt_shown", "update_accepted", "update_completed"), events)
        updated.onAppStart()
        assertEquals(3, events.size)
    }

    @Test fun declinedPromptReportsNothingMoreAndWaitsSevenDays() {
        val client = FakeClient(info())
        val c = controller(client); returningPlayer(c); run(c)
        c.onFlowResult(accepted = false)
        assertEquals(listOf("update_prompt_shown"), events)
        now += 7 * day
        assertEquals(CalmOutcome.Started(UpdateType.FLEXIBLE), run(c))
    }

    @Test fun downloadedUpdateOffersRestartInsteadOfAnotherPrompt() {
        val client = FakeClient(info(downloaded = true))
        val c = controller(client); returningPlayer(c)
        assertEquals(CalmOutcome.OfferRestart, run(c))
        assertTrue(client.started.isEmpty())
        assertEquals(CalmOutcome.Skipped(SkipReason.COOLDOWN), run(c)) // not offered again within a day
        c.restartNow()
        assertEquals(1, client.completed)
    }

    @Test fun noPlayInfoIsAQuietFailure() {
        val client = FakeClient(null)
        val c = controller(client); returningPlayer(c)
        assertEquals(CalmOutcome.Failed, run(c))
        assertTrue(events.isEmpty())
    }

    @Test fun criticalFlagStartsTheImmediateFlow() {
        flags = UpdateFlags(enabled = true, criticalMinVersion = 190)
        val client = FakeClient(info(staleness = 0))
        val c = controller(client); returningPlayer(c)
        assertEquals(CalmOutcome.Started(UpdateType.IMMEDIATE), run(c))
    }
}
