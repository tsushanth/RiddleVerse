package com.kreativekoala.riddleverse

import java.lang.ref.WeakReference

/**
 * The screen that can start Play's update dialog and the launcher it registered. Held only to open the dialog from a
 * background callback, so it must never keep the screen alive: the launcher points back at the activity's result
 * registry, so a strong reference to it would pin a destroyed activity.
 */
internal class UpdateHost<A : Any, L : Any>(activity: A, launcher: L) {
    private val activityRef = WeakReference(activity)
    private val launcherRef = WeakReference(launcher)
    fun activity(): A? = activityRef.get()
    /** The screen keeps its launcher alive for as long as it lives; this reference never does. */
    fun launcher(): L? = launcherRef.get()
}

/** Process-wide slot for the current [UpdateHost]. Replaced on each calm moment, cleared when its screen is destroyed. */
internal class UpdateHostHolder<A : Any, L : Any> {
    @Volatile private var host: UpdateHost<A, L>? = null

    fun set(activity: A, launcher: L) { host = UpdateHost(activity, launcher) }
    fun get(): UpdateHost<A, L>? = host

    /** The screen went away: drop the host if it is that screen's (or its screen is already gone). */
    fun clearIf(activity: A) {
        val h = host ?: return
        val owner = h.activity()
        if (owner == null || owner === activity) host = null
    }
}
