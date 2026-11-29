package com.kreativekoala.riddleverse

/** What Google Play reports about an update, reduced to what the rules need. */
data class PlayUpdateInfo(
    val availableVersionCode: Int,
    val stalenessDays: Int?,
    val flexibleAllowed: Boolean,
    val immediateAllowed: Boolean,
    /** A flexible update has finished downloading and only waits for a restart. */
    val downloaded: Boolean,
    val inProgress: Boolean,
)

/** Thin seam over Play's AppUpdateManager so the controller is tested with a fake. */
interface UpdateClient {
    /** Null when Play has nothing to say (not installed from Play, no network, API error). */
    fun fetchInfo(onResult: (PlayUpdateInfo?) -> Unit)
    /** Opens Play's own update dialog. [onStarted] = false when it could not be opened. */
    fun start(info: PlayUpdateInfo, type: UpdateType, onStarted: (Boolean) -> Unit)
    fun completeFlexible()
}

sealed class CalmOutcome {
    data class Started(val type: UpdateType) : CalmOutcome()
    data class Skipped(val reason: SkipReason) : CalmOutcome()
    /** A downloaded update is waiting: the caller shows its restart offer. */
    object OfferRestart : CalmOutcome()
    object Failed : CalmOutcome()
}

/**
 * Orchestrates the prompt: remote flag, device-local bookkeeping, Play, and three aggregate events
 * (update_prompt_shown, update_accepted, update_completed; [emit] sends them, each once per install).
 * No Android types, so it is JVM-tested. Every call is safe to repeat.
 */
class InAppUpdateController(
    private val client: UpdateClient,
    private val gate: InAppUpdateGate,
    private val flags: () -> UpdateFlags,
    private val currentVersion: Int,
    private val clock: () -> Long,
    private val emit: (String) -> Unit,
) {
    @Volatile private var pendingVersion = 0

    companion object {
        const val EVENT_SHOWN = "update_prompt_shown"
        const val EVENT_ACCEPTED = "update_accepted"
        const val EVENT_COMPLETED = "update_completed"
    }

    /** Once per app start. Counts the open day and reports a completed update the first time the new build runs. */
    fun onAppStart() {
        gate.noteAppOpen()
        if (gate.takeCompleted(currentVersion)) emit(EVENT_COMPLETED)
    }

    /** The player is back on Home after a puzzle ended. Does nothing, and never calls Play, while the flag is off. */
    fun onCalmMoment(onOutcome: (CalmOutcome) -> Unit) {
        val f = flags()
        if (!f.enabled) return onOutcome(CalmOutcome.Skipped(SkipReason.FLAG_OFF))
        client.fetchInfo { info ->
            if (info == null) return@fetchInfo onOutcome(CalmOutcome.Failed)
            val now = clock()
            val version = info.availableVersionCode
            if (info.downloaded) {
                val r = gate.restartState(version)
                if (InAppUpdateRules.shouldOfferRestart(f, true, r.lastOfferMs, r.offers, now)) {
                    gate.recordRestartOffered(version)
                    onOutcome(CalmOutcome.OfferRestart)
                } else onOutcome(CalmOutcome.Skipped(if (r.offers >= InAppUpdateRules.MAX_RESTART_OFFERS) SkipReason.CAP else SkipReason.COOLDOWN))
                return@fetchInfo
            }
            val s = gate.snapshot(version)
            val decision = InAppUpdateRules.decide(UpdateInputs(
                flags = f, currentVersion = currentVersion, availableVersion = version, stalenessDays = info.stalenessDays,
                flexibleAllowed = info.flexibleAllowed, immediateAllowed = info.immediateAllowed, updateInProgress = info.inProgress,
                openDays = s.openDays, firstSeenMs = s.firstSeenMs, nowMs = now, lastPromptMs = s.lastPromptMs, promptsForAvailable = s.promptsForAvailable,
            ))
            when (decision) {
                is UpdateDecision.Skip -> onOutcome(CalmOutcome.Skipped(decision.reason))
                is UpdateDecision.Start -> {
                    gate.recordPrompt(version)
                    pendingVersion = version
                    client.start(info, decision.type) { ok ->
                        if (ok) { emit(EVENT_SHOWN); onOutcome(CalmOutcome.Started(decision.type)) } else onOutcome(CalmOutcome.Failed)
                    }
                }
            }
        }
    }

    /** Result of Play's dialog: the player tapped Update (true) or closed it (false). */
    fun onFlowResult(accepted: Boolean) {
        if (!accepted || pendingVersion <= 0) return
        gate.recordAccepted(pendingVersion)
        emit(EVENT_ACCEPTED)
    }

    fun restartNow() = client.completeFlexible()
}
