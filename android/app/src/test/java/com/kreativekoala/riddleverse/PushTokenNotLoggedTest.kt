package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The push token is a credential for sending to the device: it must not reach the system log, in full or in part. A source
 * scan (the log call and a token variable on one line), because the log call itself cannot be observed in a JVM test.
 */
class PushTokenNotLoggedTest {
    private val src = File("src/main/java/com/kreativekoala/riddleverse")
    private val logCall = Regex("""\b(Log\.[a-z]|println|Timber\.[a-z])\(""")
    private val tokenInText = Regex("""\$\{?\w*[tT]oken\w*""")

    private fun offenders(): List<String> = src.walkTopDown().filter { it.isFile && it.extension == "kt" }.flatMap { f ->
        f.readLines().mapIndexedNotNull { i, line ->
            if (logCall.containsMatchIn(line) && (tokenInText.containsMatchIn(line) || Regex("""[tT]oken\w*\.take\(""").containsMatchIn(line))) "${f.name}:${i + 1}: ${line.trim()}" else null
        }
    }.toList()

    @Test fun no_log_line_prints_a_push_token_or_part_of_one() {
        assertEquals(emptyList<String>(), offenders())
    }

    @Test fun the_scan_sees_the_files_it_is_meant_to_cover() {
        val names = src.walkTopDown().filter { it.isFile && it.extension == "kt" }.map { it.name }.toSet()
        for (n in listOf("MyApplication.kt", "MyFirebaseMessagingService.kt", "FCMTokenManager.kt", "PushRegistration.kt")) assertTrue(n, n in names)
        // The three lines that used to print the token, and the old wording, are gone.
        assertTrue(File(src, "MyApplication.kt").readText().contains("FCM token fetched"))
        assertTrue(File(src, "FCMTokenManager.kt").readText().contains("FCM token retrieved"))
    }

    @Test fun the_scan_itself_catches_the_old_lines() {
        val old = listOf(
            """Log.d(TAG, "FCM Token: ${'$'}token")""",
            """Log.d(TAG, "New FCM token received: ${'$'}token")""",
            """Log.d(TAG, "FCM Token retrieved: ${'$'}{token.take(20)}...")""",
            """Log.d(TAG, "New FCM token retrieved: ${'$'}{newToken.take(20)}...")""",
        )
        for (line in old) assertTrue(line, logCall.containsMatchIn(line) && (tokenInText.containsMatchIn(line) || Regex("""[tT]oken\w*\.take\(""").containsMatchIn(line)))
    }
}
