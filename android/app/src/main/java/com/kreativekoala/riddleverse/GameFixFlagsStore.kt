package com.kreativekoala.riddleverse

import android.content.Context

/**
 * SharedPreferences-backed [GameFixFlags.Store]. Every switch defaults to off. A switch is on when the plain key is true
 * (set by hand, for testing) or the `remote_` key is true (set by [GameFixRemote] from app-flags.json).
 */
class PrefsFlagStore(private val context: Context) : GameFixFlags.Store {
    override fun get(key: String): Boolean {
        val p = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
        return p.getBoolean(key, false) || p.getBoolean(GameFixRemote.REMOTE_PREFIX + key, false)
    }

    companion object {
        const val FILE = "game_fix_flags"
        fun isOn(context: Context, flag: GameFixFlags.Flag): Boolean = GameFixFlags.isOn(PrefsFlagStore(context), flag)
    }
}
