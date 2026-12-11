package com.kreativekoala.riddleverse

import org.json.JSONArray
import org.json.JSONObject

/**
 * Per-pack matching rules. [LEGACY] is exactly what the original 300-riddle pack has always used (English fillers, one typo from 7
 * letters), so nothing changes for it. Content packs (assets/packs) carry their own profile in the pack file ("match"): the fillers
 * and article prefixes of their language, whether an apostrophe splits a word (l'horloge), and from how many letters one typo is
 * tolerated. scripts/content_packs/content_norm.py mirrors this class and tests/test_matching.py shares fixtures with
 * ContentPackMatchingTest.
 */
data class MatchProfile(
    val fillers: Set<String> = RiddleMatcher.DEFAULT_FILLERS,
    val splitApostrophe: Boolean = false,
    /** Definite-article style prefixes removed from the first word when at least two letters remain ("ال" in Arabic). */
    val prefixes: List<String> = emptyList(),
    /** Answers shorter than this must be typed exactly; from here one edit is tolerated. */
    val typoMinLen: Int = 7,
    /** From this length two edits are tolerated. */
    val typoDoubleLen: Int = 12,
) {
    val isLegacy: Boolean get() = this == LEGACY

    fun toJson(): JSONObject = JSONObject()
        .put("fillers", JSONArray(fillers.sorted())).put("splitApostrophe", splitApostrophe)
        .put("prefixes", JSONArray(prefixes)).put("typoMinLen", typoMinLen).put("typoDoubleLen", typoDoubleLen)

    companion object {
        val LEGACY = MatchProfile()

        fun fromJson(o: JSONObject?): MatchProfile {
            if (o == null) return LEGACY
            fun strings(name: String): List<String>? = o.optJSONArray(name)?.let { a -> (0 until a.length()).map { TextFolding.fold(a.getString(it)) } }
            return MatchProfile(
                fillers = strings("fillers")?.toSet() ?: RiddleMatcher.DEFAULT_FILLERS,
                splitApostrophe = o.optBoolean("splitApostrophe", false),
                prefixes = strings("prefixes") ?: emptyList(),
                typoMinLen = o.optInt("typoMinLen", 7),
                typoDoubleLen = o.optInt("typoDoubleLen", 12),
            )
        }
    }
}

// --- riddle pack (feat/riddle-pack) --- answer matching for typed riddle answers.
// Deliberately stricter than AnswerMatcher (no synonym table, no partial match): a riddle has ONE answer, so
// "tree" must not be accepted for "oak". scripts/riddles/riddle_norm.py mirrors normalize()/variants()/same().

object RiddleMatcher {
    /** Leading filler words that are dropped ("it is a clock", "the clock"). */
    val DEFAULT_FILLERS: Set<String> = setOf("a", "an", "the", "it", "its", "is", "are", "they", "theyre", "i", "think", "maybe", "this", "that", "answer")

    /**
     * Lower-case, accent-free, apostrophes removed, punctuation -> space, leading fillers dropped. Letters and digits of every
     * script are kept (see [TextFolding]); before the multilingual fix every non-ASCII letter was turned into a space, so an
     * answer typed in Arabic, Hindi, Cyrillic or CJK normalised to nothing and could never match.
     */
    fun normalize(s: String, profile: MatchProfile = MatchProfile.LEGACY): List<String> {
        val folded = TextFolding.fold(s)
        val sb = StringBuilder(folded.length)
        var i = 0
        while (i < folded.length) {
            val cp = folded.codePointAt(i)
            i += Character.charCount(cp)
            when {
                cp == '\''.code || cp == '\u2019'.code -> if (profile.splitApostrophe) sb.append(' ')
                cp == '&'.code -> sb.append(" and ")
                TextFolding.isWordCodePoint(cp) -> sb.appendCodePoint(cp)
                else -> sb.append(' ')
            }
        }
        var toks = sb.toString().split(' ').filter { it.isNotEmpty() }
        while (toks.size > 1 && toks.first() in profile.fillers) toks = toks.drop(1)
        if (profile.prefixes.isNotEmpty() && toks.isNotEmpty()) {
            val first = toks.first()
            val prefix = profile.prefixes.firstOrNull { first.startsWith(it) && first.length - it.length >= 2 }
            if (prefix != null) toks = listOf(first.removePrefix(prefix)) + toks.drop(1)
        }
        return toks
    }

    /** A token plus its simple singular forms, so "cities" ~ "city", "boxes" ~ "box", "leaves" ~ "leaf". */
    fun variants(t: String): Set<String> {
        // The singular rules are English: only apply them to plain ASCII tokens, never to Spanish, Arabic, Hindi... words.
        if (!t.all { it in 'a'..'z' || it in '0'..'9' }) return setOf(t)
        val v = mutableSetOf(t)
        if (t.length > 4 && t.endsWith("ies")) v += t.dropLast(3) + "y"
        if (t.length > 4 && t.endsWith("ves")) { v += t.dropLast(3) + "f"; v += t.dropLast(3) + "fe" }
        if (t.length > 3 && t.endsWith("es")) v += t.dropLast(2)
        if (t.length > 2 && t.endsWith("s") && !t.endsWith("ss")) v += t.dropLast(1)
        return v
    }

    /** Same words in the same order, each pair equal up to a plural form. */
    fun same(a: String, b: String, profile: MatchProfile = MatchProfile.LEGACY): Boolean {
        val ta = normalize(a, profile)
        val tb = normalize(b, profile)
        return ta.isNotEmpty() && ta.size == tb.size && ta.indices.all { i -> variants(ta[i]).any { it in variants(tb[i]) } }
    }

    private fun compact(s: String, profile: MatchProfile) = normalize(s, profile).joinToString("")

    /** Edits tolerated for a typo: none for short answers and numbers, one from the profile's minimum length (7 for the original pack), two from 12. */
    internal fun typoBudget(accepted: String, profile: MatchProfile = MatchProfile.LEGACY): Int {
        val c = compact(accepted, profile)
        return when {
            normalize(accepted, profile).any { it.length == 1 } -> 0 // "the letter M" must not accept "the letter R"
            c.length < profile.typoMinLen || c.all { it.isDigit() } -> 0
            c.length >= profile.typoDoubleLen -> 2
            else -> 1
        }
    }

    /** [strict] = a riddle whose answer has a common-word neighbour: it gets no typo tolerance at all. */
    fun matchesForm(input: String, accepted: String, profile: MatchProfile = MatchProfile.LEGACY, strict: Boolean = false): Boolean {
        if (same(input, accepted, profile)) return true
        val u = compact(input, profile)
        val c = compact(accepted, profile)
        if (u.isEmpty() || c.isEmpty()) return false
        if (u == c) return true // "tea pot" ~ "teapot"
        val budget = if (strict) 0 else typoBudget(accepted, profile)
        return budget > 0 && kotlin.math.abs(u.length - c.length) <= budget && editDistance(u, c) <= budget
    }

    fun isCorrect(input: String, riddle: Riddle): Boolean = riddle.acceptedAnswers.any { matchesForm(input, it, riddle.profile, riddle.strict) }

    /** Optimal string alignment distance: insert, delete, substitute or swap two neighbouring letters, each costs 1. */
    internal fun editDistance(a: String, b: String): Int {
        val d = Array(a.length + 1) { IntArray(b.length + 1) }
        for (i in 0..a.length) d[i][0] = i
        for (j in 0..b.length) d[0][j] = j
        for (i in 1..a.length) for (j in 1..b.length) {
            val cost = if (a[i - 1] == b[j - 1]) 0 else 1
            d[i][j] = minOf(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) d[i][j] = minOf(d[i][j], d[i - 2][j - 2] + 1)
        }
        return d[a.length][b.length]
    }
}
