# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# ---- R8 (release minify, 2026-12-18) -------------------------------------
# Keep line numbers so Play can deobfuscate crash stack traces with mapping.txt.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Gson (2.10.1 ships no consumer rules) and Retrofit 2.9 (no consumer rules either).
# Gson reads and writes fields by name, and most models here have no @SerializedName,
# and they live in the app's root package next to UI code. So keep the field names
# (and no-arg constructors) of the app's own classes; classes and methods are still
# renamed and shrunk. TypeToken needs generic signatures.
# Keep every constructor, not only no-arg ones: a model that Gson alone creates (PuzzleData has
# no no-arg constructor and no `PuzzleData(...)` call) is otherwise made abstract by R8, and Gson
# then throws "Abstract classes can't be instantiated" (custom puzzles failed to open).
-keepattributes Signature, InnerClasses, EnclosingMethod, *Annotation*
-keepclassmembers class com.kreativekoala.riddleverse.** {
    !static !transient <fields>;
    <init>(...);
}
-keep,allowobfuscation,allowshrinking class com.google.gson.reflect.TypeToken
-keep,allowobfuscation,allowshrinking class * extends com.google.gson.reflect.TypeToken
-keepclassmembers,allowobfuscation interface * {
    @retrofit2.http.* <methods>;
}
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation
-dontwarn retrofit2.KotlinExtensions
-dontwarn retrofit2.KotlinExtensions$*

# Firestore maps these with getters/setters and a no-arg constructor (toObject / set).
-keep class com.kreativekoala.riddleverse.CompetitiveRankingManager$GlobalPuzzleStats { *; }
-keep class com.kreativekoala.riddleverse.CompetitiveRankingManager$UserRankingData { *; }

# util/DebugLogger reads BuildConfig.DEBUG by reflection; without this it logs in release.
-keep class com.kreativekoala.riddleverse.BuildConfig { public static final boolean DEBUG; }

# WebView bridges (GameWebViewComposable).
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Optional SDKs that are not on the classpath (same as the unminified build, where these
# references were already dangling): TikTok's install-referrer hook.
-dontwarn com.android.installreferrer.api.InstallReferrerClient$Builder
-dontwarn com.android.installreferrer.api.InstallReferrerClient
-dontwarn com.android.installreferrer.api.InstallReferrerStateListener

# Firebase finds component registrars by name from the manifest; keep their no-arg
# constructors so the -ktx registrars load (otherwise ComponentDiscovery logs
# NoSuchMethodException for them).
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }

# WorkManager < 2.10 under R8 full mode: its consumer rule keeps InputMerger subclasses
# but not their constructors, and WorkManager creates OverwritingInputMerger by
# reflection. Without this every job fails with "Could not create Input Merger".
# (Worker constructors are already kept by work-runtime's own public <init>(...) rule.)
-keep class * extends androidx.work.InputMerger { <init>(); }
