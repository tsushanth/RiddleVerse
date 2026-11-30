package com.kreativekoala.riddleverse

import android.app.Activity
import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

/**
 * The two remote switches of the staged-push-campaign client, read from the static `app-flags.json`
 * (https://puzzleverseai.com/app-flags.json). Anything unexpected means OFF.
 *
 * - [campaign] (`"push_campaign": true`): the whole client side of staged pushes. Off = the app behaves as it did before this
 *   change: the token registration is exactly the old one (no install id, no notification state, no 12 hour refresh), a push
 *   with `type = campaign` is shown like any other generic push, a tap on it is not read, and no push_received or push_opened
 *   event is made. PushCampaignOffTest pins this.
 * - [installId] (`"push_campaign_install_id": true`, only counts while [campaign] is on): also send the anonymous analytics
 *   install id together with the push token. The server stores it in the same row as the player's email address, which is what
 *   lets a campaign send be joined to opens and sessions (and the hold-out compared), and also lets anyone with database access
 *   join one email address to that install's anonymous events. That is a privacy decision for the owner, so it has its own
 *   switch that stays off until the decision and the wording on the privacy page exist. See docs/push-campaign-android.md.
 *
 * The flag file is NOT fetched here: [Supporter.refresh] already downloads that same file (at most every 12 hours) and hands the
 * body to [applyFlagsBody]. No request, thread, timer or timestamp of its own. A failed fetch (null body) keeps the last value.
 * While both are off nothing is written: the "push_campaign_v1" preferences file is never even created.
 */
data class PushCampaignFlags(val campaign: Boolean = false, val installId: Boolean = false) {
    companion object {
        const val KEY_CAMPAIGN = "push_campaign"
        const val KEY_INSTALL_ID = "push_campaign_install_id"

        /** Only the JSON value `true` switches anything on; a string "true", 1, null, a missing key or broken JSON is off. */
        fun parse(json: String?): PushCampaignFlags = try {
            if (json == null) PushCampaignFlags() else {
                val o = JSONObject(json)
                val on = o.opt(KEY_CAMPAIGN) == true
                PushCampaignFlags(campaign = on, installId = on && o.opt(KEY_INSTALL_ID) == true)
            }
        } catch (_: Throwable) { PushCampaignFlags() }
    }
}

object PushCampaignFlag {
    private const val PREFS = "push_campaign_v1"
    private const val K_CAMPAIGN = "campaign"
    private const val K_INSTALL_ID = "install_id"

    /** The value as last read from disk or applied; null until the first read. A read never creates the file. */
    @Volatile private var mem: PushCampaignFlags? = null

    internal fun resetForTest() { mem = null }

    private fun prefs(c: Context): SharedPreferences = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun fromDisk(c: Context): PushCampaignFlags {
        val p = prefs(c)
        val on = p.getBoolean(K_CAMPAIGN, false)
        return PushCampaignFlags(campaign = on, installId = on && p.getBoolean(K_INSTALL_ID, false))
    }

    /** The current switches. Memory after the first call; the first call reads one small preferences file. Never throws. */
    fun flags(c: Context): PushCampaignFlags = mem ?: try {
        fromDisk(c).also { mem = it }
    } catch (_: Throwable) { PushCampaignFlags() }

    fun isOn(c: Context): Boolean = flags(c).campaign

    /**
     * Called with the body of app-flags.json by the code that already downloads it ([Supporter.refresh]). A null body (failed
     * fetch) keeps the last value. Writes only when the answer differs from what is stored, so with the file saying nothing
     * about push (the case today) nothing is written. Turning the flag off again removes what was stored. Never throws.
     */
    fun applyFlagsBody(c: Context, body: String?) {
        try {
            if (body == null) return
            val next = PushCampaignFlags.parse(body)
            if (next == flags(c)) return
            val p = prefs(c)
            if (!next.campaign) p.edit().clear().apply()
            else p.edit().putBoolean(K_CAMPAIGN, true).putBoolean(K_INSTALL_ID, next.installId).apply()
            mem = next
        } catch (_: Throwable) { }
    }

    /** Home came to the front. With the flag off this is a memory read and nothing else. */
    fun onHomeStart(activity: Activity) {
        try {
            if (!isOn(activity)) return
            PushRegistration.registerIfNewAccount(activity)
        } catch (_: Throwable) { }
    }
}
