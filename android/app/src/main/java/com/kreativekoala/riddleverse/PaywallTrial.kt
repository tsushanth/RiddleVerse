package com.kreativekoala.riddleverse

import com.revenuecat.purchases.models.Period
import com.revenuecat.purchases.models.StoreProduct

/**
 * The free-trial length the paywall shows, read from the offer the purchase will actually use.
 *
 * A package purchase buys the product's RevenueCat default option, which skips offers tagged `rc-ignore-offer` (such as
 * `promo-1month-free`). `subscriptionOptions.freeTrial` does not skip them, so it must not be used for the text.
 */
object PaywallTrial {
    /** Days of the default option's free phase, or null when it has none (or it is not a whole number of days/weeks). */
    fun days(product: StoreProduct): Int? =
        product.defaultOption?.freePhase?.billingPeriod?.let { days(it.unit.name, it.value) }

    /** Trial days for a period; months and years are left out because "N-day" text could not state them exactly. */
    fun days(unit: String, value: Int): Int? = when {
        value <= 0 -> null
        unit == Period.Unit.DAY.name -> value
        unit == Period.Unit.WEEK.name -> value * 7
        else -> null
    }
}
