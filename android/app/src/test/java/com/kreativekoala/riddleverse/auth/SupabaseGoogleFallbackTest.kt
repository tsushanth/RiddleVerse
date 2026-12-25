package com.kreativekoala.riddleverse.auth

import com.kreativekoala.riddleverse.BuildConfig
import com.kreativekoala.riddleverse.CachedIdentity
import com.kreativekoala.riddleverse.IdentityFallback
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/** Release 213: Supabase Google sign-in as the Firebase fallback, and the Supabase-fallback account in Settings / Home. */
class SupabaseGoogleFallbackTest {

    private val SB = "sb_0b6f1c3e-1111-4222-8333-444455556666"

    // ---- route selection ----

    @Test fun firebaseIsFirstWhenAvailableAndFlagOff() {
        assertEquals(GoogleSignInRoute.FIREBASE, SignInRoutes.firstGoogleRoute(firebaseAuthAvailable = true, supabasePrimary = false))
    }

    @Test fun supabaseIsFirstWhenFirebaseUnavailable() {
        assertEquals(GoogleSignInRoute.SUPABASE, SignInRoutes.firstGoogleRoute(firebaseAuthAvailable = false, supabasePrimary = false))
    }

    @Test fun flagMakesSupabasePrimary() {
        assertEquals(GoogleSignInRoute.SUPABASE, SignInRoutes.firstGoogleRoute(firebaseAuthAvailable = true, supabasePrimary = true))
    }

    @Test fun shippedDefaultsKeepFirebaseFirstAndNoSimulation() {
        assertFalse("Supabase must not be primary by default", BuildConfig.SUPABASE_GOOGLE_PRIMARY)
        assertFalse("Firebase-down simulation is for test APKs only", BuildConfig.SIMULATE_FIREBASE_AUTH_DOWN)
    }

    @Test fun firebaseFailureFallsBackToSupabaseOnce() {
        assertEquals(GoogleSignInRoute.SUPABASE, SignInRoutes.nextGoogleRoute(setOf(GoogleSignInRoute.FIREBASE), true))
        assertNull(SignInRoutes.nextGoogleRoute(setOf(GoogleSignInRoute.FIREBASE, GoogleSignInRoute.SUPABASE), true))
    }

    @Test fun supabasePrimaryFailureFallsBackToFirebaseOnlyWhenAvailable() {
        assertEquals(GoogleSignInRoute.FIREBASE, SignInRoutes.nextGoogleRoute(setOf(GoogleSignInRoute.SUPABASE), true))
        assertNull(SignInRoutes.nextGoogleRoute(setOf(GoogleSignInRoute.SUPABASE), false))
    }

    @Test fun sessionModeNeedsBothTokenAndFirebase() {
        assertEquals(SessionMode.FIREBASE, SignInRoutes.sessionMode("ct", true))
        assertEquals(SessionMode.SUPABASE_ONLY, SignInRoutes.sessionMode("ct", false))
        assertEquals(SessionMode.SUPABASE_ONLY, SignInRoutes.sessionMode(null, true))
        assertEquals(SessionMode.SUPABASE_ONLY, SignInRoutes.sessionMode("", true))
    }

    // ---- Supabase REST ----

    @Test fun idTokenGrantIsSignInWithIdTokenForGoogle() {
        val r = SupabaseAuthCore.idTokenGrantRequest("gid")
        assertEquals("POST", r.method)
        assertEquals("${SupabaseConfig.URL}/auth/v1/token?grant_type=id_token", r.url)
        assertEquals(SupabaseConfig.PUBLISHABLE_KEY, r.headers["apikey"])
        val body = JSONObject(r.body!!)
        assertEquals("google", body.getString("provider"))
        assertEquals("gid", body.getString("id_token"))
    }

    @Test fun repositoryStoresTheGoogleSession() {
        var saved: SupabaseSession? = null
        val store = object : SessionStore {
            override fun load() = saved
            override fun save(session: SupabaseSession) { saved = session }
            override fun clear() { saved = null }
        }
        val http = object : HttpTransport {
            override fun execute(request: HttpRequest) = HttpResponse(200,
                """{"access_token":"a","refresh_token":"r","expires_in":3600,"user":{"id":"u","email":"p@gmail.com","user_metadata":{"full_name":"Pat Lee"}}}""")
        }
        val s = SupabaseAuthRepository(http, store, clockSec = { 100 }).signInWithGoogleIdToken("gid")
        assertEquals("Pat Lee", s.displayName)
        assertEquals("p@gmail.com", saved?.email)
        assertEquals(3700L, s.expiresAtSec)
    }

    @Test fun exchangeWithoutCustomTokenStillGivesTheUid() {
        val r = SupabaseAuthCore.parseExchangeResponse(HttpResponse(200, """{"firebaseCustomToken":null,"canonicalUid":"FbUid","isNew":false}"""))
        assertNull(r.firebaseCustomToken)
        assertEquals("FbUid", r.canonicalUid)
    }

    @Test fun exchangeWithNeitherTokenNorUidIsAnError() {
        val e = runCatching { SupabaseAuthCore.parseExchangeResponse(HttpResponse(200, """{"firebaseCustomToken":null}""")) }.exceptionOrNull()
        assertEquals(AuthFailure.UNKNOWN, (e as AuthException).failure)
    }

    @Test fun exchangeConflictIsTyped() {
        val e = runCatching { SupabaseAuthCore.parseExchangeResponse(HttpResponse(409, """{"error":"account_conflict"}""")) }.exceptionOrNull()
        assertEquals(AuthFailure.ACCOUNT_CONFLICT, (e as AuthException).failure)
    }

    // ---- Settings / greeting identity (the 212 bug: sb_ email account showed Sign In and a blank name) ----

    @Test fun customTokenUserGetsEmailAndNameFromProfile() {
        val p = SupabaseProfile(SB, "pat@example.com", null, supabaseOnly = false)
        assertEquals("pat@example.com", AccountIdentity.email(SB, null, p))
        assertEquals("pat", AccountIdentity.displayName(SB, null, p))
        assertTrue(AccountIdentity.view(SB, false, "pat", "pat@example.com").signedIn)
    }

    @Test fun profileOfAnotherUidNeverFillsIn() {
        val p = SupabaseProfile(SB, "pat@example.com", "Pat", supabaseOnly = false)
        assertNull(AccountIdentity.email("OtherUid", null, p))
        assertNull(AccountIdentity.displayName("OtherUid", null, p))
        assertFalse(AccountIdentity.view("OtherUid", false, null, null).signedIn)
    }

    @Test fun liveFirebaseValuesWin() {
        val p = SupabaseProfile("FbUid", "old@example.com", "Old", supabaseOnly = false)
        assertEquals("new@example.com", AccountIdentity.email("FbUid", "new@example.com", p))
        assertEquals("Real Name", AccountIdentity.displayName("FbUid", "Real Name", p))
    }

    @Test fun guestAndAnonymousStayGuests() {
        assertFalse(AccountIdentity.view(null, false, null, null).signedIn)
        assertFalse(AccountIdentity.view("anon", true, "x", "x@y.z").signedIn)
    }

    @Test fun supabaseOnlyAccountIsTheIdentityWhenFirebaseHasNoUser() {
        val p = SupabaseProfile("FbGoogleUid1", "pat@gmail.com", "Pat Lee", supabaseOnly = true)
        // Firebase ready but signed out (Auth failed at sign-in): the Supabase-only account is used.
        val id = IdentityFallback.resolve(null, firebaseReady = true, flag = true, cached = null, profile = p)!!
        assertEquals("FbGoogleUid1", id.uid)
        assertEquals("Pat Lee", id.displayName)
        assertEquals("pat@gmail.com", id.email)
        // Firebase not up at all: still the Supabase-only account, ahead of an older cached identity.
        val id2 = IdentityFallback.resolve(null, false, true, CachedIdentity("Older", null, null), p)!!
        assertEquals("FbGoogleUid1", id2.uid)
    }

    @Test fun notSupabaseOnlyAndSignedOutIsNobody() {
        val p = SupabaseProfile(SB, "pat@example.com", null, supabaseOnly = false)
        assertNull(IdentityFallback.resolve(null, firebaseReady = true, flag = false, cached = null, profile = p))
    }

    @Test fun liveCustomTokenUserIsFilledFromProfile() {
        val p = SupabaseProfile(SB, "pat@example.com", null, supabaseOnly = false)
        val id = IdentityFallback.resolve(CachedIdentity(SB, null, null), true, true, null, p)!!
        assertEquals("pat@example.com", id.email)
        assertEquals("pat", id.displayName)
    }

    @Test fun cachedIdentityWhileFirebaseDownIsFilledToo() {
        val p = SupabaseProfile(SB, "pat@example.com", null, supabaseOnly = false)
        val id = IdentityFallback.resolve(null, false, true, CachedIdentity(SB, null, null), p)!!
        assertEquals("pat@example.com", id.email)
    }

    @Test fun legacyPathUnchangedWithoutProfile() {
        assertNull(IdentityFallback.resolve(null, true, true, CachedIdentity("u", "e", "n"), null))
        assertEquals("u", IdentityFallback.resolve(null, false, true, CachedIdentity("u", "e", "n"), null)!!.uid)
        assertEquals("Live", IdentityFallback.resolve(CachedIdentity("L", null, "Live"), true, true, null, null)!!.displayName)
    }

    // ---- backfill for accounts signed in on 212 ----

    @Test fun backfillOnlyWhenSessionIsThatAccount() {
        val session = SupabaseSession("a", "r", 1, "0B6F1C3E-1111-4222-8333-444455556666", "pat@example.com")
        assertEquals("pat@example.com", SupabaseProfileLogic.profileFor(SB, session)?.email)
        assertNull(SupabaseProfileLogic.profileFor("sb_99999999-1111-4222-8333-444455556666", session))
        assertTrue(SupabaseProfileLogic.isSupabaseUid(SB))
        assertFalse(SupabaseProfileLogic.isSupabaseUid("FirebaseUid123"))
    }
}
