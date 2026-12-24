package com.kreativekoala.riddleverse

import android.app.Application
import android.os.Looper
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.util.concurrent.atomic.AtomicReference

/**
 * AnalyticsManager.initialize runs on a background thread at start-up. LifecycleRegistry.addObserver throws off the main
 * thread, which silently lost every onStart/onStop analytics event (app_background_riddlverse, session_end) from build 142.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class AnalyticsObserverMainThreadTest {

    private class Owner : LifecycleOwner {
        val registry = LifecycleRegistry(this) // created on the (Robolectric) main thread
        override val lifecycle: Lifecycle get() = registry
    }

    private fun onBackgroundThread(block: () -> Unit): Throwable? {
        val error = AtomicReference<Throwable?>()
        val t = Thread({ try { block() } catch (e: Throwable) { error.set(e) } }, "rv-startup-test")
        t.start(); t.join(5_000)
        return error.get()
    }

    @Test fun directAddObserverOffMainThreadThrows_theOriginalBug() {
        val owner = Owner().apply { registry.currentState = Lifecycle.State.STARTED }
        val error = onBackgroundThread { owner.registry.addObserver(object : DefaultLifecycleObserver {}) }
        assertTrue("expected the main-thread check to fire, got $error", error is IllegalStateException)
    }

    @Test fun addObserverOnMainThread_fromBackgroundThread_registersOnMainAndGetsOnStart() {
        val owner = Owner().apply { registry.currentState = Lifecycle.State.STARTED }
        var startedOn: Thread? = null
        val observer = object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) { startedOn = Thread.currentThread() }
        }
        assertNull(onBackgroundThread { AnalyticsManager.addObserverOnMainThread(owner.lifecycle, observer) })
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, owner.registry.observerCount)
        assertEquals(Looper.getMainLooper().thread, startedOn)
    }

    @Test fun addObserverOnMainThread_onMainThread_registersImmediately() {
        val owner = Owner()
        AnalyticsManager.addObserverOnMainThread(owner.lifecycle, object : DefaultLifecycleObserver {})
        assertEquals(1, owner.registry.observerCount)
    }

    /** Source guard: AnalyticsManager must not call addObserver directly outside the main-thread helper. */
    @Test fun analyticsManagerOnlyAddsObserversThroughTheHelper() {
        val src = File("src/main/java/com/kreativekoala/riddleverse/AnalyticsManager.kt").readText()
        val helperStart = src.indexOf("fun addObserverOnMainThread(")
        assertTrue("helper missing", helperStart >= 0)
        val helperEnd = src.indexOf(" fun ", helperStart + 1).let { if (it < 0) src.length else it }
        val outside = Regex("""\.addObserver\(""").findAll(src).filter { it.range.first !in helperStart until helperEnd }.toList()
        assertTrue("only addObserverOnMainThread may call lifecycle.addObserver; found ${outside.size} other call(s)", outside.isEmpty())
    }
}
