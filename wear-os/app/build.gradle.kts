plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.pulse.companion.wear"
    compileSdk = 34

    defaultConfig {
        // Matches android-companion applicationId so Wear OS Data Layer pairs phone & watch APKs
        applicationId = "com.pulse.companion"
        minSdk = 30 // Wear OS 3+ (Google Pixel Watch 1, 2, 3)
        targetSdk = 34
        versionCode = 200
        versionName = "1.0.0"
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

    // Lifecycle & Coroutines
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-guava:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")

    // Android Health Services API (MeasureClient + PassiveMonitoringClient)
    implementation("androidx.health:health-services-client:1.0.0")
    implementation("com.google.guava:guava:32.1.3-android")

    // Wear OS Data Layer API (relays readings to paired Pixel phone; no direct internet needed)
    implementation("com.google.android.gms:play-services-wearable:18.2.0")
}
