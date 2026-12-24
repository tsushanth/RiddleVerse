package com.kreativekoala.riddleverse

import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.FirebaseFirestoreException.Code
import com.kreativekoala.riddleverse.auth.HttpRequest
import com.kreativekoala.riddleverse.auth.HttpResponse
import com.kreativekoala.riddleverse.auth.HttpTransport
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Supabase takes over when Firestore fails, times out or is not initialised. Fakes only, no network. */
class SupabaseFallbackTest {
    @Before fun fresh() = FirestoreGate.resetForTests()
    @After fun restore() {
        FirestoreGate.resetForTests()
        val m = CompetitiveRankingManager.getInstance()
        m.timeoutMs = CompetitiveRankingManager.RANKING_TIMEOUT_MS
    }

    // ---- FallbackRead ----

    @Test fun firestoreNotInitialisedUsesSupabase() = runBlocking {
        FirestoreGate.resetForTests(available = false)
        var firestoreCalled = false
        val v = FallbackRead.firestoreThen(1_000, firestore = { firestoreCalled = true; "fs" }, fallback = { "supa" })
        assertEquals("supa", v)
        assertFalse(firestoreCalled)
    }

    @Test fun firestoreErrorUsesSupabase() = runBlocking {
        val v = FallbackRead.firestoreThen(1_000,
            firestore = { throw FirebaseFirestoreException("Quota exceeded.", Code.RESOURCE_EXHAUSTED) },
            fallback = { "supa" })
        assertEquals("supa", v)
        assertTrue("a quota error opens the breaker", FirestoreGate.isOpen())
    }

    @Test fun firestoreTimeoutUsesSupabase() = runBlocking {
        val started = System.currentTimeMillis()
        val v = FallbackRead.firestoreThen<String?>(200, firestore = { awaitCancellation() }, fallback = { "supa" })
        assertEquals("supa", v)
        assertTrue(System.currentTimeMillis() - started < 2_000)
    }

    @Test fun firestoreAnsweringNullDoesNotAskSupabase() = runBlocking {
        var supabaseCalled = false
        val v = FallbackRead.firestoreThen<String?>(1_000, firestore = { null }, fallback = { supabaseCalled = true; "supa" })
        assertNull(v)
        assertFalse(supabaseCalled)
    }

    @Test fun bothFailingIsNullNotACrashOrAHang() = runBlocking {
        FirestoreGate.resetForTests(available = false)
        assertNull(FallbackRead.firestoreThen<String?>(200, firestore = { "fs" }, fallback = { throw java.io.IOException("offline") }))
        assertNull(FallbackRead.firestoreThen<String?>(200, firestore = { "fs" }, fallback = { awaitCancellation() }))
    }

    // ---- rankings ----

    private class FakeStore(
        val ranking: CompetitiveRankingManager.UserRankingData? = null,
        val failWith: Exception? = null,
        val hang: Boolean = false,
    ) : CompetitiveRankingManager.RankingStore {
        val saved = mutableListOf<CompetitiveRankingManager.UserRankingData>()
        val scores = mutableListOf<Int>()
        private suspend fun check() { failWith?.let { throw it }; if (hang) awaitCancellation() }
        override suspend fun userRanking(userId: String, puzzleType: String, difficulty: String) = check().let { ranking }
        override suspend fun globalStats(puzzleType: String, difficulty: String) = check().let {
            CompetitiveRankingManager.GlobalPuzzleStats(puzzleType, difficulty, 100, 600,
                mapOf("10" to 150, "25" to 225, "50" to 350, "75" to 475, "90" to 550, "95" to 575), 40)
        }
        override fun saveUserRanking(data: CompetitiveRankingManager.UserRankingData) { saved += data }
        override fun recordGlobalScore(puzzleType: String, difficulty: String, score: Int) { scores += score }
    }

    private fun withStores(primary: FakeStore, fallback: FakeStore, block: suspend (CompetitiveRankingManager) -> Unit) = runBlocking {
        val m = CompetitiveRankingManager.getInstance()
        val p0 = m.primary; val f0 = m.fallback
        m.primary = primary; m.fallback = fallback; m.timeoutMs = 300
        try { block(m) } finally { m.primary = p0; m.fallback = f0 }
    }

    private val supaRanking = CompetitiveRankingManager.UserRankingData("u1", "logic", "easy", bestScore = 300, currentPercentile = 42)

    @Test fun rankingInsightComesFromSupabaseWhenFirestoreThrows() {
        val fallback = FakeStore(ranking = supaRanking)
        withStores(FakeStore(failWith = FirebaseFirestoreException("down", Code.UNAVAILABLE)), fallback) { m ->
            val insight = m.getCompetitiveInsight("u1", "logic", "easy")
            assertNotNull(insight)
            assertEquals(42, insight!!.currentPercentile)
            assertEquals(40, insight.totalPlayers)
        }
    }

    @Test fun rankingInsightComesFromSupabaseWhenFirestoreHangs() {
        withStores(FakeStore(hang = true), FakeStore(ranking = supaRanking)) { m ->
            assertEquals(42, m.getCompetitiveInsight("u1", "logic", "easy")?.currentPercentile)
        }
    }

    @Test fun rankingInsightComesFromSupabaseWhenFirestoreIsNotInitialised() {
        FirestoreGate.resetForTests(available = false)
        withStores(FakeStore(ranking = supaRanking.copy(currentPercentile = 99)), FakeStore(ranking = supaRanking)) { m ->
            assertEquals(42, m.getCompetitiveInsight("u1", "logic", "easy")?.currentPercentile)
        }
    }

    @Test fun aNewBestScoreIsSavedThroughTheFallbackWhenFirestoreFails() {
        val fallback = FakeStore(ranking = supaRanking)
        withStores(FakeStore(failWith = FirebaseFirestoreException("quota", Code.RESOURCE_EXHAUSTED)), fallback) { m ->
            val r = m.submitScoreAndGetImprovement("u1", "logic", "easy", 560)
            assertNotNull(r)
            assertEquals(42, r!!.oldPercentile)
            assertTrue(r.newPercentile > 42)
            assertEquals(560, fallback.saved.single().bestScore)
            assertEquals(listOf(560), fallback.scores)
        }
    }

    @Test fun firestoreWorkingMeansSupabaseIsNotRead() {
        val fallback = FakeStore(failWith = IllegalStateException("must not be read"))
        withStores(FakeStore(ranking = supaRanking.copy(currentPercentile = 77)), fallback) { m ->
            assertEquals(77, m.getCompetitiveInsight("u1", "logic", "easy")?.currentPercentile)
        }
    }

    // ---- topics ----

    private class MemCache : TopicsCache {
        val map = HashMap<String, CachedTopics>()
        override fun get(account: String) = map[account]
        override fun put(account: String, value: CachedTopics) { map[account] = value }
    }

    private class TopicsRig(
        var fsGet: suspend () -> List<String>? = { null },
        var supaGet: suspend () -> List<String>? = { null },
    ) {
        val cache = MemCache()
        val fsPuts = mutableListOf<List<String>>()
        val supaPuts = mutableListOf<Pair<List<String>, Boolean>>()
        val sync = TopicsSync(
            firestoreGet = { fsGet() },
            firestorePut = { _, t -> fsPuts += t },
            supabaseGet = { supaGet() },
            supabasePut = { _, t, ifAbsent -> supaPuts += t to ifAbsent },
            cache = cache,
            timeoutMs = 300,
        )
    }

    @Test fun topicsComeFromSupabaseWhenFirestoreThrows() = runBlocking {
        val rig = TopicsRig(fsGet = { throw FirebaseFirestoreException("quota", Code.RESOURCE_EXHAUSTED) }, supaGet = { listOf("Math", "Art") })
        assertEquals(listOf("Math", "Art"), rig.sync.load("a@b.c"))
        assertEquals(listOf("Math", "Art"), rig.cache.map["a@b.c"]?.topics)
    }

    @Test fun topicsComeFromSupabaseWhenFirebaseIsNotUp() = runBlocking {
        FirestoreGate.resetForTests(available = false)
        val rig = TopicsRig(fsGet = { error("must not be called") }, supaGet = { listOf("History") })
        assertEquals(listOf("History"), rig.sync.load("a@b.c"))
    }

    @Test fun topicsComeFromThePhoneWhenBothFail() = runBlocking {
        val rig = TopicsRig(fsGet = { awaitCancellation() }, supaGet = { throw java.io.IOException("offline") })
        rig.cache.map["a@b.c"] = CachedTopics(listOf("Music"), mirrored = true)
        assertEquals(listOf("Music"), rig.sync.load("a@b.c"))
    }

    @Test fun aFirestoreReadIsCopiedToSupabaseOnceAndAgainOnlyWhenItChanges() = runBlocking {
        val rig = TopicsRig(fsGet = { listOf("Logic") })
        rig.sync.load("a@b.c"); rig.sync.load("a@b.c")
        assertEquals(listOf(listOf("Logic") to false), rig.supaPuts)
        rig.fsGet = { listOf("Logic", "Art") }
        rig.sync.load("a@b.c")
        assertEquals(2, rig.supaPuts.size)
    }

    @Test fun topicsSavedWhileFirebaseWasDownArePushedToFirestoreWhenItAnswers() = runBlocking {
        val rig = TopicsRig(fsGet = { listOf("Old") })
        rig.sync.saveCopies("a@b.c", listOf("New"), firestoreGotIt = false)
        assertEquals(listOf(listOf("New") to false), rig.supaPuts)
        assertEquals(listOf("New"), rig.sync.load("a@b.c"))
        assertEquals(listOf(listOf("New")), rig.fsPuts)
        assertFalse(rig.cache.map["a@b.c"]!!.pendingFirestore)
        // Afterwards Firestore is the source again.
        assertEquals(listOf("Old"), rig.sync.load("a@b.c"))
    }

    @Test fun guestTopicsSeedOnlyWhereTheAccountHasNone() {
        val rig = TopicsRig()
        rig.cache.map["a@b.c"] = CachedTopics(listOf("Mine"), mirrored = true)
        rig.sync.seedIfAbsent("a@b.c", listOf("Guest"))
        assertEquals(listOf("Mine"), rig.cache.map["a@b.c"]?.topics)
        assertEquals(listOf(listOf("Guest") to true), rig.supaPuts) // the database ignores it if a row exists
    }

    // ---- Supabase client ----

    private class FakeHttp(val reply: (HttpRequest) -> HttpResponse) : HttpTransport {
        val seen = mutableListOf<HttpRequest>()
        override fun execute(request: HttpRequest): HttpResponse { seen += request; return reply(request) }
    }

    private val secret = "a".repeat(64)

    @Test fun ownerKeyIsSha256OfTheSecret() {
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", FallbackOwner.keyOf("abc"))
        val s = FallbackOwner.newSecret()
        assertEquals(64, s.length)
        assertTrue(s.all { it in "0123456789abcdef" })
    }

    @Test fun clientSendsTheSecretHeaderAndOwnerKey() {
        val http = FakeHttp { HttpResponse(201, "") }
        SupabaseFallbackClient(http, { secret }, baseUrl = "https://x.test", apiKey = "pk").putTopics("a@b.c", listOf("Math"))
        val req = http.seen.single()
        assertEquals("POST", req.method)
        assertEquals("https://x.test/rest/v1/rv_fallback_topics?on_conflict=owner_key,account", req.url)
        assertEquals(secret, req.headers["x-rv-secret"])
        assertEquals("pk", req.headers["apikey"])
        assertNull("never a bearer token: anon key only", req.headers["Authorization"])
        assertTrue(req.headers["Prefer"]!!.contains("merge-duplicates"))
        val row = JSONArray(req.body).getJSONObject(0)
        assertEquals(FallbackOwner.keyOf(secret), row.getString("owner_key"))
        assertEquals("Math", row.getJSONArray("topics").getString(0))
    }

    @Test fun clientParsesRowsAndMissingRows() {
        val http = FakeHttp { r ->
            when {
                r.url.contains("rv_fallback_topics") -> HttpResponse(200, """[{"topics":["Math","Art"]}]""")
                r.url.contains("rv_fallback_rankings") -> HttpResponse(200, "[]")
                else -> HttpResponse(200, """[{"min_score":50,"max_score":500,"percentile_breakpoints":{"50":275},"total_players":9,"last_updated":1}]""")
            }
        }
        val c = SupabaseFallbackClient(http, { secret }, baseUrl = "https://x.test", apiKey = "pk")
        assertEquals(listOf("Math", "Art"), c.getTopics("a+b@c.d"))
        assertTrue(http.seen.last().url.contains("account=eq.a%2Bb%40c.d"))
        assertNull(c.getRanking("u", "logic", "easy"))
        val g = c.getGlobalStats("logic", "easy")!!
        assertEquals(9, g.totalPlayers)
        assertEquals(275, g.percentileBreakpoints["50"])
    }

    @Test(expected = FallbackHttpException::class)
    fun clientThrowsOnHttpErrors() {
        SupabaseFallbackClient(FakeHttp { HttpResponse(401, "rls") }, { secret }, baseUrl = "https://x.test", apiKey = "pk").getTopics("a@b.c")
    }

    // ---- identity ----

    @Test fun cachedIdentityStandsInOnlyWhileFirebaseIsNotUpAndTheUserWasSignedIn() {
        val id = CachedIdentity("uid1", "a@b.c", "A")
        assertEquals(id, IdentityFallback.cached(firebaseReady = false, hasLiveUser = false, flag = true, cached = id))
        assertNull("Firebase up and signed out is the truth", IdentityFallback.cached(true, false, true, id))
        assertNull("live user wins", IdentityFallback.cached(false, true, true, id))
        assertNull("signed out on this phone", IdentityFallback.cached(false, false, false, id))
        assertNull(IdentityFallback.cached(false, false, null, id))
    }
}
