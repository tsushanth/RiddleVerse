package com.kreativekoala.riddleverse

import android.util.Log
import com.google.android.gms.tasks.Task
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.withTimeout

/**
 * Firestore is optional in RiddleVerse: it holds rankings, analytics counters and topic preferences, never puzzles. The
 * project is on the free daily quota (50,000 reads, 20,000 writes) and 20,000 devices talk to it directly, so when it is
 * used up, slow or unreachable every Firestore touch point must cost its own feature and nothing else: no crash, no
 * spinner that never ends, no retry storm. Every Firestore call in the app goes through this gate.
 *
 *  - [read] gives a read a deadline and returns null instead of throwing or hanging;
 *  - [allows] / [watch] guard fire-and-forget writes (analytics): skipped while the breaker is open, outcome recorded;
 *  - the breaker opens at once on RESOURCE_EXHAUSTED (quota), after 3 in a row on UNAVAILABLE / deadline, stays open for a
 *    window (1 min, doubling to 5 min on failed probes) and then lets ONE call through to test.
 */
enum class FsFailure { QUOTA, UNAVAILABLE, DEADLINE, OTHER }

/** Maps a Firestore error to a class. `codeName` is FirebaseFirestoreException.Code.name when there is one. */
fun classifyFirestoreFailure(codeName: String?, message: String?): FsFailure {
    val text = "${codeName.orEmpty()} ${message.orEmpty()}"
    return when {
        codeName == "RESOURCE_EXHAUSTED" || text.contains("RESOURCE_EXHAUSTED") || text.contains("Quota exceeded", ignoreCase = true) -> FsFailure.QUOTA
        codeName == "UNAVAILABLE" || text.contains("UNAVAILABLE") -> FsFailure.UNAVAILABLE
        codeName == "DEADLINE_EXCEEDED" || text.contains("DEADLINE_EXCEEDED") -> FsFailure.DEADLINE
        else -> FsFailure.OTHER
    }
}

fun classifyFirestoreFailure(t: Throwable): FsFailure =
    classifyFirestoreFailure((t as? FirebaseFirestoreException)?.code?.name, t.message)

/** The breaker alone: no Android, no Firebase, so it is unit tested with a fake clock. */
class FirestoreBreaker(
    private val clock: () -> Long = System::currentTimeMillis,
    private val quotaOpenMs: Long = 60_000L,
    private val outageOpenMs: Long = 30_000L,
    private val maxOpenMs: Long = 5 * 60_000L,   // short: after being offline, rankings must come back within minutes of the network
    private val outageThreshold: Int = 3,
    private val probeTimeoutMs: Long = 15_000L,
) {
    private var openUntil = 0L
    private var windowMs = 0L
    private var open = false
    private var probeAt = 0L
    private var consecutive = 0

    val isOpen: Boolean @Synchronized get() = open

    /** True when a call may be made. While open: false until the window is over, then true for ONE probe at a time. */
    @Synchronized fun allows(): Boolean {
        if (!open) return true
        val now = clock()
        if (now < openUntil) return false
        if (probeAt != 0L && now - probeAt < probeTimeoutMs) return false // a probe is already out
        probeAt = now
        return true
    }

    @Synchronized fun success() {
        consecutive = 0
        open = false; windowMs = 0; probeAt = 0; openUntil = 0
    }

    @Synchronized fun failure(kind: FsFailure) {
        when (kind) {
            FsFailure.OTHER -> success() // e.g. PERMISSION_DENIED or NOT_FOUND: Firestore answered, it is reachable
            FsFailure.QUOTA -> trip(quotaOpenMs)
            FsFailure.UNAVAILABLE, FsFailure.DEADLINE -> {
                consecutive += 1
                if (open || consecutive >= outageThreshold) trip(outageOpenMs)
            }
        }
    }

    private fun trip(base: Long) {
        windowMs = if (!open) base else minOf(maxOpenMs, maxOf(base, windowMs * 2))
        open = true
        consecutive = 0
        probeAt = 0
        openUntil = clock() + windowMs
    }
}

/** One string kept somewhere that survives the process (SharedPreferences in the app, a map in tests). */
interface LastKeyStore {
    fun get(): String?
    fun put(value: String?)
}

/**
 * "Once per key" for counters that used to be written on every app start: the daily and monthly active-user documents need one write per
 * user per day / month, not one per launch. The last key written is kept in [store], so a new process (cold start) does not write again
 * on the same day. Without it each foreground cost 2 writes against a free quota of 20,000 a day.
 */
class OncePerKey(private val store: LastKeyStore? = null) {
    private var last: String? = runCatching { store?.get() }.getOrNull()
    /** True the first time `key` is seen (and remembers it, also across restarts). */
    @Synchronized fun first(key: String): Boolean {
        if (last == key) return false
        last = key
        runCatching { store?.put(key) }
        return true
    }
    /** Forget `key` so the next call may try again (the write was skipped or failed). */
    @Synchronized fun forget(key: String) {
        if (last == key) { last = null; runCatching { store?.put(null) } }
    }
}

/** A [LastKeyStore] in SharedPreferences, resolved lazily because the managers have no Context of their own. */
class PrefsLastKey(private val context: () -> android.content.Context, private val name: String) : LastKeyStore {
    private fun prefs() = context().getSharedPreferences("firestore_gate", android.content.Context.MODE_PRIVATE)
    override fun get(): String? = prefs().getString(name, null)
    override fun put(value: String?) { prefs().edit().apply { if (value == null) remove(name) else putString(name, value) }.apply() }
}

object FirestoreGate {
    private const val TAG = "FirestoreGate"
    const val DEFAULT_TIMEOUT_MS = 4_000L

    private val breaker = FirestoreBreaker()

    /** Firebase may be slow to start or never start (FirebaseReady): until Firestore is set up, every call is skipped. */
    @Volatile internal var firestoreAvailable: () -> Boolean = { FirebaseReady.isFirestoreReady() }

    /** Skipped Firestore work since launch, for the log only. */
    @Volatile var skipped = 0
        private set

    fun isOpen(): Boolean = breaker.isOpen

    @androidx.annotation.VisibleForTesting
    internal fun resetForTests(available: Boolean = true) { breaker.success(); skipped = 0; firestoreAvailable = { available } }

    /** For fire-and-forget writes and optional reads: false means skip it (breaker open). */
    fun allows(): Boolean {
        if (!firestoreAvailable()) { skipped += 1; return false }
        val ok = breaker.allows()
        if (!ok) skipped += 1
        return ok
    }

    fun noteSuccess() = breaker.success()

    fun noteFailure(t: Throwable?) {
        val kind = if (t == null) FsFailure.OTHER else classifyFirestoreFailure(t)
        breaker.failure(kind)
        if (kind != FsFailure.OTHER) Log.w(TAG, "Firestore ${kind.name.lowercase()}: optional features degrade until it recovers")
    }

    /** Records how a task ended; use on every fire-and-forget Firestore write. Returns the task. */
    fun <T> watch(task: Task<T>): Task<T> {
        task.addOnCompleteListener { if (it.isSuccessful) noteSuccess() else noteFailure(it.exception) }
        return task
    }

    /** Runs a Firestore read with a deadline. Returns null (never throws, never hangs) when the breaker is open or the read fails. */
    suspend fun <T> read(timeoutMs: Long = DEFAULT_TIMEOUT_MS, block: suspend () -> T): T? =
        (attempt(timeoutMs, block) as? FsAttempt.Answered<T>)?.value

    /**
     * Like [read], but tells "Firestore answered (maybe with null)" apart from "Firestore did not answer" (not initialised,
     * breaker open, error, deadline), so a caller can fall back to Supabase only in the second case ([FallbackRead]).
     */
    suspend fun <T> attempt(timeoutMs: Long = DEFAULT_TIMEOUT_MS, block: suspend () -> T): FsAttempt<T> {
        if (!allows()) return FsAttempt.Failed
        return try {
            val value = withTimeout(timeoutMs) { block() }
            noteSuccess()
            FsAttempt.Answered(value)
        } catch (e: TimeoutCancellationException) {
            breaker.failure(FsFailure.DEADLINE)
            FsAttempt.Failed
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            noteFailure(e)
            FsAttempt.Failed
        }
    }
}

/** How a Firestore attempt ended. */
sealed class FsAttempt<out T> {
    data class Answered<out T>(val value: T) : FsAttempt<T>()
    object Failed : FsAttempt<Nothing>()
}

/**
 * Firestore first, Supabase (or the phone's cache) when Firestore fails, times out or is not initialised. The fallback has its
 * own deadline and never throws: no answer from either side is null, which every caller already treats as "skip this card".
 */
object FallbackRead {
    private const val TAG = "FallbackRead"

    suspend fun <T> firestoreThen(
        timeoutMs: Long,
        firestore: suspend () -> T,
        fallback: suspend () -> T?,
    ): T? = when (val a = FirestoreGate.attempt(timeoutMs, firestore)) {
        is FsAttempt.Answered -> a.value
        FsAttempt.Failed -> fallbackOnly(timeoutMs, fallback)
    }

    /** Runs [fallback] with a deadline. Blocking HTTP inside should use runInterruptible so the deadline can stop it. */
    suspend fun <T> fallbackOnly(timeoutMs: Long, fallback: suspend () -> T?): T? = try {
        withTimeout(timeoutMs) { fallback() }
    } catch (e: TimeoutCancellationException) {
        Log.w(TAG, "fallback timed out")
        null
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w(TAG, "fallback failed: ${e.message}")
        null
    }
}
