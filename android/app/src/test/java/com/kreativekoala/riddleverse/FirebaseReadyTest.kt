package com.kreativekoala.riddleverse

import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * "Firebase unavailable" (owner, Dec 2026: Firebase must not be a hard dependency). The app has to start, choose its first
 * screen and keep optional Firestore features quiet when FirebaseApp never initialises, fails, or is slow.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FirebaseReadyTest {
    private val ctx: Context get() = ApplicationProvider.getApplicationContext<Application>()
    private val executor = Executors.newSingleThreadExecutor()
    private val release = CountDownLatch(1)

    @Before fun fresh() {
        FirebaseReady.resetForTests()
        FirebaseReady.afterInit = {}
        FirebaseReady.firestoreSetup = { true }
        FirestoreGate.resetForTests()
        FirestoreGate.firestoreAvailable = { FirebaseReady.isFirestoreReady() }
    }

    @After fun cleanup() {
        release.countDown()
        executor.shutdownNow()
        FirebaseReady.resetForTests()
        FirestoreGate.resetForTests()
    }

    @Test fun neverCompletingInit_mainThreadWaitsOnceThenNeverAgain() {
        FirebaseReady.initializer = { release.await(); true }   // Firebase hangs
        FirebaseReady.isMainThread = { true }
        FirebaseReady.start(ctx, executor)

        val t0 = System.nanoTime()
        assertNull(FirebaseReady.currentUser())
        val firstMs = (System.nanoTime() - t0) / 1_000_000
        assertTrue("first main-thread wait is bounded: $firstMs ms", firstMs in (FirebaseReady.MAIN_WAIT_MS - 100)..(FirebaseReady.MAIN_WAIT_MS + 1_500))

        // Twelve more calls (Home has about that many) must not each wait: that would stack into an ANR.
        val t1 = System.nanoTime()
        repeat(12) { assertNull(FirebaseReady.currentUser()); assertNull(FirebaseReady.auth()); assertNull(FirebaseReady.messaging()) }
        val restMs = (System.nanoTime() - t1) / 1_000_000
        assertTrue("later main-thread calls do not wait: $restMs ms", restMs < 200)

        assertFalse(FirebaseReady.isReady())
        assertNull(FirebaseReady.firestore())
        assertFalse("optional Firestore work is skipped while Firebase is not up", FirestoreGate.allows())
        assertNull(runBlocking { FirestoreGate.read { fail("must not run"); "x" } })
    }

    @Test fun failingInit_answersNullAtOnce() {
        FirebaseReady.initializer = { throw IllegalStateException("google_app_id missing") }
        FirebaseReady.isMainThread = { true }
        FirebaseReady.start(ctx, executor)
        executor.submit {}.get(5, TimeUnit.SECONDS) // the init task has run

        assertTrue(FirebaseReady.isFinished())
        assertFalse(FirebaseReady.isReady())
        val t0 = System.nanoTime()
        assertNull(FirebaseReady.currentUser())
        assertNull(FirebaseReady.auth())
        assertNull(FirebaseReady.authIfReady())
        assertNull(FirebaseReady.messaging())
        assertNull(FirebaseReady.firestore())
        assertTrue("no waiting once the init has failed", (System.nanoTime() - t0) / 1_000_000 < 200)
        assertFalse(FirestoreGate.allows())
        assertFalse(runBlocking { FirebaseReady.awaitReady(100) })
    }

    @Test fun initReturningNoApp_isUnavailableNotACrash() {
        FirebaseReady.initializer = { false }
        FirebaseReady.start(ctx, executor)
        executor.submit {}.get(5, TimeUnit.SECONDS)
        assertTrue(FirebaseReady.isFinished())
        assertFalse(FirebaseReady.isReady())
        assertNull(FirebaseReady.currentUser())
    }

    @Test fun neverStarted_doesNotWait() {
        FirebaseReady.isMainThread = { true }
        val t0 = System.nanoTime()
        assertNull(FirebaseReady.currentUser())
        assertTrue((System.nanoTime() - t0) / 1_000_000 < 200)
    }

    @Test fun slowInit_backgroundCallerWaitsAndSeesReady() {
        FirebaseReady.initializer = { release.await(5, TimeUnit.SECONDS); true }
        FirebaseReady.isMainThread = { false }
        FirebaseReady.start(ctx, executor)
        Thread { Thread.sleep(150); release.countDown() }.start()
        assertTrue(FirebaseReady.await())
        assertTrue(FirebaseReady.isReady())
        executor.submit {}.get(5, TimeUnit.SECONDS) // Firestore setup ran after "ready"
        assertTrue(FirebaseReady.isFirestoreReady())
        assertTrue(FirestoreGate.allows())
    }

    @Test fun failingFirestoreSetup_keepsAuthButSkipsFirestore() {
        FirebaseReady.initializer = { true }
        FirebaseReady.firestoreSetup = { throw RuntimeException("disk full") }
        FirebaseReady.start(ctx, executor)
        executor.submit {}.get(5, TimeUnit.SECONDS)
        assertTrue(FirebaseReady.isReady())
        assertFalse(FirebaseReady.isFirestoreReady())
        assertFalse(FirestoreGate.allows())
    }

    @Test fun initNow_waitsForTheStartupThreadInsteadOfInitialisingTwice() {
        var runs = 0
        val entered = CountDownLatch(1)
        FirebaseReady.initializer = { runs++; entered.countDown(); release.await(5, TimeUnit.SECONDS); true }
        FirebaseReady.start(ctx, executor)
        assertTrue(entered.await(5, TimeUnit.SECONDS))
        Thread { Thread.sleep(100); release.countDown() }.start()
        assertTrue(FirebaseReady.initNow(ctx))
        assertEquals(1, runs)
    }

    // ---- first screen ----

    @Test fun launch_usesTheLocalFlagWhenFirebaseIsNotUp() {
        var asked = false
        assertTrue(LaunchAuth.signedIn(firebaseReady = false, liveUser = false, flag = true) { asked = true; false })
        assertFalse(LaunchAuth.signedIn(firebaseReady = false, liveUser = false, flag = false) { asked = true; true })
        assertFalse("the flag answers without touching Firebase", asked)
    }

    @Test fun launch_prefersFirebaseWhenReady_andAsksOnlyWithoutAFlag() {
        assertFalse(LaunchAuth.signedIn(firebaseReady = true, liveUser = false, flag = true) { true })
        assertTrue(LaunchAuth.signedIn(firebaseReady = true, liveUser = true, flag = null) { false })
        assertTrue(LaunchAuth.signedIn(firebaseReady = false, liveUser = false, flag = null) { true })
        // First launch after the update with Firebase down: not signed in (guest rules decide), never a crash.
        assertFalse(LaunchAuth.signedIn(firebaseReady = false, liveUser = false, flag = null) { FirebaseReady.currentUser() != null })
    }

    @Test fun authFlag_roundTrips() {
        ctx.getSharedPreferences("auth_state", Context.MODE_PRIVATE).edit().clear().commit()
        assertNull(AuthFlag.get(ctx))
        AuthFlag.set(ctx, true)
        assertEquals(true, AuthFlag.get(ctx))
        AuthFlag.set(ctx, false)
        assertEquals(false, AuthFlag.get(ctx))
    }

    @Test fun returningGuest_goesHomeWithFirebaseDown() {
        // MainActivity: signed-in = false (Firebase down, no flag) + guest started = Home with local puzzles.
        val signedIn = LaunchAuth.signedIn(firebaseReady = false, liveUser = false, flag = null) { FirebaseReady.currentUser() != null }
        assertEquals(GuestRules.LaunchRoute.HOME, GuestRules.launchRoute(hasUser = signedIn, guestStarted = true))
    }

    // ---- guards ----

    @Test fun firebaseInitProvider_isRemovedFromTheManifest() {
        val found = runCatching {
            ctx.packageManager.getProviderInfo(ComponentName(ctx, "com.google.firebase.provider.FirebaseInitProvider"), 0)
        }
        assertTrue("FirebaseInitProvider must stay removed (main-thread init at process start)", found.isFailure)
        assertTrue(found.exceptionOrNull() is PackageManager.NameNotFoundException)
    }

    @Test fun firebaseEntryPoints_onlyInFirebaseReady() {
        val banned = Regex("""FirebaseAuth\.getInstance\(|FirebaseFirestore\.getInstance\(|FirebaseMessaging\.getInstance\(|FirebaseApp\.initializeApp\(|\bFirebase\.(auth|firestore|messaging)\b""")
        val root = File("src/main/java")
        assertTrue("run from the app module: ${root.absolutePath}", root.isDirectory)
        val hits = root.walkTopDown().filter { it.isFile && it.extension == "kt" && it.name != "FirebaseReady.kt" }.flatMap { f ->
            f.readLines().mapIndexedNotNull { i, line -> if (banned.containsMatchIn(line)) "${f.name}:${i + 1}: ${line.trim()}" else null }
        }.toList()
        assertTrue("Use FirebaseReady (Firebase may be missing or still starting):\n" + hits.joinToString("\n"), hits.isEmpty())
    }
}
