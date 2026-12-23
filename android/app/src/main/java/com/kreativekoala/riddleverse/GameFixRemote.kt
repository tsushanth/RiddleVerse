package com.kreativekoala.riddleverse

import android.content.Context
import java.security.MessageDigest

/**
 * Remote switch for the game-fix flags ([GameFixFlags]). No request, thread or timer of its own: [Supporter.refresh] already
 * downloads app-flags.json (at most every 12 hours) and hands the body to [applyFlagsBody], the same way the
 * winnable-first-impressions percent arrives.
 *
 * Each flag has a percent in app-flags.json, `<flag key>_percent` (for example `result_telemetry_percent`): 0..100, the share
 * of installs that get it. An install is in the share when a hash of its anonymous install id and the flag key falls under the
 * percent, so the same install always lands in the same place and raising the percent only ever adds installs. Each flag
 * hashes on its own, so the groups of two flags are independent.
 *
 * A value is stored only when it differs from the default (off): an install that is not in a share, and a file that says 0 or
 * says nothing, write nothing, and the `game_fix_flags` file is not even created. A switch is stored as `remote_<flag key>`
 * = true; [PrefsFlagStore] reads it next to the plain `<flag key>`, so a value set by hand with adb is never touched here.
 * A failed fetch (null body) changes nothing. A change reaches the screens the next time they read the flag (the next launch
 * for result_telemetry, the next game screen for the others). An install whose id does not exist yet is left alone until a
 * later fetch, except for 100 (everyone) and 0 (nobody).
 *
 * Server side, the group of an install can be worked out from its install id, see docs/metrics.md.
 */
object GameFixRemote {
    const val REMOTE_PREFIX = "remote_"
    private const val SALT = "game_fix_v1"
    /** The install id is kept by PuzzleEvents in this file under this key. Read here without creating it. */
    private const val EVENTS_PREFS = "puzzle_events"
    private const val INSTALL_ID_KEY = "install_id"

    fun percentKey(flag: GameFixFlags.Flag): String = flag.key + "_percent"
    fun remoteKey(flag: GameFixFlags.Flag): String = REMOTE_PREFIX + flag.key

    /** The percent the file gives [flag] (0..100), or null when the file has no usable number for it. */
    fun parsePercent(body: String?, flag: GameFixFlags.Flag): Int? {
        val src = body ?: return null
        val m = Regex("\"" + Regex.escape(percentKey(flag)) + "\"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)\\s*[,}]").find(src) ?: return null
        val n = m.groupValues[1].toDoubleOrNull() ?: return null
        return n.toInt().coerceIn(0, 100)
    }

    /** 0..99, uniform, stable for an install id and a flag. */
    fun bucket(installId: String, flag: GameFixFlags.Flag): Int {
        val d = MessageDigest.getInstance("SHA-256").digest("$SALT:${flag.key}:$installId".toByteArray(Charsets.UTF_8))
        val n = ((d[0].toLong() and 0xff) shl 24) or ((d[1].toLong() and 0xff) shl 16) or ((d[2].toLong() and 0xff) shl 8) or (d[3].toLong() and 0xff)
        return (n % 100).toInt()
    }

    sealed class Change {
        abstract val key: String
        data class Set(override val key: String) : Change()
        data class Clear(override val key: String) : Change()
    }

    /**
     * What to write after a fetch ([body] null = the fetch failed). [isStored] says whether a `remote_` key is in the file now.
     * Empty when nothing needs to change, which is always the case while every flag is at 0 and nothing was ever stored.
     */
    fun plan(body: String?, installId: String?, isStored: (String) -> Boolean): List<Change> {
        if (body == null) return emptyList()
        val out = ArrayList<Change>()
        for (flag in GameFixFlags.Flag.values()) {
            val p = parsePercent(body, flag)
            val want: Boolean? = when {
                p == null || p <= 0 -> false
                p >= 100 -> true
                installId == null -> null
                else -> bucket(installId, flag) < p
            }
            val key = remoteKey(flag)
            val stored = isStored(key)
            when {
                want == null -> {}
                want && !stored -> out.add(Change.Set(key))
                !want && stored -> out.add(Change.Clear(key))
            }
        }
        return out
    }

    /** Called by the code that already downloads app-flags.json, on its background thread. Never throws. */
    fun applyFlagsBody(c: Context, body: String?) {
        try {
            if (body == null) return
            val app = c.applicationContext
            val prefs = app.getSharedPreferences(PrefsFlagStore.FILE, Context.MODE_PRIVATE)
            val changes = plan(body, installIdOrNull(app)) { prefs.contains(it) }
            if (changes.isEmpty()) return
            val e = prefs.edit()
            for (ch in changes) when (ch) {
                is Change.Set -> e.putBoolean(ch.key, true)
                is Change.Clear -> e.remove(ch.key)
            }
            e.apply()
        } catch (_: Throwable) { }
    }

    private fun installIdOrNull(c: Context): String? = try {
        c.getSharedPreferences(EVENTS_PREFS, Context.MODE_PRIVATE).getString(INSTALL_ID_KEY, null)?.takeIf { it.isNotEmpty() }
    } catch (_: Throwable) { null }
}
