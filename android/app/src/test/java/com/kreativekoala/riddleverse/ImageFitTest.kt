package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ImageFitTest {
    private val eps = 0.001f

    private fun assertRect(r: FitRect, l: Float, t: Float, w: Float, h: Float) {
        assertEquals(l, r.left, eps); assertEquals(t, r.top, eps); assertEquals(w, r.width, eps); assertEquals(h, r.height, eps)
    }

    @Test fun `square picture in a wide box is pillarboxed (bars left and right)`() {
        assertRect(ImageFit.rect(1000f, 500f, 1024f, 1024f), 250f, 0f, 500f, 500f)
    }

    @Test fun `wide picture in a tall box is letterboxed (bars top and bottom)`() {
        // 1792x1024 (Find Differences) in a 1080x1600 portrait box
        val r = ImageFit.rect(1080f, 1600f, 1792f, 1024f)
        assertRect(r, 0f, (1600f - 1080f * 1024f / 1792f) / 2f, 1080f, 1080f * 1024f / 1792f)
    }

    @Test fun `same shape fills the box, scaled up or down`() {
        assertRect(ImageFit.rect(800f, 400f, 1024f, 512f), 0f, 0f, 800f, 400f)
        assertRect(ImageFit.rect(2048f, 1024f, 1024f, 512f), 0f, 0f, 2048f, 1024f)
    }

    @Test fun `unknown picture size uses the whole box (old behaviour)`() {
        assertRect(ImageFit.rect(900f, 600f, 0f, 0f), 0f, 0f, 900f, 600f)
        assertRect(ImageFit.rect(900f, 600f, Float.NaN, 10f), 0f, 0f, 900f, 600f)
        assertRect(ImageFit.rect(0f, 0f, 1024f, 1024f), 0f, 0f, 0f, 0f)
    }

    @Test fun `a tap on the centre of the picture is 50 50 and a tap on a bar is not on the picture`() {
        val r = ImageFit.rect(1000f, 500f, 1024f, 1024f)          // picture 250..750 across
        val c = ImageFit.toPercent(r, 500f, 250f)!!
        assertEquals(50f, c.first, eps); assertEquals(50f, c.second, eps)
        assertNull(ImageFit.toPercent(r, 100f, 250f))              // left bar
        assertNull(ImageFit.toPercent(r, 900f, 250f))              // right bar
        assertFalse(ImageFit.contains(r, 249f, 10f))
        assertTrue(ImageFit.contains(r, 250f, 10f))
    }

    @Test fun `the old box-based percent was wrong by the bar width`() {
        // An object at 25% across a square picture shown in a 1000x500 box sits at x = 250 + 0.25 * 500 = 375 in the box.
        val r = ImageFit.rect(1000f, 500f, 1024f, 1024f)
        val (x, y) = ImageFit.fromPercent(r, 25f, 40f)
        assertEquals(375f, x, eps); assertEquals(200f, y, eps)
        val p = ImageFit.toPercent(r, x, y)!!
        assertEquals(25f, p.first, eps); assertEquals(40f, p.second, eps)
        assertEquals(37.5f, x / 1000f * 100f, eps)                 // what the box-based code computed: 12.5 points off
    }

    @Test fun `toPicture gives picture-relative pixels`() {
        val r = ImageFit.rect(1000f, 500f, 1024f, 1024f)
        val (px, py) = ImageFit.toPicture(r, 300f, 100f)!!
        assertEquals(50f, px, eps); assertEquals(100f, py, eps)
        assertNull(ImageFit.toPicture(r, 10f, 10f))
    }

    @Test fun `round trip holds on every corner and in letterboxed boxes`() {
        val r = ImageFit.rect(1080f, 1600f, 1792f, 1024f)
        for ((xp, yp) in listOf(0f to 0f, 100f to 0f, 0f to 100f, 100f to 100f, 33f to 71f)) {
            val (x, y) = ImageFit.fromPercent(r, xp, yp)
            val back = ImageFit.toPercent(r, x, y)!!
            assertEquals(xp, back.first, 0.01f); assertEquals(yp, back.second, 0.01f)
        }
    }

    @Test fun `picture size prefers the loaded bitmap, then the stated size`() {
        assertEquals(1536f to 1024f, ImageFit.pictureSize(1536f, 1024f, 1024, 1024))
        assertEquals(1024f to 512f, ImageFit.pictureSize(Float.NaN, Float.NaN, 1024, 512))
        assertEquals(0f to 0f, ImageFit.pictureSize(Float.POSITIVE_INFINITY, 1f, 0, 0))
    }
}
