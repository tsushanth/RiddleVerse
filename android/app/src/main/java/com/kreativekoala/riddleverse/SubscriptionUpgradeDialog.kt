package com.kreativekoala.riddleverse

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Brush
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.kreativekoala.riddleverse.ui.theme.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import com.revenuecat.purchases.CustomerInfo
import com.revenuecat.purchases.Offering
import com.revenuecat.purchases.Purchases
import com.revenuecat.purchases.interfaces.ReceiveOfferingsCallback

import com.revenuecat.purchases.models.StoreTransaction
import com.revenuecat.purchases.ui.revenuecatui.PaywallDialog
import com.revenuecat.purchases.ui.revenuecatui.PaywallDialogOptions
import com.revenuecat.purchases.ui.revenuecatui.PaywallListener
import com.kreativekoala.paywallkit.models.PaywallFeature
import com.kreativekoala.paywallkit.models.PaywallProduct
import com.kreativekoala.paywallkit.models.PaywallTheme
import com.kreativekoala.paywallkit.view.PaywallView
import com.revenuecat.purchases.ui.revenuecatui.customercenter.CustomerCenter
import com.revenuecat.purchases.ui.revenuecatui.customercenter.CustomerCenterOptions
import com.revenuecat.purchases.customercenter.CustomerCenterListener

// MARK: - Main Subscription Upgrade Dialog (PaywallKit)
@Composable
fun SubscriptionUpgradeDialog(
    targetTier: SubscriptionTier = SubscriptionTier.PREMIUM,
    limitInfo: RegenerationLimitManager.LimitInfo? = null,
    puzzleType: String? = null,
    paywallContext: String = "default",
    onDismiss: () -> Unit,
    onUpgrade: (SubscriptionTier) -> Unit,
    subscriptionManager: SubscriptionManager = SubscriptionManager.getInstance(LocalContext.current)
) {
    val analyticsManager = AnalyticsManager.getInstance()
    val context = LocalContext.current
    val activity = context as? Activity
    val packages = subscriptionManager.availablePackages
    val purchaseState = subscriptionManager.purchaseState

    LaunchedEffect(Unit) {
        // Tag subscriber with paywall context for RC targeting/analytics
        RevenueCatBootstrap.whenReady { it.setAttributes(
            mapOf(
                "last_paywall_source" to paywallContext,
                "last_paywall_date" to java.text.SimpleDateFormat(
                    "yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US
                ).apply { timeZone = java.util.TimeZone.getTimeZone("UTC") }
                    .format(java.util.Date())
            )
        ) }
        analyticsManager?.track(
            AnalyticsEvent.subscriptionDialogOpen(
                targetTier = targetTier.value,
                triggerReason = when {
                    limitInfo != null -> "limit_reached"
                    else -> paywallContext
                },
                puzzleType = puzzleType,
                isOverLimits = limitInfo?.let { it.dailyUsed >= it.dailyLimit } ?: false
            )
        )
    }

    // Detect purchase success
    LaunchedEffect(purchaseState) {
        if (purchaseState is PurchaseState.Success) {
            subscriptionManager.clearLimitsAfterUpgrade()
            onUpgrade(subscriptionManager.currentTier)
        }
    }

    // Packages can legitimately never arrive (offline, no current offering, store unavailable): show a
    // retry state instead of spinning forever.
    var loadTimedOut by remember { mutableStateOf(false) }
    var loadAttempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(loadAttempt) {
        loadTimedOut = false
        delay(PAYWALL_LOAD_TIMEOUT_MS)
        loadTimedOut = true
    }
    when (paywallLoadState(packages.size, subscriptionManager.offeringsLoadFinished, loadTimedOut)) {
        PaywallLoad.LOADING -> {
            Dialog(onDismissRequest = onDismiss) {
                Box(
                    modifier = Modifier
                        .background(RvCanvas, RoundedCornerShape(24.dp))
                        .padding(48.dp),
                    contentAlignment = Alignment.Center
                ) {
                    CircularProgressIndicator(color = RvViolet)
                }
            }
            return
        }
        PaywallLoad.UNAVAILABLE -> {
            PaywallUnavailableDialog(
                onRetry = {
                    subscriptionManager.loadProducts()
                    loadAttempt++
                },
                onDismiss = onDismiss
            )
            return
        }
        PaywallLoad.READY -> Unit
    }

    val paywallProducts = packages.map { pkg ->
        PaywallProduct(
            id = pkg.product.id,
            localizedPrice = pkg.product.price.formatted,
            price = pkg.product.price.amountMicros / 1_000_000.0,
            currencyCode = pkg.product.price.currencyCode,
            trialDays = pkg.product.subscriptionOptions?.freeTrial?.let { 3 },
            period = when (pkg.packageType) {
                com.revenuecat.purchases.PackageType.WEEKLY -> PaywallProduct.Period.WEEKLY
                com.revenuecat.purchases.PackageType.MONTHLY -> PaywallProduct.Period.MONTHLY
                com.revenuecat.purchases.PackageType.ANNUAL -> PaywallProduct.Period.YEARLY
                else -> PaywallProduct.Period.MONTHLY
            }
        )
    }

    // PaywallView reads ExperimentManager (initialised on the startup thread): make sure it is, whatever the timing.
    AppStartup.ensureExperimentManager()
    PaywallWindow(onDismissRequest = {
        analyticsManager?.track(
            AnalyticsEvent.subscriptionDialogDismissed(
                targetTier = targetTier.value,
                dismissReason = "back",
                timeOnDialog = 0L
            )
        )
        onDismiss()
    }) {
        PaywallView(
            appId = "riddleverse",
            appName = "RiddleVerse",
            features = listOf(
                PaywallFeature("\u2728", stringResource(R.string.home_paywall_unlimited_title), stringResource(R.string.home_paywall_unlimited_desc)),
                PaywallFeature("\uD83C\uDFAF", stringResource(R.string.home_paywall_play_all_title), stringResource(R.string.home_paywall_play_all_desc)),
                PaywallFeature("\u26A1", stringResource(R.string.home_paywall_speed_title), stringResource(R.string.home_paywall_speed_desc)),
                PaywallFeature("\uD83D\uDCB0", stringResource(R.string.home_paywall_share_title), stringResource(R.string.home_paywall_share_desc)),
                PaywallFeature("\uD83C\uDFC6", stringResource(R.string.home_paywall_leaderboards_title), stringResource(R.string.home_paywall_leaderboards_desc))
            ),
            products = paywallProducts,
            theme = PaywallTheme(accent = RvViolet, accent2 = RvSky),
            showWinback = true,
            isDismissible = true,
            onPurchase = { productId ->
                val pkg = packages.firstOrNull { it.product.id == productId }
                if (pkg != null && activity != null) {
                    subscriptionManager.purchasePackage(activity, pkg)
                }
            },
            onRestore = { subscriptionManager.restorePurchases() },
            onRedeemCode = {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/redeem?code=promo-1month-free"))
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try { activity?.startActivity(intent) } catch (_: Exception) {}
            },
            onDismiss = {
                analyticsManager?.track(
                    AnalyticsEvent.subscriptionDialogDismissed(
                        targetTier = targetTier.value,
                        dismissReason = "user_close",
                        timeOnDialog = 0L
                    )
                )
                onDismiss()
            }
        )
    }
}

/**
 * Hosts a PaywallKit paywall in its own full-screen window. PaywallKit templates scroll vertically, so composing one
 * inline inside a scrolling parent (the Settings tab) measures it with unbounded height and crashes with
 * "Vertically scrollable component was measured with an infinity maximum height constraints". A dialog window always
 * hands its content bounded, screen-sized constraints, wherever the caller sits in the tree.
 */
@Composable
internal fun PaywallWindow(onDismissRequest: () -> Unit, content: @Composable () -> Unit) {
    // Read the insets here, from the activity's window: inside the dialog's own window they are all 0 (verified on a
    // Samsung S22 with 3-button navigation), so a navigationBarsPadding() inside the dialog does nothing.
    val insets = PaywallWindowInsets
    Dialog(
        onDismissRequest = onDismissRequest,
        properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false)
    ) {
        PaywallWindowContent(insets = insets, content = content)
    }
}

/**
 * The paywall's window is edge-to-edge (targetSdk 36), so it extends under the navigation bar. PaywallKit's templates
 * only pad for the status bar, which left the last button ("NO THANKS") under the 3-button navigation bar where a tap
 * went to Home. Keep the content clear of the navigation bar (bottom on 3-button/gesture nav, the side in landscape)
 * and of a side display cutout. The strip behind the bar is the paywall's own dark background, not white.
 * The insets must come from the activity window (see [PaywallWindow]); the dialog window itself reports none.
 */
internal val PaywallWindowInsets: WindowInsets
    @Composable get() = WindowInsets.navigationBars.union(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))

@Composable
internal fun PaywallWindowContent(
    insets: WindowInsets,
    content: @Composable () -> Unit
) {
    Box(Modifier.fillMaxSize().background(PaywallBarStripColor).windowInsetsPadding(insets)) { content() }
}

/** Matches PaywallTheme's default dark background that nearly all PaywallKit templates draw. */
private val PaywallBarStripColor = Color(0xFF0A0A0F)

@Composable
internal fun PaywallUnavailableDialog(onRetry: () -> Unit, onDismiss: () -> Unit) {
    Dialog(onDismissRequest = onDismiss) {
        Box(
            modifier = Modifier
                .background(RvCanvas, RoundedCornerShape(24.dp))
                .padding(32.dp),
            contentAlignment = Alignment.Center
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(stringResource(R.string.create_err_unreachable), color = RvInk, fontSize = 15.sp)
                Spacer(modifier = Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    TextButton(onClick = onDismiss) { Text(stringResource(R.string.close)) }
                    Button(
                        onClick = onRetry,
                        colors = ButtonDefaults.buttonColors(containerColor = RvViolet)
                    ) { Text(stringResource(R.string.try_again)) }
                }
            }
        }
    }
}

// MARK: - Subscription Status Bar
@Composable
fun SubscriptionStatusBar(
    subscriptionManager: SubscriptionManager = SubscriptionManager.getInstance(LocalContext.current),
    onUpgradeClick: () -> Unit
) {
    if (subscriptionManager.currentTier == SubscriptionTier.FREE) {
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            colors = CardDefaults.cardColors(
                containerColor = RvMint.copy(alpha = 0.1f)
            )
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = stringResource(R.string.enjoying_app),
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                        color = RvInk
                    )
                    Text(
                        text = stringResource(R.string.upgrade_for_unlimited),
                        fontSize = 12.sp,
                        color = RvInkSoft
                    )
                }

                Button(
                    onClick = onUpgradeClick,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = RvMint
                    )
                ) {
                    Text(stringResource(R.string.upgrade), fontSize = 12.sp)
                }
            }
        }
    }
}

// MARK: - Enhanced RegenerationLimitCard Integration
@Composable
fun EnhancedRegenerationLimitCard(
    puzzleType: String,
    limitInfo: RegenerationLimitManager.LimitInfo,
    subscriptionManager: SubscriptionManager = SubscriptionManager.getInstance(LocalContext.current),
    onDismiss: () -> Unit,
    onUpgrade: (SubscriptionTier) -> Unit
) {
    RegenerationLimitCard(
        puzzleType = puzzleType,
        limitInfo = limitInfo,
        onDismiss = onDismiss,
        onUpgrade = {
            val suggestedTier = when {
                limitInfo.monthlyUsed > 100 -> SubscriptionTier.PREMIUM_YEARLY
                else -> SubscriptionTier.PREMIUM_YEARLY
            }
            onUpgrade(suggestedTier)
        }
    )
}

// MARK: - Utility Composable for Easy Integration
@Composable
fun ShowUpgradeDialogWhenNeeded(
    puzzleType: String,
    subscriptionManager: SubscriptionManager = SubscriptionManager.getInstance(LocalContext.current)
) {
    val limitManager = RegenerationLimitManager.getInstance(LocalContext.current)
    var showDialog by remember { mutableStateOf(false) }
    var limitInfo by remember { mutableStateOf<RegenerationLimitManager.LimitInfo?>(null) }

    LaunchedEffect(puzzleType) {
        val info = limitManager.getLimitInfo(puzzleType)
        if (info != null && subscriptionManager.currentTier == SubscriptionTier.FREE) {
            limitInfo = info
            showDialog = true
        }
    }

    if (showDialog && limitInfo != null) {
        SubscriptionUpgradeDialog(
            targetTier = SubscriptionTier.PREMIUM_YEARLY,
            limitInfo = limitInfo,
            puzzleType = puzzleType,
            onDismiss = { showDialog = false },
            onUpgrade = { showDialog = false }
        )
    }
}

// MARK: - Coin Store Dialog (uses RC "coins" offering)
@Composable
fun CoinStoreDialog(onDismiss: () -> Unit) {
    var coinsOffering by remember { mutableStateOf<Offering?>(null) }
    var offeringFetchDone by remember { mutableStateOf(false) }
    val mainHandler = remember { Handler(Looper.getMainLooper()) }

    LaunchedEffect(Unit) {
        RevenueCatBootstrap.instance.getOfferings(object : ReceiveOfferingsCallback {
            override fun onReceived(offerings: com.revenuecat.purchases.Offerings) {
                mainHandler.post {
                    coinsOffering = offerings.all["coins"]
                    offeringFetchDone = true
                }
            }
            override fun onError(error: com.revenuecat.purchases.PurchasesError) {
                Log.e("CoinStore", "Offerings error: ${error.message}")
                mainHandler.post { offeringFetchDone = true }
            }
        })
    }

    // Show loading while fetching
    if (!offeringFetchDone) {
        androidx.compose.ui.window.Dialog(onDismissRequest = onDismiss) {
            Box(
                modifier = Modifier
                    .background(RvCanvas, RoundedCornerShape(24.dp))
                    .padding(48.dp),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(color = RvViolet)
            }
        }
        return
    }

    // Show error if offering not found
    if (coinsOffering == null) {
        androidx.compose.ui.window.Dialog(onDismissRequest = onDismiss) {
            Box(
                modifier = Modifier
                    .background(RvCanvas, RoundedCornerShape(24.dp))
                    .padding(32.dp),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(stringResource(R.string.home_coin_packages_error), color = RvInk, fontSize = 15.sp)
                    Spacer(modifier = Modifier.height(16.dp))
                    Button(
                        onClick = onDismiss,
                        colors = ButtonDefaults.buttonColors(containerColor = RvViolet)
                    ) { Text(stringResource(R.string.close)) }
                }
            }
        }
        return
    }

    PaywallDialog(
        PaywallDialogOptions.Builder()
            .setOffering(coinsOffering)
            .setDismissRequest { onDismiss() }
            .setListener(object : PaywallListener {
                override fun onPurchaseCompleted(customerInfo: CustomerInfo, storeTransaction: StoreTransaction) {
                    val coinManager = CoinManager.shared
                    val pack = CoinManager.COIN_PACKS.firstOrNull { storeTransaction.productIds.contains(it.productId) }
                    if (pack != null) {
                        coinManager.fetchBalance()
                    }
                    onDismiss()
                }
                override fun onRestoreCompleted(customerInfo: CustomerInfo) {
                    CoinManager.shared.fetchBalance()
                    onDismiss()
                }
                override fun onPurchaseError(error: com.revenuecat.purchases.PurchasesError) {}
                override fun onPurchaseCancelled() {}
                override fun onRestoreError(error: com.revenuecat.purchases.PurchasesError) {}
            })
            .build()
    )
}

// MARK: - Coin Purchase Section (for Settings screen)
@Composable
fun CoinPurchaseSection() {
    val context = LocalContext.current
    val coinManager = remember { CoinManager.shared }
    var showCoinStore by remember { mutableStateOf(false) }

    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = RvSurface),
        border = androidx.compose.foundation.BorderStroke(2.dp, RvOutline),
        shape = RoundedCornerShape(20.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                    Text("💰", fontSize = 24.sp)
                    Spacer(modifier = Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(stringResource(R.string.common_coins), fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = RvInk)
                        Text(stringResource(R.string.home_coin_balance, coinManager.balance), fontSize = 14.sp, color = RvSunEdge)
                    }
                }
                Button(
                    onClick = { showCoinStore = true },
                    colors = ButtonDefaults.buttonColors(containerColor = RvViolet),
                    shape = RoundedCornerShape(20.dp)
                ) {
                    Text(stringResource(R.string.buy_coins), fontSize = 12.sp, maxLines = 1, softWrap = false)
                }
            }
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                stringResource(R.string.home_coin_spend_hint),
                fontSize = 12.sp, color = RvInkSoft
            )
        }
    }

    if (showCoinStore) {
        CoinStoreDialog(onDismiss = { showCoinStore = false })
    }
}

// MARK: - Hard Paywall Gate (non-dismissible, shown after FREE_OPEN_LIMIT app opens)
object PaywallConstants {
    const val FREE_OPEN_LIMIT = 5
    private const val PREF_NAME = "hard_paywall_prefs"
    private const val PREF_SESSION_OPEN_COUNT = "session_open_count"
    private const val PREF_LAST_SESSION_ID = "last_session_id"

    /**
     * Increments app open count once per cold-start session.
     * Returns the new total open count.
     */
    fun incrementAppOpenCount(context: android.content.Context, sessionId: String): Int {
        val prefs = context.getSharedPreferences(PREF_NAME, android.content.Context.MODE_PRIVATE)
        val lastSessionId = prefs.getString(PREF_LAST_SESSION_ID, null)

        // Only increment if this is a new session (cold start)
        if (lastSessionId != sessionId) {
            val currentCount = prefs.getInt(PREF_SESSION_OPEN_COUNT, 0)
            prefs.edit()
                .putInt(PREF_SESSION_OPEN_COUNT, currentCount + 1)
                .putString(PREF_LAST_SESSION_ID, sessionId)
                .apply()
            Log.d("HardPaywall", "App open count incremented to: ${currentCount + 1}")
            return currentCount + 1
        }

        return prefs.getInt(PREF_SESSION_OPEN_COUNT, 0)
    }

    fun getAppOpenCount(context: android.content.Context): Int {
        val prefs = context.getSharedPreferences(PREF_NAME, android.content.Context.MODE_PRIVATE)
        return prefs.getInt(PREF_SESSION_OPEN_COUNT, 0)
    }
}

/**
 * Hard paywall — PaywallKit UI.
 * isDismissible = true when onDismiss is provided, false otherwise.
 */
@Composable
fun HardPaywallGate(
    onSubscribed: () -> Unit,
    onDismiss: (() -> Unit)? = null,
    subscriptionManager: SubscriptionManager = SubscriptionManager.getInstance(LocalContext.current)
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val packages = subscriptionManager.availablePackages
    val purchaseState = subscriptionManager.purchaseState

    LaunchedEffect(purchaseState) {
        if (purchaseState is PurchaseState.Success) {
            subscriptionManager.clearLimitsAfterUpgrade()
            onSubscribed()
        }
    }

    if (packages.isEmpty()) {
        Box(
            modifier = Modifier.fillMaxSize().background(RvCanvas),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator(color = RvViolet)
        }
        return
    }

    val paywallProducts = packages.map { pkg ->
        PaywallProduct(
            id = pkg.product.id,
            localizedPrice = pkg.product.price.formatted,
            price = pkg.product.price.amountMicros / 1_000_000.0,
            currencyCode = pkg.product.price.currencyCode,
            trialDays = pkg.product.subscriptionOptions?.freeTrial?.let { 3 },
            period = when (pkg.packageType) {
                com.revenuecat.purchases.PackageType.WEEKLY -> PaywallProduct.Period.WEEKLY
                com.revenuecat.purchases.PackageType.MONTHLY -> PaywallProduct.Period.MONTHLY
                com.revenuecat.purchases.PackageType.ANNUAL -> PaywallProduct.Period.YEARLY
                else -> PaywallProduct.Period.MONTHLY
            }
        )
    }

    // PaywallView reads ExperimentManager (initialised on the startup thread): make sure it is, whatever the timing.
    AppStartup.ensureExperimentManager()
    PaywallView(
        appId = "riddleverse",
        appName = "RiddleVerse",
        features = listOf(
            PaywallFeature("\u2728", stringResource(R.string.home_paywall_unlimited_title), stringResource(R.string.home_paywall_unlimited_desc)),
            PaywallFeature("\uD83C\uDFAF", stringResource(R.string.home_paywall_play_all_title), stringResource(R.string.home_paywall_play_all_desc)),
            PaywallFeature("\u26A1", stringResource(R.string.home_paywall_speed_title), stringResource(R.string.home_paywall_speed_desc)),
            PaywallFeature("\uD83D\uDCB0", stringResource(R.string.home_paywall_share_title), stringResource(R.string.home_paywall_share_desc)),
            PaywallFeature("\uD83C\uDFC6", stringResource(R.string.home_paywall_leaderboards_title), stringResource(R.string.home_paywall_leaderboards_desc))
        ),
        products = paywallProducts,
        theme = PaywallTheme(accent = RvViolet, accent2 = RvSky),
        showWinback = false,
        isDismissible = onDismiss != null,
        onPurchase = { productId ->
            val pkg = packages.firstOrNull { it.product.id == productId }
            if (pkg != null && activity != null) {
                subscriptionManager.purchasePackage(activity, pkg)
            }
        },
        onRestore = { subscriptionManager.restorePurchases() },
        onRedeemCode = {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/redeem?code=promo-1month-free"))
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try { activity?.startActivity(intent) } catch (_: Exception) {}
        },
        onDismiss = { onDismiss?.invoke() }
    )
}


// MARK: - Customer Center (Subscription Management & Win-Back)
@Composable
fun CustomerCenterDialog(
    onDismiss: () -> Unit
) {
    val appContext = LocalContext.current.applicationContext
    // RevenueCat shows the cancel survey but keeps no readable copy of the answer, so record the picked option ourselves.
    val options = remember {
        CustomerCenterOptions.Builder()
            .setListener(object : CustomerCenterListener {
                override fun onFeedbackSurveyCompleted(feedbackSurveyOptionId: String) {
                    com.kreativekoala.riddleverse.lifecycle.FeedbackSignals.onCancelSurveyCompleted(appContext, feedbackSurveyOptionId)
                }
            })
            .build()
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {},
        text = {
            CustomerCenter(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(500.dp),
                options = options,
                onDismiss = onDismiss
            )
        }
    )
}
