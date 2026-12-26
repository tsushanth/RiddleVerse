plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)       // required on Kotlin 2.x
    alias(libs.plugins.kotlin.serialization)
    id("com.google.gms.google-services")
    id("kotlin-kapt")
}

android {
    namespace = "com.kreativekoala.riddleverse"
    compileSdk = 36

    signingConfigs {
        create("release") {
            storeFile = file(providers.gradleProperty("ANDROID_UPLOAD_STORE_FILE").get())
            storePassword = providers.gradleProperty("ANDROID_UPLOAD_STORE_PASSWORD").get()
            keyAlias = providers.gradleProperty("ANDROID_UPLOAD_KEY_ALIAS").get()
            keyPassword = providers.gradleProperty("ANDROID_UPLOAD_KEY_PASSWORD").get()
        }
    }

    defaultConfig {
        applicationId = "com.kreativekoala.riddleverse"
        minSdk = 26
        targetSdk = 36
        versionCode = 217
        versionName = "217.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // API base URL for sharing games
        buildConfigField("String", "API_BASE_URL", "\"https://puzzleverseai.com\"")
        // Feedback answers (RevenueCat cancel survey, 14-day "What kept you away?") go to the shared lifecycle store:
        // Supabase project shufmkocfnjnlwshqrue, Edge Function `lifecycle`, app id `riddleverse`. The per-app report key
        // is never written to a file: pass it as ORG_GRADLE_PROJECT_lifecycleAppKey="$(security find-generic-password
        // -s LIFECYCLE_KEY_RIDDLEVERSE -w)". Without it the kit sends nothing (answers stay on the phone); a release
        // bundle refuses to build without it (see the check at the end of this file).
        buildConfigField("String", "LIFECYCLE_BASE_URL", "\"${(project.findProperty("lifecycleBaseUrl") as String?) ?: "https://shufmkocfnjnlwshqrue.supabase.co/functions/v1/lifecycle"}\"")
        buildConfigField("String", "LIFECYCLE_APP_KEY", "\"${(project.findProperty("lifecycleAppKey") as String?) ?: ""}\"")
        // Google sign-in: Firebase first, Supabase (signInWithIdToken) when Firebase fails or is unavailable. One switch
        // could later make Supabase the first choice; default off.
        buildConfigField("boolean", "SUPABASE_GOOGLE_PRIMARY", "${(project.findProperty("rv.supabaseGooglePrimary") as String?) == "true"}")
        // TEST BUILDS ONLY, never set for a Play upload: sign-in behaves as if Firebase Auth were down, so the Supabase
        // fallback (and the Supabase-only signed-in state) can be tried on a phone. The bundle check below refuses it.
        buildConfigField("boolean", "SIMULATE_FIREBASE_AUTH_DOWN", "${(project.findProperty("rv.simulateFirebaseAuthDown") as String?) == "true"}")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isReturnDefaultValues = true  // android.util.Log etc. are no-ops on the JVM
        unitTests.isIncludeAndroidResources = true  // Robolectric Compose layout tests need R.string.*
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    // The in-app language picker (AppCompatDelegate.setApplicationLocales) offers languages other than the device language.
    // With the default language splits Play only delivers the device language's strings, so on Android 8-12 a player who
    // picks Hindi on an English phone would keep English. Ship every language in the base APK (strings only, a few hundred KB).
    bundle {
        language {
            enableSplit = false
        }
    }

    packaging {
        resources {
            excludes += setOf(
                "META-INF/versions/9/OSGI-INF/MANIFEST.MF",
                "META-INF/DEPENDENCIES",
                "META-INF/LICENSE",
                "META-INF/LICENSE.txt",
                "META-INF/NOTICE",
                "META-INF/NOTICE.txt"
            )
        }
    }

    buildTypes {
        release {
            // R8 shrink + obfuscate (Play flags DEX obfuscation below threshold). mapping.txt goes
            // into the bundle, so Play deobfuscates crashes. Keep rules: proguard-rules.pro.
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = signingConfigs.getByName("release")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    configurations.all {
        exclude(group = "com.intellij", module = "annotations")
        resolutionStrategy.eachDependency {
            if (requested.group == "org.jetbrains.kotlinx" && requested.name.startsWith("kotlinx-serialization")) {
                useVersion(libs.versions.serialization.get())
            }
            if (requested.group == "org.jetbrains.kotlinx" && requested.name.startsWith("kotlinx-coroutines")) {
                useVersion(libs.versions.coroutines.get())
            }
        }
    }
}

// Replaces the deprecated android { kotlinOptions { jvmTarget = "17" } }
// block — hard compile error under AGP 9's Kotlin DSL script compilation.
kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.8.0")
    implementation("androidx.browser:browser:1.7.0")

    implementation("io.github.jan-tennert.supabase:supabase-kt:2.0.4")
    implementation("io.github.jan-tennert.supabase:postgrest-kt:2.0.4")

    implementation("io.ktor:ktor-client-android:2.3.7")
    implementation("io.ktor:ktor-client-core:2.3.7")
    implementation("io.ktor:ktor-utils:2.3.7")

    implementation("androidx.navigation:navigation-compose:2.7.6")

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.constraintlayout.compose.android)
    implementation(libs.androidx.storage)

    // Room - ONLY THESE THREE LINES
    implementation(libs.androidx.room.common.jvm)   // if you want common, optional
    kapt(libs.androidx.room.compiler)
    implementation("androidx.room:room-runtime:2.8.1")
    implementation("androidx.room:room-ktx:2.8.1")

    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)

    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:okhttp-sse:4.12.0")

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.compose.material)
    implementation(libs.coil.compose)

    implementation("io.coil-kt:coil-compose:2.5.0")
    implementation("androidx.compose.foundation:foundation:1.5.4")
    implementation("androidx.compose.material3:material3:1.2.0")
    implementation("androidx.compose.material:material-icons-extended:1.6.1")

    implementation(libs.material.icons.extended)
    implementation("com.google.android.material:material:1.11.0")
    implementation("androidx.compose.foundation:foundation-layout:1.5.4")

    implementation(platform("com.google.firebase:firebase-bom:33.0.0"))
    implementation("com.google.firebase:firebase-auth-ktx")
    implementation("com.google.firebase:firebase-firestore-ktx")
    // firebase-perf removed (Dec 2026): nothing in the app used it, and its eager init (FirebasePerfEarly / AppStartTrace,
    // plus the Firebase Sessions DataStore it pulls in) ran on the main thread in FirebaseInitProvider: the top startup ANR
    // stacks on low-end phones. The Gradle perf plugin was never applied, so only automatic traces are lost.
    implementation("com.google.firebase:firebase-messaging-ktx")

    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.retrofit2:retrofit:2.9.0")
    implementation("com.squareup.retrofit2:converter-gson:2.9.0")
    implementation("com.google.code.gson:gson:2.10.1")

    implementation("org.json:json:20231013")
    implementation("com.airbnb.android:lottie-compose:6.1.0")

    implementation("com.google.android.gms:play-services-auth:21.3.0")
    // Play in-app updates (optional prompt behind a remote flag, see InAppUpdate.kt). Adds no permission.
    implementation("com.google.android.play:app-update:2.1.0")

    implementation("com.jakewharton.timber:timber:5.0.1")
    implementation(libs.kotlinx.coroutines.android)

    implementation(libs.androidx.media3.common.ktx)
    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.ui)
    implementation(libs.play.services.measurement.api)
    implementation(libs.androidx.animation.core.android)
    implementation(libs.androidx.animation.android)
    implementation(libs.androidx.foundation.layout.android)
    implementation(libs.androidx.foundation.android)
    implementation(libs.transport.api)
    // Bumped from 8.13.0: Play rejects uploads on Play Billing Library < 8.0.0
    // (8.13.0 pulled in billing:7.1.1; the whole 8.x RevenueCat line still does).
    // RevenueCat only moves to Billing Library 8.3.0 in their 10.0.0 release, so
    // this is a RevenueCat major-version bump, not just a patch bump. Pinned to
    // exactly 10.0.0 (not latest 10.22.1) to take only the change that's needed.
    // RevenueCat's own 10.0.0 breaking-change notes: minSdk 21->23 (no-op here,
    // this app's minSdk is already 26) and a workaround for restoring CONSUMED
    // one-time products was removed - only a risk for products misconfigured as
    // consumable that should be non-consumable. Not verified against the actual
    // Play Console / RevenueCat dashboard product configuration from here.
    implementation("com.revenuecat.purchases:purchases:10.0.0")
    implementation("com.revenuecat.purchases:purchases-ui:10.0.0")
    // UserSignalKit: records feedback answers (cancel survey, return check-in) for the shared lifecycle store.
    implementation(project(":usersignal"))
    implementation(project(":paywallkit"))
    // Optional translated paywall strings (headline, buttons, footer) for the languages RiddleVerse ships.
    implementation(project(":paywallkit-translations"))
    implementation(project(":crosspromokit"))
    implementation(project(":ratingkit"))
    implementation(project(":whatsnew"))
    implementation(project(":enjoy"))
    implementation("com.github.tiktok:tiktok-business-android-sdk:1.6.0")
    implementation(libs.play.services.fido)
    implementation(libs.androidx.glance)
    // Declared only so MyApplication can init them off the startup path (Configuration.Provider, async EmojiCompat); same
    // versions the graph already resolves (WorkManager via Glance, emoji2 via AppCompat/Compose), so nothing is upgraded.
    implementation("androidx.work:work-runtime:2.7.1")
    implementation("androidx.emoji2:emoji2:1.3.0")
    implementation(libs.identity.jvm)
    implementation("androidx.collection:collection-ktx:1.4.0")

    // Accompanist Pager for onboarding tutorial
    implementation("com.google.accompanist:accompanist-pager:0.30.1")
    implementation("com.google.accompanist:accompanist-pager-indicators:0.30.1")

    testImplementation(libs.junit)
    testImplementation("org.robolectric:robolectric:4.15.1")
    testImplementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.androidx.ui.test.junit4)
    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.ui.test.junit4)
    debugImplementation(libs.androidx.ui.tooling)
    debugImplementation(libs.androidx.ui.test.manifest)
}
// A release bundle without the lifecycle key would silently keep every feedback answer on the phone.
gradle.taskGraph.whenReady {
    val releasing = allTasks.any { it.path == ":app:bundleRelease" || it.path == ":app:assembleRelease" }
    if (releasing && ((project.findProperty("lifecycleAppKey") as String?).isNullOrBlank())) {
        throw GradleException("lifecycleAppKey is empty: export ORG_GRADLE_PROJECT_lifecycleAppKey=\"\$(security find-generic-password -s LIFECYCLE_KEY_RIDDLEVERSE -w)\" before building a release")
    }
}
// The Firebase-down simulation is for phone tests of an APK only: a Play bundle must never carry it.
gradle.taskGraph.whenReady {
    val bundling = allTasks.any { it.path == ":app:bundleRelease" }
    if (bundling && (project.findProperty("rv.simulateFirebaseAuthDown") as String?) == "true") {
        throw GradleException("rv.simulateFirebaseAuthDown=true is for test APKs only; drop it before building the Play bundle")
    }
}
