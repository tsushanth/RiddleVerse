package com.kreativekoala.riddleverse

import org.junit.Assert.assertEquals
import org.junit.Test

class EnjoyPromptTest {
    @Test fun hasTextGoesToAnalyticsAsABoolean() {
        assertEquals(mapOf<String, Any>("has_text" to true), EnjoyPrompt.analyticsParams(mapOf("has_text" to "true")))
        assertEquals(mapOf<String, Any>("has_text" to false), EnjoyPrompt.analyticsParams(mapOf("has_text" to "false")))
    }

    @Test fun otherParamsPassThrough() {
        assertEquals(emptyMap<String, Any>(), EnjoyPrompt.analyticsParams(emptyMap()))
        assertEquals(mapOf<String, Any>("x" to "y"), EnjoyPrompt.analyticsParams(mapOf("x" to "y")))
    }
}
