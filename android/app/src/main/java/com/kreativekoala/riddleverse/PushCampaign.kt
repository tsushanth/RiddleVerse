package com.kreativekoala.riddleverse

/**
 * A push from a staged campaign: `data.type = "campaign"`, `data.campaign_id` (a short slug, the id the server logs sends under)
 * and `data.deep_link` (`daily` or `newest_game`). Pure: parsing is unit tested without Android.
 */
object PushCampaign {
    const val TYPE = "campaign"
    const val KEY_TYPE = "type"
    const val KEY_CAMPAIGN_ID = "campaign_id"
    const val KEY_DEEP_LINK = "deep_link"

    enum class Target { DAILY, NEWEST_GAME, HOME }

    data class Open(val campaignId: String?, val target: Target)

    /** Null when this is not a campaign push. An unknown or missing deep link opens Home; a campaign id that is not a short slug is dropped. */
    fun parse(type: String?, campaignId: String?, deepLink: String?): Open? {
        if (type != TYPE) return null
        val target = when (deepLink) {
            "daily" -> Target.DAILY
            "newest_game" -> Target.NEWEST_GAME
            else -> Target.HOME
        }
        return Open(PuzzleEventsClient.sanitizeChannel(campaignId), target)
    }

    /**
     * [parse], but only while the remote flag push_campaign is on ([flagOn] is asked only for a campaign push, so ordinary
     * launches and pushes never touch it). Null = treat this exactly like any push or launch that is not a campaign one.
     */
    fun accept(flagOn: () -> Boolean, type: String?, campaignId: String?, deepLink: String?): Open? =
        if (type == TYPE && flagOn()) parse(type, campaignId, deepLink) else null

    private val GAME_ID = Regex(""""id"\s*:\s*"([0-9a-fA-F-]{36})"""")

    /** The first game id in a `/api/game-creation/browse?sort=newest` answer, or null. Only a well-formed id is returned. */
    fun firstGameId(body: String?): String? = body?.let { GAME_ID.find(it)?.groupValues?.get(1) }
}
