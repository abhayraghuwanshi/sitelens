import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

val apiBaseUrl = providers.gradleProperty("lagna.apiBaseUrl").getOrElse("").trim().trimEnd('/')
val receiptPublicKey = providers.gradleProperty("lagna.receiptPublicKey").getOrElse("").trim()
val supportEmail = providers.gradleProperty("lagna.supportEmail").getOrElse("").trim()

val signingFile = rootProject.file("keystore.properties")
val signing = Properties().apply { if (signingFile.exists()) signingFile.inputStream().use { load(it) } }

android {
    namespace = "app.lagnabiodata"
    compileSdk { version = release(37) { minorApiLevel = 2 } }

    defaultConfig {
        applicationId = "app.lagnabiodata"
        minSdk = 24
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        buildConfigField("String", "RECEIPT_PUBLIC_KEY", "\"$receiptPublicKey\"")
        buildConfigField("String", "SUPPORT_EMAIL", "\"$supportEmail\"")
    }

    if (signingFile.exists()) {
        signingConfigs {
            create("upload") {
                storeFile = rootProject.file(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (signingFile.exists()) signingConfig = signingConfigs.getByName("upload")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging { resources.excludes += "META-INF/versions/9/OSGI-INF/MANIFEST.MF" }
}

// A release without these would take money and never unlock anything, so it must not build.
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    val url = apiBaseUrl
    val key = receiptPublicKey
    doFirst {
        if (!url.startsWith("https://")) throw GradleException("Set lagna.apiBaseUrl to the server's https address before a release build.")
        if (!Regex("[A-Za-z0-9_-]{43}").matches(key)) {
            throw GradleException("Set lagna.receiptPublicKey (32 bytes in base64url, 43 characters, from the server's keygen) before a release build.")
        }
    }
}

dependencies {
    implementation(project(":core"))
    implementation(libs.coroutines.android)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.lifecycle.viewmodel.compose)
    implementation(libs.navigation.compose)
    implementation(libs.core.ktx)
    implementation(libs.exif)
    implementation(libs.billing)
}
