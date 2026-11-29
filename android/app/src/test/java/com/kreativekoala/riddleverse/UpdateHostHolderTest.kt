package com.kreativekoala.riddleverse

import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.ref.WeakReference

class UpdateHostHolderTest {
    /** Like the real ActivityResultLauncher: it points back at the activity's registry, which points at the activity. */
    private class FakeActivity
    private class FakeLauncher(@Suppress("unused") val registryOwner: FakeActivity)

    private fun collected(vararg refs: WeakReference<*>): Boolean {
        repeat(40) {
            System.gc()
            if (refs.all { it.get() == null }) return true
            // Allocate a little so the collector has a reason to run.
            @Suppress("UNUSED_VARIABLE") val junk = ByteArray(1 shl 20)
            Thread.sleep(25)
        }
        return refs.all { it.get() == null }
    }

    @Test fun theHolderDoesNotKeepADestroyedScreenAlive() {
        val holder = UpdateHostHolder<FakeActivity, FakeLauncher>()
        var activity: FakeActivity? = FakeActivity()
        var launcher: FakeLauncher? = FakeLauncher(activity!!)
        val weakActivity = WeakReference(activity)
        val weakLauncher = WeakReference(launcher)
        holder.set(activity, launcher!!)
        // The screen is destroyed and its own references are gone; nothing clears the holder.
        activity = null
        launcher = null
        assertTrue("holder pinned the destroyed activity", collected(weakActivity, weakLauncher))
    }

    @Test fun destroyClearsTheHostOfThatScreen() {
        val holder = UpdateHostHolder<FakeActivity, FakeLauncher>()
        val a = FakeActivity()
        holder.set(a, FakeLauncher(a))
        assertNotNull(holder.get())
        holder.clearIf(a)
        assertNull(holder.get())
    }

    @Test fun anotherScreensDestroyLeavesTheCurrentHostAlone() {
        val holder = UpdateHostHolder<FakeActivity, FakeLauncher>()
        val old = FakeActivity()
        val current = FakeActivity()
        holder.set(current, FakeLauncher(current))
        holder.clearIf(old)
        assertSame(current, holder.get()?.activity())
    }
}
