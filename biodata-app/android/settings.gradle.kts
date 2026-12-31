import java.util.Properties

rootProject.name = "lagna-biodata"

/**
 * `:core` is plain Kotlin and always builds. `:app` needs the Android SDK, so it is included only when one is found
 * (local.properties, ANDROID_HOME or ANDROID_SDK_ROOT). Force it either way with -PwithApp=true or -PwithApp=false.
 */
val sdkDir: String? = file("local.properties").takeIf { it.exists() }
    ?.let { f -> Properties().apply { f.inputStream().use { load(it) } }.getProperty("sdk.dir") }
    ?: System.getenv("ANDROID_HOME")?.takeIf { it.isNotBlank() }
    ?: System.getenv("ANDROID_SDK_ROOT")?.takeIf { it.isNotBlank() }

val withApp: Boolean = providers.gradleProperty("withApp").orNull?.toBoolean()
    ?: (sdkDir != null && file(sdkDir).isDirectory)

(gradle as ExtensionAware).extensions.extraProperties["withApp"] = withApp

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        if (withApp) google()
        mavenCentral()
    }
}

include(":core")
if (withApp) include(":app") else logger.lifecycle("No Android SDK found: building :core only.")
