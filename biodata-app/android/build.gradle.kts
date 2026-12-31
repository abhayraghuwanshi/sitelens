// The Android plugin is put on the classpath only when :app is part of the build, so :core can be
// built and tested without the Android SDK or Google's Maven repository.
buildscript {
    val withApp = (gradle as ExtensionAware).extensions.extraProperties["withApp"] as Boolean
    repositories {
        if (withApp) google()
        mavenCentral()
    }
    dependencies {
        classpath(libs.kotlin.gradle)
        classpath(libs.kotlin.serialization.gradle)
        if (withApp) {
            classpath(libs.agp)
            classpath(libs.kotlin.compose.gradle)
        }
    }
}
