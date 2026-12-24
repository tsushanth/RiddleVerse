package com.kreativekoala.riddleverse

/**
 * Where a picture drawn with ContentScale.Fit actually sits inside its box, and how a tap in the box maps to a point on the
 * picture. Find Object, Find It (Waldo) and Find Differences store object positions as percentages of the PICTURE, but the
 * picture is letterboxed (bars top/bottom) or pillarboxed (bars left/right) whenever the box and the picture have different
 * shapes, so a tap measured against the box lands somewhere else on the picture.
 *
 * Pure Kotlin (no Android types) so it is unit-tested on the JVM: ImageFitTest.
 */
data class FitRect(val left: Float, val top: Float, val width: Float, val height: Float) {
    val right: Float get() = left + width
    val bottom: Float get() = top + height
}

object ImageFit {
    /**
     * The rectangle the picture fills inside a [boxWidth] x [boxHeight] box under ContentScale.Fit (centred, aspect kept,
     * scaled up or down to touch two sides). When the picture's size is not known yet (<= 0), the whole box.
     */
    fun rect(boxWidth: Float, boxHeight: Float, imageWidth: Float, imageHeight: Float): FitRect {
        if (boxWidth <= 0f || boxHeight <= 0f) return FitRect(0f, 0f, boxWidth.coerceAtLeast(0f), boxHeight.coerceAtLeast(0f))
        if (imageWidth <= 0f || imageHeight <= 0f || !imageWidth.isFinite() || !imageHeight.isFinite()) {
            return FitRect(0f, 0f, boxWidth, boxHeight)
        }
        val s = minOf(boxWidth / imageWidth, boxHeight / imageHeight)
        val w = imageWidth * s
        val h = imageHeight * s
        return FitRect((boxWidth - w) / 2f, (boxHeight - h) / 2f, w, h)
    }

    /** True when a point in box coordinates is on the picture (not on a bar). */
    fun contains(rect: FitRect, x: Float, y: Float): Boolean =
        x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom

    /** A box point as a point relative to the picture's top-left corner (picture pixels as drawn), or null on a bar. */
    fun toPicture(rect: FitRect, x: Float, y: Float): Pair<Float, Float>? =
        if (contains(rect, x, y)) (x - rect.left) to (y - rect.top) else null

    /** A box point as percentages (0..100) of the picture, or null on a bar. */
    fun toPercent(rect: FitRect, x: Float, y: Float): Pair<Float, Float>? =
        if (contains(rect, x, y) && rect.width > 0f && rect.height > 0f) {
            ((x - rect.left) / rect.width * 100f) to ((y - rect.top) / rect.height * 100f)
        } else null

    /** Percentages of the picture as a box point (for drawing markers and hints on the picture). */
    fun fromPercent(rect: FitRect, xPercent: Float, yPercent: Float): Pair<Float, Float> =
        (rect.left + xPercent / 100f * rect.width) to (rect.top + yPercent / 100f * rect.height)

    /**
     * The picture's size to use: the loaded bitmap's own size when known (Coil painter intrinsic size), else the size the
     * puzzle data states, else unknown (0 x 0, which makes [rect] use the whole box).
     */
    fun pictureSize(intrinsicWidth: Float, intrinsicHeight: Float, statedWidth: Int, statedHeight: Int): Pair<Float, Float> = when {
        intrinsicWidth.isFinite() && intrinsicHeight.isFinite() && intrinsicWidth > 0f && intrinsicHeight > 0f -> intrinsicWidth to intrinsicHeight
        statedWidth > 0 && statedHeight > 0 -> statedWidth.toFloat() to statedHeight.toFloat()
        else -> 0f to 0f
    }
}
