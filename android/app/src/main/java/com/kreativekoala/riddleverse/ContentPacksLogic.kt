package com.kreativekoala.riddleverse

import org.json.JSONArray
import org.json.JSONObject
import kotlin.random.Random

// --- content packs --- pure logic (no Android classes): the pack files, the weekly unlock schedule, what to serve next, and the
// telemetry tag. The Android side (flag, assets, Puzzle objects) is ContentPacks.kt. Pack files are built from scripts/content_packs/src
// by scripts/content_packs/build_packs.py and checked by scripts/content_packs/validate_packs.py and ContentPackAssetsTest.

/** Puzzle type keys the packs serve (the same strings as RiddlePack.TYPE and WordPuzzleRegistry.WORD_LADDER; kept here so this file has no Android dependency). */
const val TYPE_RIDDLES = "riddles"
const val TYPE_LADDER = "wordladder"

data class PackEntry(val id: String, val file: String, val lang: String, val kind: String, val weeksAfterLaunch: Int)

/** [launchDate] is "YYYY-MM-DD" once the owner fixes the release day in assets/packs/manifest.json, null until then (then each install counts from the day it first saw the packs). */
data class PackManifest(val launchDate: String?, val packs: List<PackEntry>)

/** A word-ladder puzzle in a pack. Same fields the Word Ladder screen reads. */
data class LadderItem(val id: String, val start: String, val target: String, val par: Int, val length: Int, val solution: List<String>, val starter: Boolean) {
    fun toJson(): JSONObject = WordLadderPuzzle(start, target, par, length, solution).toJson(0L, "Easy")
}

data class LoadedPack(val entry: PackEntry, val riddles: List<Riddle>, val ladders: List<LadderItem>)

object ContentPackFormat {
    /** The remote flag in app-flags.json. Anything unexpected means OFF. */
    fun parseFlag(json: String?): Boolean = try { json != null && JSONObject(json).opt("content_packs") == true } catch (_: Throwable) { false }

    fun parseManifest(json: String): PackManifest = try {
        val o = JSONObject(json)
        val arr = o.optJSONArray("packs") ?: JSONArray()
        val packs = (0 until arr.length()).mapNotNull { i ->
            try {
                val e = arr.getJSONObject(i)
                PackEntry(e.getString("id"), e.getString("file"), e.getString("lang"), e.getString("kind"), e.getInt("weeksAfterLaunch"))
            } catch (_: Exception) { null }
        }
        PackManifest(if (o.isNull("launchDate")) null else o.optString("launchDate").ifEmpty { null }, packs)
    } catch (_: Exception) { PackManifest(null, emptyList()) }

    /** Entries that fail to parse are skipped (an optional pack must never break the game). */
    fun parsePack(entry: PackEntry, json: String): LoadedPack {
        val o = JSONObject(json)
        val profile = MatchProfile.fromJson(o.optJSONObject("match"))
        val ra = o.optJSONArray("riddles") ?: JSONArray()
        val riddles = (0 until ra.length()).mapNotNull { i ->
            try {
                val r = Riddle.fromJson(ra.getJSONObject(i))
                r.copy(profile = profile, packId = entry.id)
            } catch (_: Exception) { null }
        }
        val la = o.optJSONArray("ladders") ?: JSONArray()
        val ladders = (0 until la.length()).mapNotNull { i ->
            try {
                val l = la.getJSONObject(i)
                val sol = l.getJSONArray("solution").let { a -> (0 until a.length()).map { a.getString(it) } }
                LadderItem(l.getString("id"), l.getString("start"), l.getString("target"), l.getInt("par"), l.getInt("length"), sol, l.optBoolean("starter", false))
            } catch (_: Exception) { null }
        }
        return LoadedPack(entry, riddles, ladders)
    }

    /** Pack id sent with puzzle events: the ten starter riddles of a language count as one set per language, everything else is its pack. */
    fun telemetryId(riddle: Riddle, language: String): String? =
        if (riddle.starter) "starter10_$language" else riddle.packId
}

object PackSchedule {
    const val DAY_MS = 24 * 3600 * 1000L

    fun epochDay(iso: String): Long = java.time.LocalDate.parse(iso).toEpochDay()

    fun today(nowMs: Long = System.currentTimeMillis()): Long = Math.floorDiv(nowMs, DAY_MS)

    fun launchDay(manifestLaunchDate: String?, firstSeenDay: Long): Long =
        manifestLaunchDate?.let { try { epochDay(it) } catch (_: Exception) { null } } ?: firstSeenDay

    fun isAvailable(entry: PackEntry, launchDay: Long, today: Long): Boolean = today >= launchDay + 7L * entry.weeksAfterLaunch

    fun available(m: PackManifest, launchDay: Long, today: Long): List<PackEntry> = m.packs.filter { isAvailable(it, launchDay, today) }
}

/**
 * What to serve next from the available packs. Starter items first (in id order), then the newest pack that still has an unseen item
 * of the wanted kind. Returns null when nothing is left, and the caller then falls back to the normal generator or bank, so a
 * player never gets a worse game than before. Served ids are kept in [store] so a riddle or ladder is never served twice.
 */
class ContentPackPicker(private val store: RiddleStore, private val packs: List<LoadedPack>) {
    private fun seen(key: String): Set<String> = store.getString(key).orEmpty().split(',').filter { it.isNotEmpty() }.toSet()
    private fun mark(key: String, id: String) = store.putString(key, (seen(key) + id).joinToString(","))

    @Synchronized
    fun nextRiddle(tier: RiddleTier, language: String, random: Random = Random.Default): Riddle? {
        val seen = seen(SEEN_RIDDLES)
        val pool = packs.filter { it.entry.lang == language }.flatMap { p -> p.riddles.map { p.entry.weeksAfterLaunch to it } }.filter { it.second.id !in seen }
        val pick = (if (tier == RiddleTier.EASY) pool.map { it.second }.filter { it.starter && it.tier == RiddleTier.EASY }.minByOrNull { it.id } else null)
            ?: newest(pool.filter { it.second.tier == tier }, random)
            ?: return null
        mark(SEEN_RIDDLES, pick.id)
        return pick
    }

    @Synchronized
    fun nextLadder(random: Random = Random.Default): LadderItem? {
        val seen = seen(SEEN_LADDERS)
        val pool = packs.flatMap { p -> p.ladders.map { p.entry.weeksAfterLaunch to it } }.filter { it.second.id !in seen }
        val pick = pool.map { it.second }.filter { it.starter }.minByOrNull { it.id } ?: newest(pool, random) ?: return null
        mark(SEEN_LADDERS, pick.id)
        return pick
    }

    private fun <T> newest(items: List<Pair<Int, T>>, random: Random): T? {
        if (items.isEmpty()) return null
        val week = items.maxOf { it.first }
        return items.filter { it.first == week }.map { it.second }.random(random)
    }

    companion object {
        const val SEEN_RIDDLES = "cp_seen_riddles"
        const val SEEN_LADDERS = "cp_seen_ladders"
    }
}

/** What to promote on Home. [startType] and [startDifficulty] are the puzzle to open when it is tapped (the normal create-puzzle path serves the pack item). */
data class ContentPackPromo(val packId: String, val kind: String, val itemsLeft: Int, val startType: String, val startDifficulty: String) {
    companion object {
        /** The starter set while any of its items is unseen, otherwise the newest unlocked pack that still has an unseen item for this language. */
        fun next(store: RiddleStore, packs: List<LoadedPack>, language: String): ContentPackPromo? {
            val seenR = store.getString(ContentPackPicker.SEEN_RIDDLES).orEmpty().split(',').filter { it.isNotEmpty() }.toSet()
            val seenL = store.getString(ContentPackPicker.SEEN_LADDERS).orEmpty().split(',').filter { it.isNotEmpty() }.toSet()
            fun riddlesLeft(p: LoadedPack, starterOnly: Boolean) =
                if (p.entry.lang != language) 0 else p.riddles.count { it.id !in seenR && (!starterOnly || it.starter) }
            fun laddersLeft(p: LoadedPack, starterOnly: Boolean) = p.ladders.count { it.id !in seenL && (!starterOnly || it.starter) }
            val starterRiddles = packs.sumOf { riddlesLeft(it, true) }
            val starterLadders = packs.sumOf { laddersLeft(it, true) }
            if (starterRiddles + starterLadders > 0) {
                return ContentPackPromo("starter10_$language", "starter", starterRiddles + starterLadders, if (starterRiddles > 0) TYPE_RIDDLES else TYPE_LADDER, "Easy")
            }
            val pack = packs.sortedByDescending { it.entry.weeksAfterLaunch }.firstOrNull { riddlesLeft(it, false) + laddersLeft(it, false) > 0 } ?: return null
            val r = riddlesLeft(pack, false)
            return ContentPackPromo(pack.entry.id, pack.entry.kind, r + laddersLeft(pack, false), if (r > 0) TYPE_RIDDLES else TYPE_LADDER, "Easy")
        }
    }
}

/**
 * Remembers which content pack a puzzle came from, by puzzle id, so PuzzleEvents can add content_pack_id to start, complete, fail and
 * abandon without any change to the game screens. In memory only and bounded (a puzzle is in flight for minutes, not days).
 */
object ContentPackTelemetry {
    private const val MAX = 100
    private val tags = object : LinkedHashMap<String, String>(16, 0.75f, false) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean = size > MAX
    }

    @Synchronized fun tag(puzzleId: String, packId: String) { tags[puzzleId] = packId }
    @Synchronized fun packFor(puzzleId: String?): String? = if (puzzleId == null) null else tags[puzzleId]
    @Synchronized fun size(): Int = tags.size
    @Synchronized fun clear() = tags.clear()
}
