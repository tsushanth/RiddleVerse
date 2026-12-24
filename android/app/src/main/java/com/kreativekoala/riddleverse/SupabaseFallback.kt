package com.kreativekoala.riddleverse

import android.content.Context
import android.util.Log
import com.kreativekoala.riddleverse.auth.HttpRequest
import com.kreativekoala.riddleverse.auth.HttpResponse
import com.kreativekoala.riddleverse.auth.HttpTransport
import com.kreativekoala.riddleverse.auth.OkHttpTransport
import com.kreativekoala.riddleverse.auth.SupabaseConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit

/**
 * Supabase is the second home of the data the app keeps in Firestore (owner, Dec 2026: "supabase becomes source when firebase
 * fails so no feature stops working due to firebase"). Firestore stays first: the app writes to both, and reads Supabase only
 * when Firestore fails, times out or is not initialised (see [FallbackRead]).
 *
 * The app has the publishable key only. Rows belong to this INSTALL: [FallbackOwner] keeps a random secret on the phone, sends
 * it as the `x-rv-secret` header, and RLS in the database (migration 20261224120000_rv_firebase_fallback) lets a request touch
 * only rows whose owner_key is the SHA-256 of its own secret.
 */
class FallbackHttpException(val code: Int, body: String) : IOException("supabase $code: ${body.take(200)}")

/** The install's secret and the owner key derived from it. */
object FallbackOwner {
    private const val PREFS = "supabase_fallback"
    private const val KEY = "owner_secret"
    @Volatile private var cached: String? = null

    fun secret(context: Context): String = cached ?: synchronized(this) {
        cached ?: run {
            val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            prefs.getString(KEY, null)?.takeIf { it.length >= 64 } ?: newSecret().also { prefs.edit().putString(KEY, it).apply() }
        }.also { cached = it }
    }

    fun newSecret(random: SecureRandom = SecureRandom()): String {
        val bytes = ByteArray(32).also(random::nextBytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    /** sha256(secret) as lower-case hex: what the database computes from the header. */
    fun keyOf(secret: String): String =
        MessageDigest.getInstance("SHA-256").digest(secret.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}

/** PostgREST calls for the three fallback tables. Blocking: call from Dispatchers.IO. Throws IOException on any failure. */
class SupabaseFallbackClient(
    private val http: HttpTransport,
    private val secret: () -> String,
    private val baseUrl: String = SupabaseConfig.URL,
    private val apiKey: String = SupabaseConfig.PUBLISHABLE_KEY,
) {
    private fun headers(extra: Map<String, String> = emptyMap()) = mapOf(
        "apikey" to apiKey,
        "x-rv-secret" to secret(),
        "Content-Type" to "application/json",
        "Accept" to "application/json",
    ) + extra

    private fun enc(v: String) = URLEncoder.encode(v, "UTF-8")

    private fun send(req: HttpRequest): HttpResponse {
        val r = http.execute(req)
        if (r.code !in 200..299) throw FallbackHttpException(r.code, r.body)
        return r
    }

    private fun upsert(table: String, conflict: String, row: JSONObject, ignoreDuplicates: Boolean = false) {
        val resolution = if (ignoreDuplicates) "ignore-duplicates" else "merge-duplicates"
        send(HttpRequest("POST", "$baseUrl/rest/v1/$table?on_conflict=$conflict",
            headers(mapOf("Prefer" to "resolution=$resolution,return=minimal")), JSONArray().put(row).toString()))
    }

    private fun selectOne(table: String, filters: List<Pair<String, String>>, columns: String): JSONObject? {
        val q = filters.joinToString("&") { (k, v) -> "$k=eq.${enc(v)}" } // i18n-ok: PostgREST filter
        val r = send(HttpRequest("GET", "$baseUrl/rest/v1/$table?select=$columns&$q&limit=1", headers(), null))
        val arr = JSONArray(r.body.ifBlank { "[]" })
        return if (arr.length() == 0) null else arr.getJSONObject(0)
    }

    private fun rpc(name: String, args: JSONObject) {
        send(HttpRequest("POST", "$baseUrl/rest/v1/rpc/$name", headers(), args.toString()))
    }

    private fun ownerKey() = FallbackOwner.keyOf(secret())

    // ---- preferred topics ----

    /** The account's topics on this install, or null when Supabase has none. */
    fun getTopics(account: String): List<String>? {
        val row = selectOne("rv_fallback_topics", listOf("account" to account), "topics") ?: return null
        val arr = row.optJSONArray("topics") ?: return emptyList()
        return (0 until arr.length()).map { arr.optString(it) }.filter { it.isNotBlank() }
    }

    fun putTopics(account: String, topics: List<String>, onlyIfAbsent: Boolean = false) = upsert(
        "rv_fallback_topics", "owner_key,account",
        JSONObject().put("owner_key", ownerKey()).put("account", account).put("topics", JSONArray(topics.take(100))),
        ignoreDuplicates = onlyIfAbsent,
    )

    // ---- rankings ----

    fun getRanking(userId: String, puzzleType: String, difficulty: String): CompetitiveRankingManager.UserRankingData? {
        val row = selectOne("rv_fallback_rankings",
            listOf("user_id" to userId, "puzzle_type" to puzzleType, "difficulty" to difficulty),
            "best_score,current_percentile,last_updated") ?: return null
        return CompetitiveRankingManager.UserRankingData(
            userId = userId, puzzleType = puzzleType, difficulty = difficulty,
            bestScore = row.optInt("best_score"), currentPercentile = row.optInt("current_percentile"),
            lastUpdated = row.optLong("last_updated"),
        )
    }

    fun putRanking(d: CompetitiveRankingManager.UserRankingData) = upsert(
        "rv_fallback_rankings", "owner_key,user_id,puzzle_type,difficulty",
        JSONObject().put("owner_key", ownerKey()).put("user_id", d.userId).put("puzzle_type", d.puzzleType)
            .put("difficulty", d.difficulty).put("best_score", d.bestScore.coerceIn(0, 100_000_000))
            .put("current_percentile", d.currentPercentile.coerceIn(0, 100)).put("last_updated", d.lastUpdated),
    )

    fun getGlobalStats(puzzleType: String, difficulty: String): CompetitiveRankingManager.GlobalPuzzleStats? {
        val row = selectOne("rv_global_puzzle_stats", listOf("puzzle_type" to puzzleType, "difficulty" to difficulty),
            "min_score,max_score,percentile_breakpoints,total_players,last_updated") ?: return null
        val bp = row.optJSONObject("percentile_breakpoints")
        val breakpoints = bp?.keys()?.asSequence()?.associateWith { bp.optInt(it) } ?: emptyMap()
        return CompetitiveRankingManager.GlobalPuzzleStats(
            puzzleType = puzzleType, difficulty = difficulty, minScore = row.optInt("min_score"), maxScore = row.optInt("max_score"),
            percentileBreakpoints = breakpoints, totalPlayers = row.optInt("total_players"), lastUpdated = row.optLong("last_updated"),
        )
    }

    fun recordGlobalScore(puzzleType: String, difficulty: String, score: Int) = rpc("rv_record_global_score",
        JSONObject().put("p_puzzle_type", puzzleType).put("p_difficulty", difficulty).put("p_score", score.coerceIn(0, 100_000_000)))

    /** Device-side backfill of a global-stats doc this phone already read from Firestore; the database keeps the larger one. */
    fun seedGlobalStats(s: CompetitiveRankingManager.GlobalPuzzleStats) {
        if (s.minScore < 0 || s.maxScore < s.minScore) return
        rpc("rv_seed_global_stats", JSONObject().put("p_puzzle_type", s.puzzleType).put("p_difficulty", s.difficulty)
            .put("p_min", s.minScore).put("p_max", s.maxScore).put("p_total", s.totalPlayers.coerceAtLeast(0)))
    }
}

/** The app-wide client, and fire-and-forget writes that never reach the user. */
object SupabaseFallback {
    private const val TAG = "SupabaseFallback"
    /** Fallback reads sit behind a Firestore attempt, so they get short network timeouts of their own. */
    private val http by lazy {
        OkHttpTransport(OkHttpClient.Builder().connectTimeout(4, TimeUnit.SECONDS).readTimeout(5, TimeUnit.SECONDS)
            .writeTimeout(5, TimeUnit.SECONDS).build())
    }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile internal var override: SupabaseFallbackClient? = null

    /** Null when the app context is not known yet (very early start or JVM tests). */
    fun client(): SupabaseFallbackClient? {
        override?.let { return it }
        val ctx = FirebaseReady.context ?: return null
        return SupabaseFallbackClient(http, { FallbackOwner.secret(ctx) })
    }

    /** Runs [block] off the caller's thread; any failure is logged and dropped (the copy is a fallback, never a blocker). */
    fun write(what: String, block: (SupabaseFallbackClient) -> Unit) {
        val c = client() ?: return
        scope.launch {
            try { block(c) } catch (t: Throwable) { Log.w(TAG, "$what not copied to Supabase: ${t.message}") }
        }
    }
}
