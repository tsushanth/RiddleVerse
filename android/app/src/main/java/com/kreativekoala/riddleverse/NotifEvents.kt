package com.kreativekoala.riddleverse

import android.content.Context
import android.content.Intent
import android.os.Bundle
import com.google.firebase.analytics.FirebaseAnalytics

/**
 * Notification measurement (owner 2026-12-25): notif_shown when a notification is posted, notif_opened when it is tapped, and
 * notif_permission {result: granted|denied, source} for each Android 13+ permission answer. Event names and short labels only,
 * never notification text or puzzle content. Sent to Firebase Analytics (GA4); a tap also counts as deeplink_open
 * (channel = "<kind>") in /api/puzzle-events, which the server already accepts.
 */
object NotifEvents {
    const val EXTRA_KIND = "rv_notif_kind"
    const val KIND_DAILY_REMINDER = "daily_reminder"

    /** Labels sent with the events: short [a-z0-9_] words only. */
    internal fun cleanLabel(raw: String?): String? = raw?.takeIf { Regex("^[a-z0-9_]{1,24}$").matches(it) }

    fun shown(c: Context, kind: String) = log(c, "notif_shown", "kind" to kind)

    /** Call once from the activity a notification opens (savedInstanceState == null); a no-op for any other launch. */
    fun openedFrom(c: Context, intent: Intent?) {
        val kind = cleanLabel(intent?.getStringExtra(EXTRA_KIND)) ?: return
        intent?.removeExtra(EXTRA_KIND)
        log(c, "notif_opened", "kind" to kind)
        try { PuzzleEvents.deepLinkOpen("daily", kind) } catch (_: Throwable) { }
    }

    fun permission(c: Context, granted: Boolean, source: String) =
        log(c, "notif_permission", "result" to if (granted) "granted" else "denied", "source" to source)

    private fun log(c: Context, name: String, vararg params: Pair<String, String>) {
        try {
            val b = Bundle()
            params.forEach { (k, v) -> cleanLabel(v)?.let { b.putString(k, it) } }
            FirebaseAnalytics.getInstance(c.applicationContext).logEvent(name, b)
        } catch (_: Throwable) { }
    }
}
