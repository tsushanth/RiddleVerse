package com.kreativekoala.riddleverse

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.kreativekoala.paywallkit.manager.ExperimentManager
import com.kreativekoala.paywallkit.models.PaywallFeature
import com.kreativekoala.paywallkit.models.PaywallProduct
import com.kreativekoala.paywallkit.models.PaywallTheme
import com.kreativekoala.paywallkit.models.PrimaryTemplate
import com.kreativekoala.paywallkit.view.PaywallView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Settings > Upgrade crashed with "Vertically scrollable component was measured with an infinity maximum height
 * constraints": SettingsTab is a scrolling column and the paywall (verticalScroll templates) was composed inline in it.
 * These tests render the paywall the way Settings does, with and without the window the fix puts it in.
 */
class UpgradePaywallLayoutTest : LayoutMatrixBase() {

    @Before fun initPaywallKit() {
        ExperimentManager.init(ApplicationProvider.getApplicationContext())
    }

    private val products = listOf(
        PaywallProduct("rv_monthly", "$4.99", 4.99, "USD", null, PaywallProduct.Period.MONTHLY),
        PaywallProduct("rv_yearly", "$29.99", 29.99, "USD", 3, PaywallProduct.Period.YEARLY)
    )

    @Composable private fun paywall(onDismiss: () -> Unit = {}) = PaywallView(
        appId = "riddleverse",
        appName = "RiddleVerse",
        features = listOf(PaywallFeature("✨", "Unlimited Games", "Create without limits")),
        products = products,
        theme = PaywallTheme(),
        showWinback = false,
        isDismissible = true,
        onPurchase = {},
        onRestore = {},
        onDismiss = onDismiss
    )

    private fun causes(t: Throwable): Sequence<Throwable> = generateSequence(t) { it.cause }

    /** Reproduction: the paywall inline in a scrolling column, as Settings did before the fix. */
    @Test fun inlineInAScrollingColumnCrashesWithInfiniteHeight() {
        var thrown: Throwable? = null
        try {
            render {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { paywall() }
            }
            compose.waitForIdle()
        } catch (t: Throwable) {
            thrown = t
        }
        val found = thrown?.let { t -> causes(t).any { it is IllegalStateException && it.message.orEmpty().contains("infinity maximum height") } } ?: false
        assertTrue("expected the infinite-height crash, got: $thrown", found)
    }

    /** The fix: a paywall hosted in [PaywallWindow] composes inside a scrolling column, for each primary template. */
    private fun renderedInWindow(template: PrimaryTemplate) {
        ExperimentManager.overridePrimaryTemplate(template)
        render {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                PaywallWindow(onDismissRequest = {}) { paywall() }
            }
        }
        compose.waitForIdle()
        // some of the paywall's own text is on screen
        val shown = listOf("$4.99", "$29.99", "Unlimited Games").any {
            compose.onAllNodesWithText(it, substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        assertTrue("template $template rendered nothing", shown)
    }

    @Test fun inPaywallWindow_anchorDecoy() = renderedInWindow(PrimaryTemplate.ANCHOR_DECOY)
    @Test fun inPaywallWindow_valueStack() = renderedInWindow(PrimaryTemplate.VALUE_STACK)
    @Test fun inPaywallWindow_socialProof() = renderedInWindow(PrimaryTemplate.SOCIAL_PROOF)
    @Test fun inPaywallWindow_softCommitment() = renderedInWindow(PrimaryTemplate.SOFT_COMMITMENT)
    @Test fun inPaywallWindow_nowOrNever() = renderedInWindow(PrimaryTemplate.NOW_OR_NEVER)
    @Test fun inPaywallWindow_trialGate() = renderedInWindow(PrimaryTemplate.TRIAL_GATE)
    @Test fun inPaywallWindow_freeTrialFunnel() = renderedInWindow(PrimaryTemplate.FREE_TRIAL_FUNNEL)

    /**
     * The bug: the paywall's last button sat under the 3-button navigation bar. With a navigation bar inset of 48dp the
     * window content must end 48dp above the bottom of the screen (and a 24dp side inset narrows it from the left).
     */
    @Test fun paywallWindowContentStaysClearOfTheNavigationBar() {
        render {
            Box(Modifier.fillMaxSize().testTag("screen")) {
                PaywallWindowContent(insets = WindowInsets(left = 24.dp, bottom = 48.dp)) {
                    Box(Modifier.fillMaxSize().testTag("content"))
                }
            }
        }
        compose.waitForIdle()
        val screen = compose.onNodeWithTag("screen").getUnclippedBoundsInRoot()
        val content = compose.onNodeWithTag("content").getUnclippedBoundsInRoot()
        assertEquals(screen.bottom - 48.dp, content.bottom)
        assertEquals(screen.left + 24.dp, content.left)
        assertEquals(screen.top, content.top)
    }

    @Test fun unavailableDialogOffersRetryAndClose() {
        var retried = 0
        var closed = 0
        render { PaywallUnavailableDialog(onRetry = { retried++ }, onDismiss = { closed++ }) }
        compose.onNodeWithText("Try Again").assertIsDisplayed().performClick()
        compose.onNodeWithText("Close").assertIsDisplayed().performClick()
        assertEquals(1, retried)
        assertEquals(1, closed)
    }
}
