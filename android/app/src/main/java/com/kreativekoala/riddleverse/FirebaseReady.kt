package com.kreativekoala.riddleverse

import android.content.Context
import android.os.Looper
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreSettings
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Firebase is optional in RiddleVerse, also at start-up (owner, Dec 2026: "it should not be a hard dependency either way").
 *
 * FirebaseInitProvider is removed from the manifest: it ran `FirebaseApp.initializeApp` (component discovery and the eager
 * registrars) on the main thread while the process was being bound, the source of most startup ANRs on 188-200. Instead
 * [start] queues the init as the FIRST task on the `rv-startup` thread, and every Firebase entry point in the app goes
 * through this object (a unit test bans `FirebaseAuth.getInstance()` / `FirebaseFirestore.getInstance()` /
 * `FirebaseMessaging.getInstance()` elsewhere):
 *
 *  - [auth] / [currentUser] / [messaging] return null, never throw, when Firebase failed to start or is not ready in time.
 *  - On the main thread they wait at most [MAIN_WAIT_MS] for a running init, and only ONCE per process: after one timed-out
 *    wait the main thread never waits again (a slow init cannot stack 1.5 s per call into an ANR). Other threads wait up
 *    to [BACKGROUND_WAIT_MS].
 *  - [firestore] never waits: it is null until the settings are applied (offline persistence), and [FirestoreGate] treats
 *    "not ready" like an open breaker, so optional Firestore features skip instead of crashing.
 *  - The first screen does not need Firebase at all: [AuthFlag] keeps "signed in" in SharedPreferences, written by an auth
 *    state listener, so MainActivity chooses Home or first-run without touching FirebaseAuth.
 *
 * A process started for a push (MyFirebaseMessagingService) calls [initNow] in the service's onCreate: the only synchronous
 * init left, and a rare one.
 */
object FirebaseReady {
    private const val TAG = "FirebaseReady"
    const val MAIN_WAIT_MS = 1_500L
    const val BACKGROUND_WAIT_MS = 10_000L

    // ---- seams (tests replace these; production keeps the defaults) ----
    /** Initialises the default FirebaseApp. True when an app exists afterwards. */
    @Volatile internal var initializer: (Context) -> Boolean = { ctx -> FirebaseApp.initializeApp(ctx) != null || FirebaseApp.getApps(ctx).isNotEmpty() }
    /** Runs after a successful init, still on the init thread (auth warm-up + listener). Throwing does not fail the init. */
    @Volatile internal var afterInit: (Context) -> Unit = { ctx -> warmAuth(ctx) }
    /** Runs last on the init thread: Firestore settings. Returns true when Firestore may be used. */
    @Volatile internal var firestoreSetup: (Context) -> Boolean = { ctx -> configureFirestore(ctx) }
    @Volatile internal var isMainThread: () -> Boolean = { Looper.myLooper() != null && Looper.myLooper() == Looper.getMainLooper() }
    @Volatile internal var authProvider: () -> FirebaseAuth? = { FirebaseAuth.getInstance() }

    @Volatile private var done = CountDownLatch(1)
    @Volatile private var ok = false
    @Volatile private var firestoreOk = false
    @Volatile private var mainWaitSpent = false
    private var started = AtomicBoolean(false)
    @Volatile private var appContext: Context? = null

    /** The application context once [start] or [initNow] ran (for code that has no Context of its own). */
    val context: Context? get() = appContext

    /** Application.onCreate (main thread): queues the init on [executor] and returns at once. Call before anything else is queued. */
    fun start(context: Context, executor: Executor) {
        appContext = context.applicationContext ?: context
        try {
            executor.execute { runInit() }
        } catch (t: Throwable) {
            Log.w(TAG, "init not queued: ${t.message}")
            runInit()
        }
    }

    /** Synchronous init on the caller's thread (push service start). Waits for an init already running on another thread. */
    fun initNow(context: Context): Boolean {
        if (appContext == null) appContext = context.applicationContext ?: context
        runInit()
        return isReady()
    }

    private fun runInit() {
        if (!started.compareAndSet(false, true)) {
            // Another thread owns the init: wait for it (bounded) so the caller sees a finished state.
            done.await(BACKGROUND_WAIT_MS, TimeUnit.MILLISECONDS)
            return
        }
        val ctx = appContext
        try {
            ok = ctx != null && initializer(ctx)
            if (!ok) Log.w(TAG, "FirebaseApp did not initialise: the app runs without Firebase")
        } catch (t: Throwable) {
            ok = false
            Log.w(TAG, "FirebaseApp init failed: ${t.javaClass.simpleName}: ${t.message}")
        }
        if (ok && ctx != null) {
            try { afterInit(ctx) } catch (t: Throwable) { Log.w(TAG, "auth warm-up failed: ${t.message}") }
        }
        done.countDown()
        if (ok && ctx != null) {
            firestoreOk = try { firestoreSetup(ctx) } catch (t: Throwable) { Log.w(TAG, "Firestore setup failed: ${t.message}"); false }
        }
    }

    /** Non-blocking: true once the default FirebaseApp is initialised and auth is warmed up. */
    fun isReady(): Boolean = done.count == 0L && ok

    /** True once [start]/[initNow] finished, whether or not Firebase came up. */
    fun isFinished(): Boolean = done.count == 0L

    /** Non-blocking: true once Firestore has its settings and may be used. */
    fun isFirestoreReady(): Boolean = isReady() && firestoreOk

    /** Waits for the init within this thread's budget (see the class comment). True when Firebase is usable. */
    fun await(): Boolean {
        if (done.count == 0L) return ok
        if (!started.get() && appContext == null) return false // never started (JVM tests, or a broken process): do not wait
        return if (isMainThread()) {
            if (mainWaitSpent) return false
            val finished = done.await(MAIN_WAIT_MS, TimeUnit.MILLISECONDS)
            if (!finished) {
                mainWaitSpent = true
                Log.w(TAG, "Firebase not ready after ${MAIN_WAIT_MS} ms on the main thread; continuing without it")
            }
            finished && ok
        } else {
            done.await(BACKGROUND_WAIT_MS, TimeUnit.MILLISECONDS) && ok
        }
    }

    /** For coroutines: waits off the main thread, up to [timeoutMs]. */
    suspend fun awaitReady(timeoutMs: Long = BACKGROUND_WAIT_MS): Boolean = withContext(Dispatchers.IO) {
        if (done.count == 0L) ok else done.await(timeoutMs, TimeUnit.MILLISECONDS) && ok
    }

    /** FirebaseAuth, or null when Firebase is unavailable or not ready within this thread's budget. Never throws. */
    fun auth(): FirebaseAuth? = if (await()) runCatching { authProvider() }.getOrNull() else null

    /** Non-blocking variant of [auth]: null until Firebase is ready. */
    fun authIfReady(): FirebaseAuth? = if (isReady()) runCatching { authProvider() }.getOrNull() else null

    /** The signed-in Firebase user, or null (signed out, Firebase unavailable, or not ready in time). Never throws. */
    fun currentUser(): FirebaseUser? = runCatching { auth()?.currentUser }.getOrNull()

    /**
     * The signed-in account's uid / e-mail / name, also while Firebase is not up: Firebase's live answer when it is ready, else
     * the last values Firebase gave on this phone (kept by the auth listener) while [AuthFlag] says signed in. So progress,
     * topics and rankings keep the account's keys instead of falling back to "guest" when Firebase fails to start.
     */
    fun uid(): String? = identity()?.uid
    fun email(): String? = identity()?.email
    fun displayName(): String? = identity()?.displayName

    /**
     * Who is signed in, for Settings / the Home header / guest gates. Also true for an account running on its Supabase
     * session alone (Firebase Auth down at sign-in) and for custom-token accounts whose FirebaseUser has no email or name.
     */
    fun account(): com.kreativekoala.riddleverse.auth.AccountView {
        val id = identity()
        val anonymous = runCatching { currentUser()?.isAnonymous == true }.getOrDefault(false)
        return com.kreativekoala.riddleverse.auth.AccountIdentity.view(id?.uid, anonymous, id?.displayName, id?.email)
    }

    private fun identity(): CachedIdentity? {
        val user = currentUser()
        val live = user?.let { CachedIdentity(it.uid, it.email, it.displayName) }
        val ctx = appContext ?: return live
        return runCatching {
            IdentityFallback.resolve(
                live, isReady(), AuthFlag.get(ctx), CachedIdentity.load(ctx),
                com.kreativekoala.riddleverse.auth.SupabaseProfileStore.load(ctx)
            )
        }.getOrElse { live }
    }

    /** Firestore once its settings are applied, else null. Never waits, never throws. */
    fun firestore(): FirebaseFirestore? = if (isFirestoreReady()) runCatching { FirebaseFirestore.getInstance() }.getOrNull() else null

    /** FirebaseMessaging, or null when Firebase is unavailable. Waits like [auth]. */
    fun messaging(): FirebaseMessaging? = if (await()) runCatching { FirebaseMessaging.getInstance() }.getOrNull() else null

    /** Runs [block] with FirebaseAuth on the startup thread once Firebase is ready; skipped if it never comes up. */
    fun whenAuthReady(block: (FirebaseAuth) -> Unit) {
        AppStartup.post { auth()?.let(block) }
    }

    private fun warmAuth(ctx: Context) {
        // Reads the saved user from disk here instead of on the main thread, and keeps the local "signed in" flag current.
        val auth = FirebaseAuth.getInstance()
        val onAuth: (FirebaseUser?) -> Unit = { user ->
            user?.uid?.let { com.kreativekoala.riddleverse.auth.SupabaseProfileStore.markFirebaseSignedIn(ctx, it) }
            // Accounts signed in on 212 or earlier through email (uid sb_<supabase id>) have no profile yet: fill it from
            // the stored Supabase session so Settings and the Home greeting show the account (once; runs off the main thread).
            if (user != null && user.email.isNullOrBlank()) {
                runCatching { com.kreativekoala.riddleverse.auth.SupabaseAuth.backfillProfile(ctx, user.uid) }
            }
            // An account running on its Supabase session alone is signed in too (first screen = Home, not first-run).
            val supabaseOnly = com.kreativekoala.riddleverse.auth.SupabaseProfileStore.load(ctx)?.supabaseOnly == true
            AuthFlag.set(ctx, user != null || supabaseOnly)
            CachedIdentity.save(ctx, user)
        }
        onAuth(auth.currentUser)
        auth.addAuthStateListener { a -> onAuth(a.currentUser) }
        if (auth.currentUser == null) restoreSupabaseOnly(ctx, auth)
    }

    /**
     * Signed in on the Supabase session alone and Firebase is up now: get a custom token for the same account and sign
     * Firebase in, on its own thread (network). Any failure keeps the Supabase-only session for next time.
     */
    private fun restoreSupabaseOnly(ctx: Context, auth: FirebaseAuth) {
        if (com.kreativekoala.riddleverse.BuildConfig.SIMULATE_FIREBASE_AUTH_DOWN) return
        val profile = com.kreativekoala.riddleverse.auth.SupabaseProfileStore.load(ctx) ?: return
        if (!profile.supabaseOnly) return
        Thread({
            try {
                val ex = com.kreativekoala.riddleverse.auth.SupabaseAuth.repository(ctx).silentExchange()
                val token = ex?.firebaseCustomToken
                if (token != null && (ex.canonicalUid == null || ex.canonicalUid == profile.uid)) {
                    com.google.android.gms.tasks.Tasks.await(auth.signInWithCustomToken(token), 20, TimeUnit.SECONDS)
                    Log.i(TAG, "Supabase-only session moved onto Firebase")
                }
            } catch (t: Throwable) {
                Log.w(TAG, "Supabase-only restore failed: ${t.javaClass.simpleName}")
            }
        }, "rv-sb-restore").start()
    }

    private fun configureFirestore(ctx: Context): Boolean {
        if (!isMainProcess(ctx)) return false
        return try {
            FirebaseFirestore.getInstance().firestoreSettings = FirebaseFirestoreSettings.Builder().setPersistenceEnabled(true).build()
            true
        } catch (e: Exception) {
            Log.w(TAG, "Firestore with persistence failed: ${e.message}")
            try {
                FirebaseFirestore.getInstance().firestoreSettings = FirebaseFirestoreSettings.Builder().setPersistenceEnabled(false).build()
                true
            } catch (e2: Exception) {
                Log.w(TAG, "Firestore unavailable: ${e2.message}")
                false
            }
        }
    }

    private fun isMainProcess(ctx: Context): Boolean = try {
        if (android.os.Build.VERSION.SDK_INT >= 28) android.app.Application.getProcessName() == ctx.packageName
        else {
            val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
            val pid = android.os.Process.myPid()
            am.runningAppProcesses?.find { it.pid == pid }?.processName?.let { it == ctx.packageName } ?: true
        }
    } catch (_: Throwable) { true }

    @androidx.annotation.VisibleForTesting
    internal fun resetForTests() {
        done = CountDownLatch(1)
        ok = false
        firestoreOk = false
        mainWaitSpent = false
        started = AtomicBoolean(false)
        appContext = null
        initializer = { ctx -> FirebaseApp.initializeApp(ctx) != null || FirebaseApp.getApps(ctx).isNotEmpty() }
        afterInit = { ctx -> warmAuth(ctx) }
        firestoreSetup = { ctx -> configureFirestore(ctx) }
        isMainThread = { Looper.myLooper() != null && Looper.myLooper() == Looper.getMainLooper() }
        authProvider = { FirebaseAuth.getInstance() }
    }
}

/**
 * "Signed in to Firebase" kept on the phone, so the first screen is chosen without FirebaseAuth. Null = never written (first
 * launch after the update that added it): the caller then asks FirebaseReady once.
 */
object AuthFlag {
    private const val FILE = "auth_state"
    private const val KEY = "signed_in"

    fun get(ctx: Context): Boolean? = ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).let {
        if (it.contains(KEY)) it.getBoolean(KEY, false) else null
    }

    fun set(ctx: Context, signedIn: Boolean) {
        val p = ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
        if (!p.contains(KEY) || p.getBoolean(KEY, false) != signedIn) p.edit().putBoolean(KEY, signedIn).apply()
    }
}

/** The last signed-in identity Firebase reported on this phone (no tokens: uid, e-mail, display name only). */
data class CachedIdentity(val uid: String, val email: String?, val displayName: String?) {
    companion object {
        private const val FILE = "auth_state"

        fun load(ctx: Context): CachedIdentity? {
            val p = ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
            val uid = p.getString("uid", null) ?: return null
            return CachedIdentity(uid, p.getString("email", null), p.getString("display_name", null))
        }

        fun save(ctx: Context, user: FirebaseUser?) {
            val e = ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit()
            if (user == null) e.remove("uid").remove("email").remove("display_name")
            else e.putString("uid", user.uid).putString("email", user.email).putString("display_name", user.displayName)
            e.apply()
        }
    }
}

/** When the cached identity may stand in for Firebase's: pure, so the "Firebase unavailable" path is unit tested. */
object IdentityFallback {
    /**
     * @param firebaseReady Firebase is up: its answer is the truth, even "signed out".
     * @param hasLiveUser Firebase returned a user.
     * @param flag the local [AuthFlag] value (null = never written).
     */
    fun cached(firebaseReady: Boolean, hasLiveUser: Boolean, flag: Boolean?, cached: CachedIdentity?): CachedIdentity? = when {
        hasLiveUser || firebaseReady -> null
        flag == true -> cached
        else -> null
    }

    /**
     * The identity the app uses: the live Firebase user, else an account running on its Supabase session alone
     * ([com.kreativekoala.riddleverse.auth.SupabaseProfile.supabaseOnly]), else the cached identity per [cached]. Email and
     * name missing on the chosen identity (custom-token users) are filled from the Supabase profile of the same uid.
     */
    fun resolve(
        live: CachedIdentity?,
        firebaseReady: Boolean,
        flag: Boolean?,
        cached: CachedIdentity?,
        profile: com.kreativekoala.riddleverse.auth.SupabaseProfile?
    ): CachedIdentity? {
        val base = live
            ?: profile?.takeIf { it.supabaseOnly }?.let { CachedIdentity(it.uid, it.email, it.name) }
            ?: cached(firebaseReady, false, flag, cached)
            ?: return null
        val p = profile?.takeIf { it.uid == base.uid }
        return CachedIdentity(
            base.uid,
            com.kreativekoala.riddleverse.auth.AccountIdentity.email(base.uid, base.email, p),
            com.kreativekoala.riddleverse.auth.AccountIdentity.displayName(base.uid, base.displayName, p)
        )
    }
}

/** MainActivity's first-screen choice, pure so the "Firebase unavailable" path is unit tested. */
object LaunchAuth {
    /**
     * @param liveUser Firebase's answer when it is already ready (non-blocking), else null.
     * @param flag the local [AuthFlag] value.
     * @param askFirebase called only when neither of the above can answer (first launch after the update); bounded wait.
     */
    fun signedIn(firebaseReady: Boolean, liveUser: Boolean, flag: Boolean?, askFirebase: () -> Boolean): Boolean = when {
        firebaseReady -> liveUser
        flag != null -> flag
        else -> askFirebase()
    }
}
