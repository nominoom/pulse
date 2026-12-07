plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val defaultApiUrl = (project.findProperty("PULSE_API_BASE_URL") as String?)
    ?: "https://your-pulse-app.vercel.app"

android {
    namespace = "com.pulse.wear"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.pulse.wear"
        minSdk = 30 // Wear OS 3+ (Google Pixel Watch 1, 2, 3)
        targetSdk = 34
        versionCode = 200
        versionName = "2.0.0"

        buildConfigField("String", "DEFAULT_API_BASE_URL", "\"$defaultApiUrl\"")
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
    implementation("androidx.compose.ui:ui-tooling-preview")

    // Lifecycle & Coroutines
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-service:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-guava:1.9.0")

    // Android Health Services API (Google Pixel Watch sensor pipeline)
    implementation("androidx.health:health-services-client:1.0.0")
    implementation("com.google.guava:guava:32.1.3-android")

    // OkHttp for direct HTTPS communication with Vercel API routes
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // EncryptedSharedPreferences for secure device token storage
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
}
