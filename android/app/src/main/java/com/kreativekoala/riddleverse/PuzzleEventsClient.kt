package com.kreativekoala.riddleverse

import java.util.UUID

/** One puzzle telemetry event. All free text is sanitized in [PuzzleEventsClient.enqueue]. */
data class PuzzleEvent(
    val type: String,
    val puzzleType: String,
    val difficulty: String? = null,
    val sessionId: String,
    val durationMs: Long? = null,
    val score: Int? = null,
    val moves: Int? = null,
    val hintsUsed: Int? = null,
    val mistakes: Int? = null,
    val errorMessage: String? = null,
    val ts: Long,
    /** Only for type "funnel": one of [PuzzleEventsClient.FUNNEL_STEPS]. */
    val funnelStep: String? = null,
    /** Only for type "app_open": whole local days since install. */
    val daysSinceInstall: Int? = null,
    /** Only for [PuzzleEventsClient.CHANNEL_TYPES] and [PuzzleEventsClient.TUTORIAL_TYPES]: a short label such as telegram,
     *  whatsapp, other, banner, result; for tutorials where it opened (start, daily, in_game, help) or how it closed (done, skip). */
    val channel: String? = null,
    /** Puzzle-scoped events only: true when the puzzle is the shared daily puzzle. Null = not stated. */
    val isDaily: Boolean? = null
)

/**
 * Pure, JVM-testable batching client for POST /api/puzzle-events.
 * The HTTP call, token lookup and clock are injected. Holds events in memory only.
 * Never throws out of its public methods.
 */
class PuzzleEventsClient(
    private val installId: String,
    private val appVersion: String,
    /** POST [body] (with optional bearer token); return the HTTP status. May throw on network errors. */
    private val send: (body: String, token: String?) -> Int,
    private val tokenProvider: () -> String? = { null },
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val enabled: () -> Boolean = { true },
    private val testLab: Boolean = false,
    /** Top-level device facts (RatingKit DeviceTags: device_model, sdk_int, installer, ..., robot_suspect); the server ignores
     *  unknown top-level keys until it stores them. Values are String, Number, Boolean or null. */
    private val device: () -> Map<String, Any?> = { emptyMap() }
) {
    companion object {
        const val MAX_QUEUE = 200
        const val MAX_BATCH = 50
        const val FLUSH_AT = 20
        const val BASE_BACKOFF_MS = 15_000L
        const val MAX_BACKOFF_MS = 15 * 60_000L
        const val MAX_ERROR_CHARS = 300
        /** Sharing and Telegram-promo events. share_sent needs a real puzzle type; deeplink_open may use "app"; telegram_cta is always "app". */
        val CHANNEL_TYPES = setOf("share_sent", "deeplink_open", "telegram_cta")
        /** Fixed reason codes a "complete" event may carry in errorMessage (no free text). */
        val FINISH_REASONS = setOf(TrailCompletionNote.REASON_UNCOVERED)
        /** Color Shape Matching (210): "ink_trap_N" = N wrong answers that followed the ink colour, on complete or fail. */
        private val INK_TRAP_REASON = Regex("^ink_trap_[1-9][0-9]?$")
        fun isFinishReason(r: String?): Boolean = r != null && (r in FINISH_REASONS || INK_TRAP_REASON.matches(r))
        /** A tutorial or rules screen opened / closed (Android 210). They carry a puzzle type, channel and isDaily. */
        val TUTORIAL_TYPES = setOf("tutorial_shown", "tutorial_dismissed", "ai_solve_video_opened") // channel = source / how closed / entry
        private val TYPES = setOf("start", "complete", "fail", "abandon", "hint", "undo", "error", "funnel", "app_open", "daily_solved") + CHANNEL_TYPES + TUTORIAL_TYPES
        private val CHANNEL = Regex("^[a-z0-9_]{1,24}$")
        fun sanitizeChannel(raw: String?): String? = raw?.trim()?.lowercase()?.takeIf { CHANNEL.matches(it) }
        /** Install-funnel event types. They carry the fixed puzzle type [APP_PUZZLE_TYPE] (puzzle_type is NOT NULL server side). */
        const val APP_PUZZLE_TYPE = "app"
        const val MAX_DAYS_SINCE_INSTALL = 3650
        /** New-install funnel. Players who updated into the build (legacy installs) never report these. */
        val INSTALL_STEPS = setOf(
            "first_open", "welcome_shown", "auth_started", "auth_done", "guest_started",
            "onboarding_done", "home_shown", "first_puzzle_started", "first_puzzle_completed"
        )
        /** Retention steps, once per install each. Legacy installs DO report these (that is the dormant base we want to win back). */
        val RETENTION_STEPS = setOf(
            "daily_completed", "streak_3", "streak_7", "reminder_enabled",
            "notif_permission_granted", "notif_permission_denied", "welcome_back_shown",
            // Optional supporter offer (flag OFF until the owner creates the product).
            "supporter_offer_shown", "supporter_purchased",
            // Optional Play in-app update prompt (flag OFF by default).
            "update_prompt_shown", "update_accepted", "update_completed"
        )
        val FUNNEL_STEPS = INSTALL_STEPS + RETENTION_STEPS
        /** Anonymous event types that carry days_since_install: one `app_open` per local day, one `daily_solved` per solved daily (score = streak length). */
        private fun isFunnelType(t: String) = t == "funnel" || t == "app_open" || t == "daily_solved"
        private fun carriesDays(t: String) = t == "app_open" || t == "daily_solved"
        private val PUZZLE_TYPE = Regex("^[a-z0-9_]{1,40}$")
        private val DIFFICULTIES = setOf("easy", "medium", "hard")
        private val EMAIL = Regex("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}")
        private val URL = Regex("https?://\\S+")

        fun sanitizePuzzleType(raw: String?): String? {
            val t = raw?.trim()?.lowercase() ?: return null
            return if (PUZZLE_TYPE.matches(t)) t else null
        }

        fun sanitizeDifficulty(raw: String?): String? = raw?.trim()?.lowercase()?.takeIf { it in DIFFICULTIES }

        fun sanitizeError(raw: String?): String? {
            if (raw == null) return null
            val s = raw.replace(EMAIL, "<email>").replace(URL, "<url>")
                .map { if (it.isISOControl()) ' ' else it }.joinToString("")
                .trim().take(MAX_ERROR_CHARS)
            return s.ifEmpty { null }
        }

        fun backoffMs(failures: Int): Long {
            if (failures <= 0) return 0
            val shift = (failures - 1).coerceAtMost(20)
            return (BASE_BACKOFF_MS shl shift).coerceAtMost(MAX_BACKOFF_MS)
        }

        fun newId(): String = UUID.randomUUID().toString()

        private fun esc(s: String): String {
            val sb = StringBuilder(s.length + 2)
            for (c in s) when {
                c == '"' -> sb.append("\\\"")
                c == '\\' -> sb.append("\\\\")
                c == '\n' -> sb.append("\\n")
                c == '\r' -> sb.append("\\r")
                c == '\t' -> sb.append("\\t")
                c.code < 0x20 -> sb.append(String.format("\\u%04x", c.code))
                else -> sb.append(c)
            }
            return sb.toString()
        }
    }

    private val lock = Any()
    private val queue = ArrayDeque<PuzzleEvent>()
    private var failures = 0
    private var nextAttemptAt = 0L

    val size: Int get() = synchronized(lock) { queue.size }
    val consecutiveFailures: Int get() = synchronized(lock) { failures }

    /** Returns true when the queue has reached [FLUSH_AT] and the caller should flush now. */
    fun enqueue(event: PuzzleEvent): Boolean = try {
        if (!enabled()) false else {
            val type = event.type
            val funnel = isFunnelType(type)
            val channelType = type in CHANNEL_TYPES
            val tutorialType = type in TUTORIAL_TYPES
            val pt = when {
                funnel || type == "telegram_cta" -> APP_PUZZLE_TYPE
                // share_sent must name a real puzzle: "app" is reserved for install-level events (the server rejects it too).
                type == "share_sent" -> sanitizePuzzleType(event.puzzleType)?.takeIf { it != APP_PUZZLE_TYPE }
                else -> sanitizePuzzleType(event.puzzleType)
            }
            val step = if (type == "funnel") event.funnelStep?.takeIf { it in FUNNEL_STEPS } else null
            val days = if (carriesDays(type)) event.daysSinceInstall?.takeIf { it in 0..MAX_DAYS_SINCE_INSTALL } else null
            if (type !in TYPES || pt == null || (type == "funnel" && step == null) || (carriesDays(type) && days == null)) false else {
                val clean = event.copy(
                    funnelStep = step, daysSinceInstall = days,
                    puzzleType = pt,
                    difficulty = sanitizeDifficulty(event.difficulty),
                    durationMs = event.durationMs?.coerceAtLeast(0),
                    score = event.score?.coerceAtLeast(0),
                    moves = event.moves?.coerceAtLeast(0),
                    hintsUsed = event.hintsUsed?.coerceAtLeast(0),
                    mistakes = event.mistakes?.coerceAtLeast(0),
                    // free text only on "error"; a "complete" or "fail" may carry one of the fixed reason codes, nothing else
                    errorMessage = when (type) {
                        "error" -> sanitizeError(event.errorMessage)
                        "complete", "fail" -> event.errorMessage?.takeIf { isFinishReason(it) }
                        else -> null
                    },
                    channel = if (channelType || tutorialType) sanitizeChannel(event.channel) else null,
                    isDaily = if (channelType) null else event.isDaily
                ).let {
                    if (funnel) it.copy(
                        isDaily = null, difficulty = null, moves = null, hintsUsed = null, mistakes = null, durationMs = null,
                        // daily_solved keeps its streak length in `score`; every other funnel event carries no score.
                        score = if (type == "daily_solved") it.score else null
                    ) else it
                }
                synchronized(lock) {
                    queue.addLast(clean)
                    while (queue.size > MAX_QUEUE) queue.removeFirst()
                    queue.size >= FLUSH_AT
                }
            }
        }
    } catch (_: Throwable) { false }

    fun buildBody(events: List<PuzzleEvent>): String {
        val sb = StringBuilder()
        sb.append("{\"installId\":\"").append(esc(installId)).append("\",\"platform\":\"android\",\"appVersion\":\"")
            .append(esc(appVersion)).append('"')
        if (testLab) sb.append(",\"testLab\":true")
        val dev = try { device() } catch (_: Throwable) { emptyMap() }
        for ((k, v) in dev) {
            if (!Regex("^[a-z_]{1,32}$").matches(k)) continue
            sb.append(",\"").append(k).append("\":")
            when (v) {
                null -> sb.append("null")
                is Boolean, is Int, is Long -> sb.append(v.toString())
                else -> sb.append('"').append(esc(v.toString())).append('"')
            }
        }
        sb.append(",\"events\":[")
        events.forEachIndexed { i, e ->
            if (i > 0) sb.append(',')
            sb.append("{\"type\":\"").append(esc(e.type)).append("\",\"puzzleType\":\"").append(esc(e.puzzleType)).append('"')
            e.difficulty?.let { sb.append(",\"difficulty\":\"").append(esc(it)).append('"') }
            sb.append(",\"sessionId\":\"").append(esc(e.sessionId)).append('"')
            e.durationMs?.let { sb.append(",\"durationMs\":").append(it) }
            e.score?.let { sb.append(",\"score\":").append(it) }
            e.moves?.let { sb.append(",\"moves\":").append(it) }
            e.hintsUsed?.let { sb.append(",\"hintsUsed\":").append(it) }
            e.mistakes?.let { sb.append(",\"mistakes\":").append(it) }
            e.errorMessage?.let { sb.append(",\"errorMessage\":\"").append(esc(it)).append('"') }
            e.funnelStep?.let { sb.append(",\"funnelStep\":\"").append(esc(it)).append('"') }
            e.daysSinceInstall?.let { sb.append(",\"daysSinceInstall\":").append(it) }
            e.channel?.let { sb.append(",\"channel\":\"").append(esc(it)).append('"') }
            e.isDaily?.let { sb.append(",\"isDaily\":").append(it) }
            sb.append(",\"ts\":").append(e.ts).append('}')
        }
        return sb.append("]}").toString()
    }

    /**
     * Sends queued events in batches of up to [MAX_BATCH]. Call from a background thread.
     * On failure the batch is put back (bounded) and exponential backoff applies; no inline retries.
     * Returns the number of events accepted by the server.
     */
    fun flush(force: Boolean = false): Int {
        var accepted = 0
        try {
            if (!enabled()) { synchronized(lock) { queue.clear() }; return 0 }
            while (true) {
                val batch: List<PuzzleEvent> = synchronized(lock) {
                    if (queue.isEmpty() || (!force && clock() < nextAttemptAt)) emptyList()
                    else List(minOf(MAX_BATCH, queue.size)) { queue.removeFirst() }
                }
                if (batch.isEmpty()) break
                val status = try {
                    val token = try { tokenProvider() } catch (_: Throwable) { null }
                    send(buildBody(batch), token)
                } catch (_: Throwable) { -1 }
                synchronized(lock) {
                    when {
                        status in 200..299 -> { failures = 0; nextAttemptAt = 0; accepted += batch.size }
                        // 4xx other than 429/404/408: the payload itself is rejected; drop it so we never loop.
                        status in 400..499 && status != 429 && status != 404 && status != 408 -> { }
                        else -> {
                            failures++
                            nextAttemptAt = clock() + backoffMs(failures)
                            batch.asReversed().forEach { queue.addFirst(it) }
                            while (queue.size > MAX_QUEUE) queue.removeFirst()
                        }
                    }
                }
                if (status !in 200..299) break
            }
        } catch (_: Throwable) { }
        return accepted
    }
}

/** Tracks per-puzzle sessions so start/complete/abandon pair up and abandon fires at most once. */
class PuzzleSessionTracker(private val clock: () -> Long = { System.currentTimeMillis() }) {
    private class Session(val id: String, val startedAt: Long, val type: String, val difficulty: String?)
    private val active = HashMap<String, Session>()
    /** Results already reported for a screen that is still open: no second result, no new start after a rotation. */
    private val ended = HashSet<String>()

    @Synchronized
    fun start(key: String, puzzleType: String, difficulty: String?): PuzzleEvent? {
        if (active.containsKey(key) || key in ended) return null
        if (active.size > 50) active.clear()
        val s = Session(PuzzleEventsClient.newId(), clock(), puzzleType, difficulty)
        active[key] = s
        return PuzzleEvent("start", puzzleType, difficulty, s.id, ts = s.startedAt)
    }

    @Synchronized
    fun finish(
        key: String, puzzleType: String, difficulty: String?, success: Boolean, score: Int?,
        mistakes: Int? = null, reason: String? = null
    ): PuzzleEvent? {
        if (ended.size > 50) ended.clear()
        if (!ended.add(key)) return null
        val s = active.remove(key)
        val now = clock()
        return PuzzleEvent(
            if (success) "complete" else "fail", puzzleType, difficulty,
            s?.id ?: PuzzleEventsClient.newId(),
            durationMs = s?.let { now - it.startedAt }, score = score, mistakes = mistakes, errorMessage = reason, ts = now
        )
    }

    /** The screen was left. Returns an abandon event if the puzzle is still active, else null. */
    @Synchronized
    fun abandon(key: String): PuzzleEvent? {
        ended.remove(key)
        val s = active.remove(key) ?: return null
        val now = clock()
        return PuzzleEvent("abandon", s.type, s.difficulty, s.id, durationMs = now - s.startedAt, ts = now)
    }

    @Synchronized
    fun sessionIdOf(key: String): String? = active[key]?.id
}
