package com.kreativekoala.riddleverse

import android.content.Context
import okhttp3.Request
import kotlin.random.Random

// --- content packs --- Android side: the remote flag, the asset files, and the Puzzle objects. Everything here is optional content:
// any failure returns null and the caller serves the normal puzzle, so a bad pack file or a dead flag endpoint can never break a game.
//
// OFF by default. The flag is "content_packs" in https://puzzleverseai.com/app-flags.json (web/frontend/public/app-flags.json),
// read the same way as the supporter flag: cached, refreshed at most every 12 hours, a failed fetch keeps the last known value.
// While it is OFF this object only reads one boolean, and WordPuzzleRegistry.createPuzzle behaves exactly as before.
//
// What it does when ON, for a puzzle the player chose (never a seeded daily puzzle):
//  - Riddles: the unseen riddle of the app language's packs first (starter ten, then the newest weekly pack), the normal bank after.
//  - Word Ladder, Easy: the four starter ladders, then the newest weekly ladder pack, the normal generator after.
// Plan, schedule, measurement and rollout: docs/content-packs.md.

object ContentPacks {
    const val FLAG_NAME = "content_packs"
    private const val FLAG_URL = "https://puzzleverseai.com/app-flags.json"
    private const val PREFS = "content_packs_v1"
    private const val K_FLAG = "flag_on"
    private const val K_FLAG_AT = "flag_at"
    private const val K_FIRST_SEEN_DAY = "first_seen_day"
    private const val FLAG_TTL_MS = 12 * 3600 * 1000L
    /** Pack id for riddles served from the original bank while the flag is ON, so they can be compared with the pack riddles. */
    const val LEGACY_RIDDLE_PACK = "riddles_v1"
    private const val RIDDLE_HINT = "Type your answer. Hints are free but take away a star."
    private const val LADDER_HINT = "Change one letter at a time to reach the target word"

    @Volatile private var refreshing = false
    @Volatile private var cache: Pair<PackManifest, List<LoadedPack>>? = null

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** The cached flag. Starts a background refresh when it is older than 12 hours; never blocks and never throws. */
    fun enabled(c: Context): Boolean = try {
        val p = prefs(c)
        if (System.currentTimeMillis() - p.getLong(K_FLAG_AT, 0L) > FLAG_TTL_MS) refreshAsync(c)
        p.getBoolean(K_FLAG, false)
    } catch (_: Throwable) { false }

    private fun refreshAsync(c: Context) {
        if (refreshing) return
        refreshing = true
        val app = c.applicationContext
        Thread({
            try {
                val body = try {
                    HttpClientProvider.client.newCall(Request.Builder().url(FLAG_URL).build()).execute().use { if (it.isSuccessful) it.body?.string() else null }
                } catch (_: Throwable) { null }
                val p = prefs(app)
                // A failed fetch keeps the last known value; the timestamp still moves so a dead endpoint is not hammered.
                if (body != null) p.edit().putBoolean(K_FLAG, ContentPackFormat.parseFlag(body)).apply()
                p.edit().putLong(K_FLAG_AT, System.currentTimeMillis()).apply()
            } catch (_: Throwable) { } finally { refreshing = false }
        }, "content-packs-flag").apply { isDaemon = true }.start()
    }

    private fun load(c: Context): Pair<PackManifest, List<LoadedPack>> = cache ?: synchronized(this) {
        cache ?: run {
            val assets = c.applicationContext.assets
            val manifest = ContentPackFormat.parseManifest(assets.open("packs/manifest.json").use { it.bufferedReader().readText() })
            val packs = manifest.packs.mapNotNull { e ->
                try { ContentPackFormat.parsePack(e, assets.open(e.file).use { it.bufferedReader().readText() }) } catch (_: Throwable) { null }
            }
            (manifest to packs).also { cache = it }
        }
    }

    /** Packs unlocked today: week 0 at launch, one more week each seven days. */
    internal fun availablePacks(c: Context, nowMs: Long = System.currentTimeMillis()): List<LoadedPack> {
        val (manifest, packs) = load(c)
        val p = prefs(c)
        val today = PackSchedule.today(nowMs)
        var first = p.getLong(K_FIRST_SEEN_DAY, -1L)
        if (first < 0) { first = today; p.edit().putLong(K_FIRST_SEEN_DAY, today).apply() }
        val open = PackSchedule.available(manifest, PackSchedule.launchDay(manifest.launchDate, first), today).map { it.id }.toSet()
        return packs.filter { it.entry.id in open }
    }

    private class PrefsStore(c: Context) : RiddleStore {
        private val p = prefs(c)
        override fun getString(key: String): String? = p.getString(key, null)
        override fun putString(key: String, value: String) { p.edit().putString(key, value).apply() }
    }

    /** A puzzle from a content pack for this play, or null (flag OFF, nothing left, or any error): the caller then builds the normal puzzle. */
    fun serve(type: String, difficulty: String, context: Context): Puzzle? {
        return try {
            if (!enabled(context)) return null
            when {
                type == RiddlePack.TYPE -> serveRiddle(difficulty, context)
                type == WordPuzzleRegistry.WORD_LADDER && difficulty.equals("easy", ignoreCase = true) -> serveLadder(context)
                else -> null
            }
        } catch (_: Throwable) { null }
    }

    private fun serveRiddle(difficulty: String, context: Context): Puzzle {
        val tier = RiddleTier.fromDifficulty(difficulty)
        val lang = ContentLanguage.current()
        val riddle = ContentPackPicker(PrefsStore(context), availablePacks(context)).nextRiddle(tier, lang)
        if (riddle == null) {
            // Nothing new for this language and tier: the original bank, tagged so its results can be compared with the packs'.
            return RiddlePack.createPuzzle(difficulty, context, Random.nextLong()).also { ContentPackTelemetry.tag(it.puzzleId, LEGACY_RIDDLE_PACK) }
        }
        val puzzle = Puzzle(
            puzzleId = "${RiddlePack.TYPE}_${riddle.id}_${System.currentTimeMillis()}",
            puzzleType = RiddlePack.TYPE,
            question = riddle.toJson().toString(),
            answer = "generated",
            hint = RIDDLE_HINT,
            difficulty = riddle.tier.label,
            options = emptyList()
        )
        ContentPackFormat.telemetryId(riddle, lang)?.let { ContentPackTelemetry.tag(puzzle.puzzleId, it) }
        return puzzle
    }

    private fun serveLadder(context: Context): Puzzle? {
        val packs = availablePacks(context)
        val ladder = ContentPackPicker(PrefsStore(context), packs).nextLadder() ?: return null
        val pack = packs.first { p -> p.ladders.any { it.id == ladder.id } }
        val puzzle = Puzzle(
            puzzleId = "${WordPuzzleRegistry.WORD_LADDER}_${ladder.id}_${System.currentTimeMillis()}",
            puzzleType = WordPuzzleRegistry.WORD_LADDER,
            question = ladder.toJson().toString(),
            answer = "generated",
            hint = LADDER_HINT,
            difficulty = "Easy",
            options = emptyList()
        )
        ContentPackTelemetry.tag(puzzle.puzzleId, if (ladder.starter) "starter10_en" else pack.entry.id)
        return puzzle
    }

    // ---- for the Home surface (the Home layer binds this; nothing here draws UI) ----

    /** What a "What's new" card or an "Easy starter" row needs, or null while the flag is OFF or nothing is left. Cheap: a few preference reads. */
    fun promo(context: Context): ContentPackPromo? = try {
        if (!enabled(context)) null else ContentPackPromo.next(PrefsStore(context), availablePacks(context), ContentLanguage.current())
    } catch (_: Throwable) { null }
}
