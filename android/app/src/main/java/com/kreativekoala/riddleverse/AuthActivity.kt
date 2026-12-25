package com.kreativekoala.riddleverse

import com.kreativekoala.riddleverse.ui.applyRvEdgeToEdge
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Log
import android.widget.Button
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInClient
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.messaging.FirebaseMessaging
import com.revenuecat.purchases.Purchases
import android.text.InputType
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.CheckBox
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.TextView
import androidx.lifecycle.lifecycleScope
import com.kreativekoala.riddleverse.auth.AuthException
import com.kreativekoala.riddleverse.auth.AuthFailure
import com.kreativekoala.riddleverse.auth.ExchangeResult
import com.kreativekoala.riddleverse.auth.GoogleSignInRoute
import com.kreativekoala.riddleverse.auth.SessionMode
import com.kreativekoala.riddleverse.auth.SignInRoutes
import com.kreativekoala.riddleverse.auth.SignUpResult
import com.kreativekoala.riddleverse.auth.SupabaseProfile
import com.kreativekoala.riddleverse.auth.SupabaseProfileStore
import com.kreativekoala.riddleverse.auth.SupabaseSession
import com.kreativekoala.riddleverse.auth.SupabaseAuth
import com.kreativekoala.riddleverse.auth.SupabaseAuthCore
import kotlinx.coroutines.withContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import timber.log.Timber

class AuthActivity : AppCompatActivity() {

    /** Null when Firebase Auth is unavailable (or simulated down in a test build): sign-in then goes through Supabase. */
    private var auth: FirebaseAuth? = null
    private lateinit var googleSignInClient: GoogleSignInClient
    private var isSignInInProgress = false
    private var analyticsManager: AnalyticsManager? = null
    private var sessionManager: AnalyticsSessionManager? = null
    private var signInStartTime: Long = 0
    private var createMode = false
    private var emailBusy = false

    companion object {
        private const val TAG = "GoogleSignIn"
        private const val RC_SIGN_IN = 9001
    }

    private fun initializeAnalyticsSafely() {
        try {
            // Try to get existing instance first
            if (AnalyticsManager.isInitialized()) {
                analyticsManager = AnalyticsManager.getInstance()
                sessionManager = AnalyticsSessionManager.getInstance()
                Log.d(TAG, "✅ Analytics initialized from existing instance")
            } else {
                // Try to initialize with current context
                analyticsManager = AnalyticsManager.getInstance()
                sessionManager = AnalyticsSessionManager.getInstance()
                Log.d(TAG, "✅ Analytics initialized with context")
            }

            // Track screen view and session
            sessionManager?.logScreenViewIfNeeded("auth_screen")
            sessionManager?.logAppOpenIfNeeded()
            sessionManager?.logSessionStartIfNeeded()

        } catch (e: Exception) {
            Log.e(TAG, "❌ Failed to initialize analytics", e)
            // Create null instances - app will continue without analytics
            analyticsManager = null
            sessionManager = null
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        initializeAnalyticsSafely()
        // Firebase first; when Firebase Auth is unavailable the screen still works: Google and email sign-in go through
        // Supabase (release 213) instead of the screen closing.
        auth = if (BuildConfig.SIMULATE_FIREBASE_AUTH_DOWN) null else FirebaseReady.auth()
        setContentView(R.layout.activity_auth)
        applyRvEdgeToEdge()

        // Same guest rule as the Profile card; EXTRA_FORCE_SHOW_AUTH (Profile card, Account section) always opens the form.
        val forceShow = intent?.getBooleanExtra(EXTRA_FORCE_SHOW_AUTH, false) == true
        val bounceHome = !forceShow && FirebaseReady.account().signedIn
        // Only auto-redirect if NOT coming from a specific activity
        val isComingFromLogin = intent?.getBooleanExtra("from_login", false) == true
        if (bounceHome) { // real signed-in users only; guests and explicit requests always see the form
            val user = auth?.currentUser

            safeTrackAnalytics {
                // TRACK AUTOMATIC ACTIVE USER
                analyticsManager?.track(AnalyticsEvent("active_user", mapOf(
                    "user_id" to (user?.uid ?: "unknown"),
                    "user_email" to (user?.email ?: "unknown"),
                    "method" to "automatic",
                    "is_new_user" to false,
                    "session_id" to (sessionManager?.getCurrentSessionId() ?: "unknown"),
                    "login_type" to "cached_credentials"
                )))

                analyticsManager?.track(AnalyticsEvent.userLogin("automatic"))
                analyticsManager?.setUserId(user?.uid ?: "unknown")
            }
            val isComingFromLogin = intent?.getBooleanExtra("from_login", false) == true
            if (!isComingFromLogin) {
                navigateToMainWithOnboardingCheck()
                return
            }
            navigateToMainWithOnboardingCheck()
            return
        }


        // Check for cached sign-in
        if (bounceHome) { // real signed-in users only; guests and explicit requests always see the form
            navigateToMainWithOnboardingCheck()
            return
        }

        Funnel.log("auth_started")
        setupEmailAuthUi()
        if (!forceShow && SupabaseAuth.repository(this).hasStoredSession()) {
            trySilentSupabaseRestore()
        }

        // Configure Google Sign-In with proper error handling
        try {
            val webClientId = getString(R.string.default_web_client_id).takeIf { it.isNotBlank() }
                ?: throw IllegalStateException("Web Client ID is missing or empty")

            val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(webClientId)
                .requestEmail()
                .build()

            googleSignInClient = GoogleSignIn.getClient(this, gso)
        } catch (e: Exception) {
            Log.e(TAG, "Google Sign-In configuration failed", e)
            // Not fatal any more: email sign-in still works.
            showAuthError(getString(R.string.auth_google_config_error))
            findViewById<Button>(R.id.googleSignInButton).isEnabled = false
            return
        }

        findViewById<Button>(R.id.googleSignInButton).setOnClickListener {
            if (!isSignInInProgress) {
                safeTrackAnalytics {
                    sessionManager?.logUserActionIfNeeded(
                        action = "google_signin_button_tap",
                        context = "auth_screen"
                    )

                    analyticsManager?.track(AnalyticsEvent("signin_attempt", mapOf(
                        "method" to "google",
                        "source" to "auth_screen",
                        "user_type" to if (isReturningUser()) "returning" else "new"
                    )))
                }
                startGoogleSignIn()
            }
        }
    }


    private fun safeTrackAnalytics(block: () -> Unit) {
        try {
            if (analyticsManager != null && sessionManager != null) {
                block()
            } else {
                Log.w(TAG, "Analytics not available, skipping tracking")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Analytics tracking failed", e)
        }
    }

    private fun startGoogleSignIn() {
        isSignInInProgress = true
        try {
            val signInIntent = googleSignInClient.signInIntent
            startActivityForResult(signInIntent, RC_SIGN_IN)
            safeTrackAnalytics {
                analyticsManager?.track(AnalyticsEvent("signin_flow_started", mapOf(
                    "method" to "google",
                    "timestamp" to signInStartTime
                )))
            }
        } catch (e: Exception) {
            isSignInInProgress = false
            Log.e(TAG, "Failed to launch sign-in intent", e)
            Toast.makeText(this, R.string.onb_auth_sign_in_init_failed, Toast.LENGTH_SHORT).show()
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)

        if (requestCode != RC_SIGN_IN) return

        isSignInInProgress = false

        try {
            val task = GoogleSignIn.getSignedInAccountFromIntent(data)
            val account = task.getResult(ApiException::class.java)
            val idToken = account?.idToken
            if (idToken != null) {
                val first = SignInRoutes.firstGoogleRoute(auth != null, BuildConfig.SUPABASE_GOOGLE_PRIMARY)
                runGoogleRoute(first, idToken, account.displayName, emptySet())
            }
        } catch (e: ApiException) {
            handleSignInError(e)
        }
    }

    /** Runs [route]; when it fails, the next route per [SignInRoutes.nextGoogleRoute] gets the same Google ID token. */
    private fun runGoogleRoute(route: GoogleSignInRoute, idToken: String, googleName: String?, tried: Set<GoogleSignInRoute>) {
        val nowTried = tried + route
        val onFail: (String) -> Unit = { reason ->
            val next = SignInRoutes.nextGoogleRoute(nowTried, auth != null)
            Log.w(TAG, "google via $route failed ($reason); next=${next ?: "none"}")
            safeTrackAnalytics {
                analyticsManager?.track(AnalyticsEvent("auth_google_route_failed", mapOf(
                    "route" to route.name, "reason" to reason, "next" to (next?.name ?: "none")
                )))
            }
            if (next != null) runGoogleRoute(next, idToken, googleName, nowTried)
            else {
                setEmailBusy(false)
                showAuthError(getString(R.string.onb_auth_finish_failed))
            }
        }
        when (route) {
            GoogleSignInRoute.FIREBASE -> firebaseAuthWithGoogle(idToken, onFail)
            GoogleSignInRoute.SUPABASE -> supabaseAuthWithGoogle(idToken, googleName, onFail)
        }
    }

    private fun firebaseAuthWithGoogle(idToken: String, onFail: (String) -> Unit) {
        val firebaseAuth = auth ?: return onFail("firebase_unavailable")
        val credential = GoogleAuthProvider.getCredential(idToken, null)
        try {
            firebaseAuth.signInWithCredential(credential)
                .addOnCompleteListener(this) { task ->
                    if (task.isSuccessful) {
                        completeSignIn("google", task.result?.additionalUserInfo?.isNewUser ?: false)
                    } else {
                        Log.w(TAG, "signInWithCredential:failure", task.exception)
                        onFail(task.exception?.javaClass?.simpleName ?: "firebase_error")
                    }
                }
        } catch (e: Exception) {
            onFail(e.javaClass.simpleName)
        }
    }

    /** Supabase signInWithIdToken with the same Google ID token, then the exchange for the account's canonical uid. */
    private fun supabaseAuthWithGoogle(idToken: String, googleName: String?, onFail: (String) -> Unit) {
        setEmailBusy(true)
        val repo = SupabaseAuth.repository(this)
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val session = repo.signInWithGoogleIdToken(idToken)
                    session to repo.exchange(session)
                }
            }
            result.onSuccess { (session, exchange) ->
                finishSupabaseSignIn(session, exchange, "google_supabase", googleName)
            }.onFailure { e ->
                onFail((e as? AuthException)?.failure?.name ?: e.javaClass.simpleName)
            }
        }
    }

    /**
     * Shared end of every Supabase sign-in (Google or email): remember the account ([SupabaseProfile]), then sign Firebase
     * in with the custom token when possible, else run on the Supabase session alone.
     */
    private fun finishSupabaseSignIn(session: SupabaseSession, exchange: ExchangeResult, method: String, nameHint: String?) {
        val uid = exchange.canonicalUid ?: session.userId?.let { "sb_${it.lowercase()}" }
        if (uid == null) {
            setEmailBusy(false)
            showAuthError(getString(R.string.onb_auth_finish_failed))
            return
        }
        val name = nameHint?.takeIf { it.isNotBlank() } ?: session.displayName
        val profile = SupabaseProfile(uid, session.email, name, supabaseOnly = false)
        val firebaseAuth = auth
        when (SignInRoutes.sessionMode(exchange.firebaseCustomToken, firebaseAuth != null)) {
            SessionMode.FIREBASE -> {
                SupabaseProfileStore.save(this, profile)
                firebaseAuth!!.signInWithCustomToken(exchange.firebaseCustomToken!!).addOnCompleteListener(this) { task ->
                    if (task.isSuccessful) {
                        if (!name.isNullOrBlank() && task.result?.user?.displayName.isNullOrBlank()) {
                            task.result?.user?.updateProfile(
                                com.google.firebase.auth.UserProfileChangeRequest.Builder().setDisplayName(name).build()
                            )
                        }
                        completeSignIn(method, exchange.isNew)
                    } else {
                        Log.w(TAG, "signInWithCustomToken failed: ${task.exception?.javaClass?.simpleName}; using the Supabase session")
                        startSupabaseOnly(profile, method, exchange.isNew)
                    }
                }
            }
            SessionMode.SUPABASE_ONLY -> startSupabaseOnly(profile, method, exchange.isNew)
        }
    }

    /** Signed in on the Supabase session alone: FirebaseReady.uid()/email()/displayName()/account() answer from [profile]. */
    private fun startSupabaseOnly(profile: SupabaseProfile, method: String, isNew: Boolean) {
        SupabaseProfileStore.save(this, profile.copy(supabaseOnly = true))
        AuthFlag.set(this, true)
        safeTrackAnalytics { analyticsManager?.track(AnalyticsEvent("auth_supabase_only", mapOf("method" to method))) }
        completeSignIn(method, isNew)
    }

    /**
     * Shared completion for every sign-in method once FirebaseAuth.currentUser is set:
     * analytics, RevenueCat login + attributes, navigation.
     */
    private fun completeSignIn(method: String, isNewUser: Boolean) {
                    Funnel.log("auth_done")
                    val user = auth?.currentUser
                    val account = FirebaseReady.account()

                    // Guest-first: whatever this person did as a guest on this phone moves onto the account, then the guest era ends.
                    if (user != null && !user.isAnonymous) GuestDataMigration.migrateOnSignIn(this, user.uid, account.email ?: user.email)
                    else account.uid?.let { GuestDataMigration.migrateOnSignIn(this, it, account.email) }
                    GuestPrefs.clear(this)

                    // SET USER ID FOR ANALYTICS
                    safeTrackAnalytics {
                        // SET USER ID FOR ANALYTICS
                        user?.uid?.let { userId ->
                            analyticsManager?.setUserId(userId)
                        }

                        // TRACK ACTIVE USER - THIS IS THE KEY METRIC!
                        analyticsManager?.track(AnalyticsEvent("active_user", mapOf(
                            "user_id" to (user?.uid ?: "unknown"),
                            "user_email" to (user?.email ?: "unknown"),
                            "method" to method,
                            "is_new_user" to isNewUser,
                            "auth_duration_ms" to 5,
                            "session_id" to (sessionManager?.getCurrentSessionId() ?: "unknown"),
                            "device_model" to android.os.Build.MODEL,
                            "app_version" to getAppVersion(),
                            "login_timestamp" to System.currentTimeMillis()
                        )))

                        // Track user type specifically
                        if (isNewUser) {
                            analyticsManager?.track(AnalyticsEvent.userRegistration(method))
                            analyticsManager?.track(AnalyticsEvent("new_active_user", mapOf(
                                "user_id" to (user?.uid ?: "unknown"),
                                "registration_method" to method,
                                "onboarding_required" to true
                            )))
                        } else {
                            analyticsManager?.track(AnalyticsEvent("returning_active_user", mapOf(
                                "user_id" to (user?.uid ?: "unknown"),
                                "method" to method,
                                "last_sign_in" to (user?.metadata?.lastSignInTimestamp ?: 0),
                                "days_since_last_login" to calculateDaysSinceLastLogin(user)
                            )))
                        }

                        // Track successful login
                        analyticsManager?.track(AnalyticsEvent.userLogin(method))
                    }

                    // Set RevenueCat subscriber attributes for segmentation
                    (user?.uid ?: account.uid)?.let { uid ->
                        RevenueCatBootstrap.instance.logIn(
                            uid,
                            object : com.revenuecat.purchases.interfaces.LogInCallback {
                                override fun onReceived(customerInfo: com.revenuecat.purchases.CustomerInfo, created: Boolean) {
                                    Log.d(TAG, "RevenueCat logIn success after auth, created=$created")
                                }
                                override fun onError(error: com.revenuecat.purchases.PurchasesError) {
                                    Log.e(TAG, "RevenueCat logIn error: ${error.message}")
                                }
                            }
                        )
                        setRevenueCatAttributes(isNewUser, method)
                    }

        navigateToMainWithOnboardingCheck()
    }

    private fun isReturningUser(): Boolean {
        val prefs = getSharedPreferences("app_prefs", Context.MODE_PRIVATE)
        return prefs.getBoolean("onboarding_completed", false) ||
                prefs.getBoolean("has_used_app_before", false)
    }

    private fun calculateDaysSinceLastLogin(user: com.google.firebase.auth.FirebaseUser?): Int {
        val lastSignIn = user?.metadata?.lastSignInTimestamp ?: return 0
        val daysDiff = (System.currentTimeMillis() - lastSignIn) / (24 * 60 * 60 * 1000)
        return daysDiff.toInt()
    }

    private fun getAppVersion(): String {
        return try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0.0"
        } catch (e: Exception) {
            "1.0.0"
        }
    }

    private fun handleSignInError(e: ApiException) {
        Log.w(TAG, "Google sign-in failed", e)
        safeTrackAnalytics {
            analyticsManager?.track(AnalyticsEvent("active_user_attempt_failed", mapOf(
                "method" to "google",
                "error_code" to e.statusCode,
                "error_message" to (e.message ?: "unknown"),
                "session_id" to (sessionManager?.getCurrentSessionId() ?: "unknown")
            )))
        }
        when (e.statusCode) {
            CommonStatusCodes.CANCELED -> {
                safeTrackAnalytics {
                    analyticsManager?.track(AnalyticsEvent("signin_cancelled", mapOf(
                        "method" to "google",
                        "cancellation_point" to "google_signin_dialog"
                    )))
                }
                Log.d(TAG, "User canceled sign-in")
                // No need to show toast for user-initiated cancellation
            }
            CommonStatusCodes.DEVELOPER_ERROR -> {
                // Status code 10 - Configuration error
                // Package/SHA not registered for Google Sign-In (e.g. preview/.dev builds).
                showAuthError(getString(R.string.onb_auth_google_dev_error))
                Log.e(TAG, "DEVELOPER_ERROR (10) - Check configuration:\n" +
                        "1. Verify R.string.default_web_client_id matches Firebase Console\n" +
                        "2. Ensure SHA-1 fingerprints are registered\n" +
                        "3. Check google-services.json is up-to-date")
            }
            else -> {
                Toast.makeText(this, getString(R.string.onb_auth_sign_in_failed_code, e.statusCode), Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun navigateToMain() {
        val intent = Intent(this, HomeActivity::class.java)
        intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
        startActivity(intent)
        finish()
    }

    /**
     * Name kept for the call sites. Onboarding no longer blocks sign-in: everyone goes straight to Home, which offers
     * the (skippable) intro as a dismissible card until it has been seen or dismissed.
     */
    private fun navigateToMainWithOnboardingCheck() {
        navigateToMain()
    }


    /**
     * Set RevenueCat subscriber attributes for acquisition source segmentation.
     * These are used by RevenueCat Experiments, Charts, and the ad-optimizer
     * to correlate ad spend with actual revenue per campaign/source.
     */
    private fun setRevenueCatAttributes(isNewUser: Boolean, method: String = "google") {
        try {
            val purchases = RevenueCatBootstrap.instance
            val account = FirebaseReady.account()

            // Standard RevenueCat reserved attributes
            account.email?.let { purchases.setEmail(it) }
            account.name?.let { purchases.setDisplayName(it) }

            // Acquisition source — check stored install referrer data
            val prefs = getSharedPreferences("install_attribution", Context.MODE_PRIVATE)
            val mediaSource = prefs.getString("media_source", null)
            val campaign = prefs.getString("campaign", null)
            val adGroup = prefs.getString("ad_group", null)
            val creative = prefs.getString("creative", null)

            val attrs = mutableMapOf<String, String>()

            // $mediaSource is a RevenueCat reserved attribute for attribution
            attrs["\$mediaSource"] = mediaSource ?: "organic"
            if (campaign != null) attrs["\$campaign"] = campaign
            if (adGroup != null) attrs["\$adGroup"] = adGroup
            if (creative != null) attrs["\$creative"] = creative

            // Custom attributes for our ad-optimizer integration
            attrs["is_new_user"] = isNewUser.toString()
            attrs["auth_method"] = method
            attrs["app_version"] = getAppVersion()

            purchases.setAttributes(attrs)
            Log.d(TAG, "RevenueCat attributes set: mediaSource=${mediaSource ?: "organic"}, campaign=$campaign")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to set RevenueCat attributes", e)
        }
    }

    // ---------------------------------------------------------------------
    // Email / password (Supabase) -> Firebase custom token bridge
    // ---------------------------------------------------------------------

    private fun showAuthError(msg: String?) {
        val tv = findViewById<TextView>(R.id.authError)
        tv.text = msg.orEmpty()
        tv.visibility = if (msg.isNullOrEmpty()) View.GONE else View.VISIBLE
    }

    private fun setEmailBusy(busy: Boolean) {
        emailBusy = busy
        findViewById<ProgressBar>(R.id.authProgress).visibility = if (busy) View.VISIBLE else View.GONE
        val submit = findViewById<Button>(R.id.emailSubmitButton)
        submit.isEnabled = !busy
        submit.text = if (busy) "" else getString(if (createMode) R.string.auth_create else R.string.auth_sign_in)
        findViewById<Button>(R.id.toggleModeButton).isEnabled = !busy
        findViewById<EditText>(R.id.emailInput).isEnabled = !busy
        findViewById<EditText>(R.id.passwordInput).isEnabled = !busy
    }

    private fun applyMode() {
        findViewById<TextView>(R.id.authTitle).setText(if (createMode) R.string.auth_title_create else R.string.auth_title_sign_in)
        findViewById<Button>(R.id.emailSubmitButton).setText(if (createMode) R.string.auth_create else R.string.auth_sign_in)
        findViewById<Button>(R.id.toggleModeButton).setText(if (createMode) R.string.auth_toggle_to_sign_in else R.string.auth_toggle_to_create)
        showAuthError(null)
    }

    private fun setupEmailAuthUi() {
        if (BuildConfig.DEBUG) findViewById<TextView>(R.id.previewHint).visibility = View.VISIBLE
        val password = findViewById<EditText>(R.id.passwordInput)
        findViewById<CheckBox>(R.id.showPasswordCheck).setOnCheckedChangeListener { _, show ->
            password.inputType = InputType.TYPE_CLASS_TEXT or
                if (show) InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD else InputType.TYPE_TEXT_VARIATION_PASSWORD
            password.setSelection(password.text.length)
        }
        findViewById<Button>(R.id.toggleModeButton).setOnClickListener {
            if (!emailBusy) { createMode = !createMode; applyMode() }
        }
        findViewById<Button>(R.id.emailSubmitButton).setOnClickListener { submitEmailAuth() }
        password.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) { submitEmailAuth(); true } else false
        }
    }

    private fun submitEmailAuth() {
        if (emailBusy) return
        val email = findViewById<EditText>(R.id.emailInput).text.toString()
        val pw = findViewById<EditText>(R.id.passwordInput).text.toString()
        val invalid = SupabaseAuthCore.validateInputRes(email, pw)
        if (invalid != null) { showAuthError(getString(invalid)); return }
        showAuthError(null)
        setEmailBusy(true)
        val repo = SupabaseAuth.repository(this)
        val creating = createMode
        lifecycleScope.launch {
            try {
                val done = withContext(Dispatchers.IO) {
                    val session = if (creating) {
                        when (val r = repo.signUp(email, pw)) {
                            is SignUpResult.SignedIn -> r.session
                            SignUpResult.ConfirmationRequired -> null
                        }
                    } else repo.signIn(email, pw)
                    session?.let { it to repo.exchange(it) }
                }
                if (done == null) {
                    setEmailBusy(false)
                    createMode = false
                    applyMode()
                    showAuthError(getString(R.string.auth_confirm_email))
                    return@launch
                }
                finishSupabaseSignIn(done.first, done.second, "email", null)
            } catch (e: AuthException) {
                setEmailBusy(false)
                Log.w(TAG, "email auth failed: ${e.failure}")
                showAuthError(getString(SupabaseAuthCore.userMessageRes(e)))
            } catch (e: Exception) {
                setEmailBusy(false)
                Log.w(TAG, "email auth failed unexpectedly: ${e.javaClass.simpleName}")
                showAuthError(getString(SupabaseAuthCore.userMessageRes(AuthException(AuthFailure.UNKNOWN))))
            }
        }
    }

    private fun signInFirebaseWithCustomToken(token: String, isNew: Boolean, @Suppress("UNUSED_PARAMETER") fromSignUp: Boolean) {
        val firebaseAuth = auth ?: run { setEmailBusy(false); return }
        firebaseAuth.signInWithCustomToken(token).addOnCompleteListener(this) { task ->
            if (task.isSuccessful) {
                completeSignIn("email", isNew)
            } else {
                setEmailBusy(false)
                Log.w(TAG, "signInWithCustomToken failed: ${task.exception?.javaClass?.simpleName}")
                showAuthError(getString(R.string.onb_auth_finish_failed))
            }
        }
    }

    /** Firebase session is gone but a Supabase one is stored: silently re-exchange. */
    private fun trySilentSupabaseRestore() {
        setEmailBusy(true)
        val repo = SupabaseAuth.repository(this)
        lifecycleScope.launch {
            try {
                val ex = withContext(Dispatchers.IO) { repo.silentExchange() }
                val token = ex?.firebaseCustomToken
                if (token == null || auth == null) {
                    setEmailBusy(false)
                } else {
                    signInFirebaseWithCustomToken(token, false, false)
                }
            } catch (e: Exception) {
                // Network/503/etc: fall back to the manual form; stored session is kept for next time.
                setEmailBusy(false)
                val msg = (e as? AuthException)?.let { getString(SupabaseAuthCore.userMessageRes(it)) }
                Log.w(TAG, "silent restore failed: ${(e as? AuthException)?.failure ?: e.javaClass.simpleName}")
                showAuthError(msg)
            }
        }
    }

    fun signOut() {
        auth?.signOut()
        AuthFlag.set(this, false)
        SupabaseAuth.clearSession(this)
        googleSignInClient.signOut().addOnCompleteListener(this) {
            // Restart auth activity
            val intent = Intent(this, AuthActivity::class.java)
            intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
            startActivity(intent)
            finish()
        }
    }
}