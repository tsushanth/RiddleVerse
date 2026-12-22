package com.kreativekoala.riddleverse

import java.io.File

/** Locates the shipped pack assets and the shared fixture file whatever the working directory of the test run is. */
internal object ContentPackTestSupport {
    private fun firstExisting(vararg candidates: String): File =
        candidates.map { File(it) }.firstOrNull { it.exists() } ?: error("none of ${candidates.toList()} exists from ${File(".").absolutePath}")

    val packsDir: File by lazy { firstExisting("src/main/assets/packs", "app/src/main/assets/packs", "android/app/src/main/assets/packs") }
    val fixtures: File by lazy {
        firstExisting(
            "../../scripts/content_packs/fixtures/matching_cases.json", "../scripts/content_packs/fixtures/matching_cases.json",
            "scripts/content_packs/fixtures/matching_cases.json",
        )
    }
    val manifestJson: String by lazy { File(packsDir, "manifest.json").readText(Charsets.UTF_8) }
    val manifest: PackManifest by lazy { ContentPackFormat.parseManifest(manifestJson) }
    val allPacks: List<LoadedPack> by lazy {
        manifest.packs.map { e -> ContentPackFormat.parsePack(e, File(packsDir, e.file.substringAfter('/')).readText(Charsets.UTF_8)) }
    }
}
