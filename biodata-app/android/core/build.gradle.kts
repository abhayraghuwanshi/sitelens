import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("org.jetbrains.kotlin.jvm")
    id("org.jetbrains.kotlin.plugin.serialization")
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    api(libs.serialization.json)
    api(libs.coroutines.core)
    implementation(libs.bouncycastle)
    testImplementation(libs.kotlin.test)
    testImplementation(libs.junit)
}

// The config bundled in the app is tested here too, so a bad copy fails the build.
tasks.test {
    useJUnit()
    val bundled = rootProject.file("app/src/main/assets/config.json")
    inputs.files(bundled)
    systemProperty("bundledConfig", bundled.path)
    testLogging { events("failed"); showStackTraces = true }
}
