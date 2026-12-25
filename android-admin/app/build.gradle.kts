import java.io.File

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val appVersionCode = (project.findProperty("versionCode") as String?)?.toIntOrNull() ?: 1
val appVersionName = (project.findProperty("versionName") as String?)?.takeIf { it.isNotBlank() } ?: "1.0.0"

val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")?.trim()?.takeIf { it.isNotBlank() }
val keystorePassword =
    System.getenv("ANDROID_KEYSTORE_PASSWORD")?.replace("\r", "")?.replace("\n", "")?.takeIf { it.isNotEmpty() }
val keyAliasValue = System.getenv("ANDROID_KEY_ALIAS")?.trim()?.takeIf { it.isNotBlank() }
val keyPasswordValue =
    System.getenv("ANDROID_KEY_PASSWORD")?.replace("\r", "")?.replace("\n", "")?.takeIf { it.isNotEmpty() }
        ?: keystorePassword
val hasReleaseSigning =
    keystorePath != null &&
        keystorePassword != null &&
        keyAliasValue != null &&
        keyPasswordValue != null &&
        File(keystorePath).exists()

android {
    namespace = "top.botcreplayer.admin"
    compileSdk = 35

    defaultConfig {
        applicationId = "top.botcreplayer.admin"
        minSdk = 26
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersionName
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = File(keystorePath!!)
                storePassword = keystorePassword
                keyAlias = keyAliasValue
                keyPassword = keyPasswordValue
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
