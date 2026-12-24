package com.kreativekoala.riddleverse

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

/** What the phone remembers about a signed-in account's topics. */
data class CachedTopics(
    val topics: List<String>,
    /** Saved while Firebase was not up, so Firestore never got it: pushed to Firestore on the next successful read. */
    val pendingFirestore: Boolean = false,
    /** Supabase already holds these topics (the one-time device-side copy is done). */
    val mirrored: Boolean = false,
)

interface TopicsCache {
    fun get(account: String): CachedTopics?
    fun put(account: String, value: CachedTopics)
}

/**
 * Preferred topics of a signed-in account, without depending on Firebase.
 *
 * Read: Firestore (user_topics/{email}) with a deadline; when Firestore fails, times out or is not initialised, Supabase
 * (rv_fallback_topics), then the phone's own copy. Write: Firestore (by the caller, as before) + Supabase + the phone's copy.
 * A successful Firestore read is copied to Supabase once (and again only when it changed): the device-side backfill.
 * Guests are not handled here: their topics stay in the guest store (GuestDataMigration).
 */
class TopicsSync(
    private val firestoreGet: suspend (account: String) -> List<String>?,
    private val firestorePut: (account: String, topics: List<String>) -> Unit,
    private val supabaseGet: suspend (account: String) -> List<String>?,
    private val supabasePut: (account: String, topics: List<String>, onlyIfAbsent: Boolean) -> Unit,
    private val cache: TopicsCache,
    private val timeoutMs: Long = LOAD_TIMEOUT_MS,
) {
    suspend fun load(account: String): List<String> {
        val local = runCatching { cache.get(account) }.getOrNull()
        when (val fs = FirestoreGate.attempt(timeoutMs) { firestoreGet(account) }) {
            is FsAttempt.Answered -> {
                if (local != null && local.pendingFirestore) {
                    // Saved while Firebase was down: the phone's copy is newer than Firestore's.
                    firestorePut(account, local.topics)
                    cache.put(account, local.copy(pendingFirestore = false))
                    return local.topics
                }
                val topics = fs.value ?: return emptyList() // Firestore answered: this account has no topics doc
                if (local == null || !local.mirrored || local.topics != topics) supabasePut(account, topics, false)
                cache.put(account, CachedTopics(topics, pendingFirestore = false, mirrored = true))
                return topics
            }
            FsAttempt.Failed -> {
                if (local != null && local.pendingFirestore) return local.topics
                val remote = FallbackRead.fallbackOnly(timeoutMs) { supabaseGet(account) }
                if (remote != null) {
                    cache.put(account, CachedTopics(remote, pendingFirestore = false, mirrored = true))
                    return remote
                }
                return local?.topics ?: emptyList()
            }
        }
    }

    /**
     * Keeps the topics outside Firestore: on the phone and in Supabase. [firestoreGotIt] is false when Firebase was not up and
     * the Firestore write could not even be queued; the next successful Firestore read then pushes these topics there.
     */
    fun saveCopies(account: String, topics: List<String>, firestoreGotIt: Boolean) {
        runCatching { cache.put(account, CachedTopics(topics, pendingFirestore = !firestoreGotIt, mirrored = true)) }
        supabasePut(account, topics, false)
    }

    /** Guest topics moving to an account while Firestore is unavailable: kept only where the account has none yet. */
    fun seedIfAbsent(account: String, topics: List<String>) {
        if (runCatching { cache.get(account) }.getOrNull() == null) {
            runCatching { cache.put(account, CachedTopics(topics, pendingFirestore = false, mirrored = false)) }
        }
        supabasePut(account, topics, true)
    }

    companion object {
        const val LOAD_TIMEOUT_MS = 5_000L
        private const val COLLECTION = "user_topics"
        @Volatile private var app: TopicsSync? = null

        @Suppress("UNCHECKED_CAST")
        fun forApp(context: Context): TopicsSync = app ?: synchronized(this) {
            app ?: TopicsSync(
                firestoreGet = { account ->
                    val fs = FirebaseReady.firestore() ?: throw IllegalStateException("Firestore not ready")
                    val doc = fs.collection(COLLECTION).document(account).get().await()
                    if (!doc.exists()) null else (doc.get("topics") as? List<*>)?.mapNotNull { it as? String } ?: emptyList()
                },
                firestorePut = { account, topics ->
                    try {
                        if (FirestoreGate.allows()) FirebaseReady.firestore()?.let {
                            FirestoreGate.watch(it.collection(COLLECTION).document(account).set(mapOf("topics" to topics)))
                        }
                    } catch (_: Exception) { }
                },
                supabaseGet = { account ->
                    runInterruptible(Dispatchers.IO) {
                        (SupabaseFallback.client() ?: throw IOException("Supabase client not ready")).getTopics(account)
                    }
                },
                supabasePut = { account, topics, onlyIfAbsent ->
                    SupabaseFallback.write("topics") { it.putTopics(account, topics, onlyIfAbsent) }
                },
                cache = PrefsTopicsCache(context.applicationContext),
            ).also { app = it }
        }
    }
}

/** [TopicsCache] in SharedPreferences, one JSON value per account. */
class PrefsTopicsCache(private val context: Context) : TopicsCache {
    private fun prefs() = context.getSharedPreferences("topics_cache", Context.MODE_PRIVATE)

    override fun get(account: String): CachedTopics? {
        val raw = prefs().getString(account, null) ?: return null
        return try {
            val o = JSONObject(raw)
            val arr = o.optJSONArray("topics") ?: JSONArray()
            CachedTopics((0 until arr.length()).map { arr.optString(it) }.filter { it.isNotBlank() },
                o.optBoolean("pending"), o.optBoolean("mirrored"))
        } catch (_: Exception) { null }
    }

    override fun put(account: String, value: CachedTopics) {
        val o = JSONObject().put("topics", JSONArray(value.topics)).put("pending", value.pendingFirestore).put("mirrored", value.mirrored)
        prefs().edit().putString(account, o.toString()).apply()
    }
}
