import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val localProps = Properties().apply {
    listOf(
        rootProject.file("local.properties"),
        rootProject.file("wear-os/local.properties")
    ).forEach { file ->
        if (file.exists()) {
            file.inputStream().use { load(it) }
        }
    }
}

fun resolveConfig(key: String, fallback: String): String {
    val fromLocal = localProps.getProperty(key)?.trim()?.trimEnd('/')
    if (!fromLocal.isNullOrEmpty()) return fromLocal
    val fromGradle = (project.findProperty(key) as String?)?.trim()?.trimEnd('/')
    if (!fromGradle.isNullOrEmpty()) return fromGradle
    return fallback
}

val defaultApiUrl = resolveConfig("PULSE_API_BASE_URL", "https://pulse-sepia-gamma.vercel.app")
val defaultSyncSecret = resolveConfig("PULSE_SYNC_SECRET", "")

android {
    namespace = "com.pulse.wear"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.pulse.wear"
        minSdk = 30 // Wear OS 3+ (Google Pixel Watch 1, 2, 3)
        targetSdk = 34
        versionCode = 300
        versionName = "3.0.0"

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

    // Wear OS Jetpack Compose
    implementation("androidx.wear.compose:compose-material:1.4.0")
    implementation("androidx.wear.compose:compose-foundation:1.4.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")

    // Core, Lifecycle & Coroutines
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-guava:1.9.0")

    // Android Health Services API (MeasureClient + PassiveMonitoringClient directly on watch)
    implementation("androidx.health:health-services-client:1.0.0")
    implementation("com.google.guava:guava:32.1.3-android")

    // Direct HTTPS upload from Pixel Watch to Vercel + AES-256-GCM encrypted preferences
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
}
