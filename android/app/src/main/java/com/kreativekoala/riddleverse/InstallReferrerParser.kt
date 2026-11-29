package com.kreativekoala.riddleverse

import java.net.URLDecoder

/**
 * Parses the Google Play install referrer of a share link (the "Get the app" button on the shared-game page puts
 * utm_source=rv_share&utm_medium=<channel>&utm_campaign=custom_game&utm_content=<game id> in the Play URL's referrer).
 * Pure JVM code so it is unit tested. Mirrors parseInstallReferrer in web/backend/services/sharePage.js: keep the two in step.
 */
object InstallReferrerParser {
    const val SOURCE = "rv_share"
    private val CHANNEL = Regex("^[a-z0-9_]{1,24}$")
    private val GAME_ID = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    private const val MAX_LENGTH = 1024

    data class ShareReferrer(val channel: String, val gameId: String?)

    /** A [ShareReferrer] for our own share links, null for ads, organic installs and anything malformed. */
    fun parse(raw: String?): ShareReferrer? {
        if (raw.isNullOrEmpty() || raw.length > MAX_LENGTH) return null
        var s: String = raw
        if (!s.contains('=') && s.contains("%3D", ignoreCase = true)) s = decode(s) ?: return null
        val params = HashMap<String, String>()
        for (pair in s.split('&')) {
            val i = pair.indexOf('=')
            if (i <= 0) continue
            val key = decode(pair.substring(0, i)) ?: continue
            if (key !in params) params[key] = decode(pair.substring(i + 1)) ?: ""
        }
        if (params["utm_source"] != SOURCE) return null
        val medium = params["utm_medium"].orEmpty().lowercase()
        val content = params["utm_content"].orEmpty()
        return ShareReferrer(
            channel = if (CHANNEL.matches(medium)) medium else "other",
            gameId = content.takeIf { GAME_ID.matches(it) },
        )
    }

    private fun decode(v: String): String? = try { URLDecoder.decode(v, "UTF-8") } catch (_: Throwable) { null }
}
