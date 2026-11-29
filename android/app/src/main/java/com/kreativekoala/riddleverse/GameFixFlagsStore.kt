package com.kreativekoala.riddleverse

import android.content.Context

/** SharedPreferences-backed [GameFixFlags.Store]. Every switch defaults to off. */
class PrefsFlagStore(private val context: Context) : GameFixFlags.Store {
    override fun get(key: String): Boolean =
        context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).getBoolean(key, false)

    companion object {
        const val FILE = "game_fix_flags"
        fun isOn(context: Context, flag: GameFixFlags.Flag): Boolean = GameFixFlags.isOn(PrefsFlagStore(context), flag)
    }
}
