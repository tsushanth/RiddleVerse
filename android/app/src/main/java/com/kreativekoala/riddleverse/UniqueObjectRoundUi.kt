// UniqueObjectRoundUi.kt
package com.kreativekoala.riddleverse

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kreativekoala.riddleverse.ui.theme.RvError
import com.kreativekoala.riddleverse.ui.theme.RvInk
import com.kreativekoala.riddleverse.ui.theme.RvSuccess
import com.kreativekoala.riddleverse.ui.theme.RvSurfaceRaised
import com.kreativekoala.riddleverse.ui.theme.RvWarning

/** Short message under the board while a Unique Object round is played. */
sealed interface UniqueObjectBanner {
    data class Wrong(val heartsLeft: Int) : UniqueObjectBanner
    data class TimedOut(val heartsLeft: Int) : UniqueObjectBanner
    data object Revealed : UniqueObjectBanner
}

/** Wrong objects fade and get a red ring; the odd one out gets a green ring once the round is over. */
fun Modifier.uniqueObjectMark(mark: UniqueObjectRound.Mark): Modifier = when (mark) {
    UniqueObjectRound.Mark.WRONG -> this
        .testTag("unique_mark_wrong")
        .border(3.dp, RvError, RoundedCornerShape(12.dp))
        .alpha(0.35f)
    UniqueObjectRound.Mark.CORRECT -> this
        .testTag("unique_mark_correct")
        .border(4.dp, RvSuccess, RoundedCornerShape(12.dp))
    UniqueObjectRound.Mark.NONE -> this
}

@Composable
fun UniqueObjectBannerCard(banner: UniqueObjectBanner?, modifier: Modifier = Modifier) {
    AnimatedVisibility(
        visible = banner != null,
        enter = slideInVertically() + fadeIn(),
        exit = slideOutVertically() + fadeOut(),
        modifier = modifier
    ) {
        val shown = banner ?: return@AnimatedVisibility
        val edge = when (shown) {
            is UniqueObjectBanner.Wrong -> RvError
            is UniqueObjectBanner.TimedOut -> RvWarning
            UniqueObjectBanner.Revealed -> RvSuccess
        }
        Card(
            modifier = Modifier
                .widthIn(max = 720.dp)
                .fillMaxWidth()
                .padding(16.dp)
                .testTag("unique_banner"),
            colors = CardDefaults.cardColors(containerColor = RvSurfaceRaised),
            border = BorderStroke(2.dp, edge)
        ) {
            Column(
                modifier = Modifier.padding(12.dp).fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                val title = when (shown) {
                    is UniqueObjectBanner.Wrong -> stringResource(R.string.uo_not_the_odd_one)
                    is UniqueObjectBanner.TimedOut -> stringResource(R.string.uo_times_up_heart)
                    UniqueObjectBanner.Revealed -> stringResource(R.string.uo_out_of_hearts_reveal)
                }
                Text(
                    text = title,
                    color = RvInk,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center
                )
                val hearts = when (shown) {
                    is UniqueObjectBanner.Wrong -> shown.heartsLeft
                    is UniqueObjectBanner.TimedOut -> shown.heartsLeft
                    UniqueObjectBanner.Revealed -> null
                }
                if (hearts != null) {
                    Text(
                        text = stringResource(R.string.xa_keep_looking_hearts, hearts),
                        color = RvInk,
                        fontSize = 14.sp,
                        textAlign = TextAlign.Center
                    )
                }
            }
        }
    }
}
