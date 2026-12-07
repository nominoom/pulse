import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val localProps = Properties().apply {
    listOf(
        rootProject.file("local.properties"),
        rootProject.file("android-companion/local.properties")
    ).forEach { file ->
        if (file.exists()) {
            file.inputStream().use { load(it) }
        }
    }
}

fun resolveConfig(keys: List<String>, fallback: String): String {
    for (key in keys) {
        val fromLocal = localProps.getProperty(key)?.trim()?.trimEnd('/')
        if (!fromLocal.isNullOrEmpty()) return fromLocal
        val fromGradle = (project.findProperty(key) as String?)?.trim()?.trimEnd('/')
        if (!fromGradle.isNullOrEmpty()) return fromGradle
    }
    return fallback
}

val defaultApiUrl = resolveConfig(
    listOf("PULSE_DEFAULT_API_URL", "PULSE_API_BASE_URL"),
    "https://pulse-sepia-gamma.vercel.app"
)
val defaultSyncSecret = resolveConfig(listOf("PULSE_SYNC_SECRET"), "")

android {
    namespace = "com.pulse.companion"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.pulse.companion"
        minSdk = 28
        targetSdk = 34
        versionCode = 100
        versionName = "1.0.0"

        buildConfigField("String", "DEFAULT_API_BASE_URL", "\"$defaultApiUrl\"")
        buildConfigField("String", "DEFAULT_SYNC_SECRET", "\"$defaultSyncSecret\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.10.01")
    implementation(composeBom)

    // Jetpack Compose Material 3
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.activity:activity-compose:1.9.3")

    // Core, Lifecycle & Coroutines
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")

    // Android Health Connect (reads Pixel Watch metrics synced by Fitbit / Health Services)
    implementation("androidx.health.connect:connect-client:1.1.0-alpha10")

    // WorkManager for battery-efficient periodic background synchronization
    implementation("androidx.work:work-runtime-ktx:2.9.1")

    // Wear OS Data Layer API (receives optional live heart-rate stream from paired Pixel Watch)
    implementation("com.google.android.gms:play-services-wearable:18.2.0")

    // HTTPS upload & encrypted token storage
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
}
