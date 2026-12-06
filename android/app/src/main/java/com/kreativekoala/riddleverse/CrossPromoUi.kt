package com.kreativekoala.riddleverse

import androidx.activity.ComponentActivity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.kreativekoala.riddleverse.ui.theme.RvInk
import com.kreativekoala.riddleverse.ui.theme.RvInkSoft
import com.kreativekoala.riddleverse.ui.theme.RvOnTone
import com.kreativekoala.riddleverse.ui.theme.RvOutline
import com.kreativekoala.riddleverse.ui.theme.RvSurfaceRaised
import com.kreativekoala.riddleverse.ui.theme.RvViolet
import kotlinx.coroutines.delay

/** How long the slot waits after the result screen settles, so it never lands on top of the Play review ask (asked 1.5 s after resume). */
private const val RESULT_CARD_DELAY_MS = 2_500L

/**
 * One gated "More from us" card at the bottom of the result screen, below every other ask. Draws nothing unless the server
 * config is on and every rule in [PromoRules.resultCard] holds. The caller passes [allowed] = false when this result already
 * carries another ask (reminder offer, account nudge), for a subscriber, or when nothing was solved.
 *
 * The card is chosen once per result (saved across rotation) and counts as shown only after it has been on screen while this
 * activity is resumed (so not while the Play review sheet is in front). It never overlaps the navigation buttons: it is an
 * ordinary item in the scrolling column and carries its own label so it cannot be mistaken for a system element.
 */
@Composable
fun CrossPromoResultCard(allowed: Boolean, modifier: Modifier = Modifier) {
    if (!allowed) return
    val context = LocalContext.current
    val heightDp = LocalConfiguration.current.screenHeightDp
    // "" = no card for this result (rememberSaveable needs a non-null value).
    val cardId: String = rememberSaveable { CrossPromo.resultCard(context, subscriber = false, viewportHeightDp = heightDp)?.id ?: "" }
    val card = remember(cardId) { if (cardId.isEmpty()) null else CrossPromo.resultCardById(context, cardId) } ?: return
    var ready by rememberSaveable { mutableStateOf(false) }
    var recorded by rememberSaveable { mutableStateOf(false) }
    var dismissed by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(card.id) { if (!ready) { delay(RESULT_CARD_DELAY_MS); ready = true } }
    val activity = context as? ComponentActivity
    LaunchedEffect(card.id, ready) {
        if (ready && !recorded && activity != null) {
            activity.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                if (!recorded) { recorded = true; CrossPromo.recordCardShown(context, card) }
            }
        }
    }
    if (!ready || dismissed) return
    PromoCardBody(
        card = card, modifier = modifier,
        onOpen = { CrossPromo.open(context, card, PromoLimits.SURFACE_RESULT) },
        onDismiss = { dismissed = true; CrossPromo.dismissCard(context, card) },
    )
}

@Composable
private fun PromoCardBody(card: PromoCard, modifier: Modifier, onOpen: () -> Unit, onDismiss: () -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth().clickable(onClick = onOpen),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = RvSurfaceRaised),
        border = BorderStroke(2.dp, RvOutline),
    ) {
        Column(Modifier.padding(start = 16.dp, top = 8.dp, end = 8.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text(card.label ?: stringResource(R.string.promo_more_from_us), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = RvInkSoft)
                Box(Modifier.size(40.dp).clip(RoundedCornerShape(50)).clickable(onClick = onDismiss), contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.Close, contentDescription = stringResource(R.string.promo_dismiss), tint = RvInkSoft, modifier = Modifier.size(18.dp))
                }
            }
            Text(card.title, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = RvInk, modifier = Modifier.padding(end = 8.dp))
            Text(card.body, fontSize = 13.sp, color = RvInkSoft, modifier = Modifier.padding(end = 8.dp))
            Text(
                card.cta,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(RvViolet).padding(horizontal = 16.dp, vertical = 8.dp),
                fontSize = 14.sp, fontWeight = FontWeight.ExtraBold, color = RvOnTone,
            )
        }
    }
}

/**
 * Settings: the "More from us" list. [cards] is read once by the caller; an empty list means the caller adds no section at
 * all. Each row is a plain link to that app's Play listing. Rows are counted as shown at most once per promo per day.
 */
@Composable
fun MoreFromUsSection(cards: List<PromoCard>) {
    val context = LocalContext.current
    LaunchedEffect(cards.map { it.id }) { CrossPromo.recordSettingsShown(context, cards) }
    SettingsSection(title = stringResource(R.string.promo_more_from_us)) {
        Column {
            cards.forEachIndexed { i, card ->
                if (i > 0) HorizontalDivider(modifier = Modifier.padding(start = 50.dp))
                SettingsRow(
                    icon = Icons.Default.Apps,
                    title = card.title,
                    subtitle = card.body,
                    onClick = { CrossPromo.open(context, card, PromoLimits.SURFACE_SETTINGS) },
                )
            }
        }
    }
}
