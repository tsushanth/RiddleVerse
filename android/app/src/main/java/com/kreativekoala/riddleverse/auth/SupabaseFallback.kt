package com.kreativekoala.riddleverse.auth

import android.content.Context
import android.util.Log

/*
 * Supabase as the fallback for sign-in (release 213).
 *
 * Google sign-in: Firebase first (GoogleAuthProvider credential), and when Firebase Auth fails or is unavailable the SAME
 * Google ID token goes to Supabase (signInWithIdToken). The backend's /api/auth/supabase-exchange then maps the Supabase
 * user to the account's canonical uid: an existing Firebase Google account with the same Google-verified email keeps its
 * uid, so progress carries over. With a custom token and a working Firebase the app signs Firebase in as before; without
 * one it runs on the Supabase session ("Supabase-only"), with [SupabaseProfile] standing in for FirebaseUser's
 * uid / email / name.
 *
 * Everything that decides something is pure and unit tested here; Android glue is at the bottom.
 */

enum class GoogleSignInRoute { FIREBASE, SUPABASE }

/** How a Supabase sign-in finishes: Firebase signed in with the custom token, or the Supabase session alone. */
enum class SessionMode { FIREBASE, SUPABASE_ONLY }

object SignInRoutes {
    /** The first route for a Google sign-in. [supabasePrimary] is BuildConfig.SUPABASE_GOOGLE_PRIMARY (default off). */
    fun firstGoogleRoute(firebaseAuthAvailable: Boolean, supabasePrimary: Boolean): GoogleSignInRoute =
        if (supabasePrimary || !firebaseAuthAvailable) GoogleSignInRoute.SUPABASE else GoogleSignInRoute.FIREBASE

    /** After every route in [tried] failed: the next one to try, or null when none is left. Never repeats a route. */
    fun nextGoogleRoute(tried: Set<GoogleSignInRoute>, firebaseAuthAvailable: Boolean): GoogleSignInRoute? = when {
        GoogleSignInRoute.SUPABASE !in tried -> GoogleSignInRoute.SUPABASE
        GoogleSignInRoute.FIREBASE !in tried && firebaseAuthAvailable -> GoogleSignInRoute.FIREBASE
        else -> null
    }

    fun sessionMode(customToken: String?, firebaseAuthAvailable: Boolean): SessionMode =
        if (!customToken.isNullOrEmpty() && firebaseAuthAvailable) SessionMode.FIREBASE else SessionMode.SUPABASE_ONLY
}

/**
 * The account a Supabase sign-in resolved to. [uid] is the canonical uid from the exchange (the existing Firebase uid for
 * a linked Google account, else `sb_<uuid>`). [supabaseOnly] is true while Firebase is NOT signed in as this account.
 * No tokens here (the session itself is kept encrypted by [SupabaseAuth]).
 */
data class SupabaseProfile(val uid: String, val email: String?, val name: String?, val supabaseOnly: Boolean)

/** Settings / Home header view of the current account. */
data class AccountView(val signedIn: Boolean, val uid: String?, val name: String?, val email: String?)

object AccountIdentity {
    private fun String?.clean(): String? = this?.trim()?.takeIf { it.isNotEmpty() }

    /** The profile describes this user: same uid as the live Firebase user, or no live user and Supabase-only. */
    fun applies(liveUid: String?, profile: SupabaseProfile?): Boolean =
        profile != null && (if (liveUid != null) profile.uid == liveUid else profile.supabaseOnly)

    fun email(liveUid: String?, liveEmail: String?, profile: SupabaseProfile?): String? =
        liveEmail.clean() ?: profile?.takeIf { applies(liveUid, it) }?.email.clean()

    /**
     * Custom-token users (every email/password account, uid sb_...) have no Firebase displayName or email: the profile
     * fills them in, the name falling back to the email's local part so the Home greeting is never blank.
     */
    fun displayName(liveUid: String?, liveName: String?, profile: SupabaseProfile?): String? =
        liveName.clean() ?: profile?.takeIf { applies(liveUid, it) }?.let { it.name.clean() ?: localPart(it.email) }

    fun localPart(email: String?): String? = email.clean()?.substringBefore('@')?.clean()

    /** Same guest rule as [com.kreativekoala.riddleverse.isGuestProfile], over the resolved identity. */
    fun view(uid: String?, isAnonymous: Boolean, name: String?, email: String?): AccountView {
        val signedIn = uid != null && !isAnonymous && !(name.isNullOrBlank() && email.isNullOrBlank())
        return AccountView(signedIn, uid, name, email)
    }
}

object SupabaseProfileLogic {
    private val SB_UID = Regex("^sb_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

    fun isSupabaseUid(uid: String?): Boolean = uid != null && SB_UID.matches(uid)

    /** A profile for [firebaseUid] from a stored session, only when the session's user IS that account. */
    fun profileFor(firebaseUid: String, session: SupabaseSession): SupabaseProfile? {
        val sbId = session.userId?.lowercase() ?: return null
        if (firebaseUid != "sb_$sbId") return null
        return SupabaseProfile(firebaseUid, session.email, session.displayName, supabaseOnly = false)
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Android glue
// ---------------------------------------------------------------------------------------------------------------

object SupabaseProfileStore {
    private const val FILE = "auth_state" // same file as AuthFlag / CachedIdentity
    private const val TAG = "SupabaseProfile"

    fun load(ctx: Context): SupabaseProfile? = try {
        val p = ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
        p.getString("sb_uid", null)?.let {
            SupabaseProfile(it, p.getString("sb_email", null), p.getString("sb_name", null), p.getBoolean("sb_only", false))
        }
    } catch (_: Exception) { null }

    fun save(ctx: Context, profile: SupabaseProfile) {
        ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit()
            .putString("sb_uid", profile.uid).putString("sb_email", profile.email).putString("sb_name", profile.name)
            .putBoolean("sb_only", profile.supabaseOnly).apply()
        Log.d(TAG, "saved (supabaseOnly=${profile.supabaseOnly})")
    }

    /** Firebase is now signed in as this account: keep the profile (it fills the custom-token user's email/name). */
    fun markFirebaseSignedIn(ctx: Context, uid: String) {
        val p = load(ctx) ?: return
        if (p.uid == uid && p.supabaseOnly) save(ctx, p.copy(supabaseOnly = false))
    }

    fun clear(ctx: Context) {
        ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit()
            .remove("sb_uid").remove("sb_email").remove("sb_name").remove("sb_only").apply()
    }
}
