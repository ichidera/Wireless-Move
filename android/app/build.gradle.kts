plugins {
    id("com.android.application")
}

val appVersionName = (project.findProperty("appVersionName") as String?) ?: "0.0.0"
val appVersionCode = (project.findProperty("appVersionCode") as String?)?.toIntOrNull() ?: 1

android {
    namespace = "io.github.ichidera.wirelessmove"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.ichidera.wirelessmove"
        minSdk = 26
        targetSdk = 34
        versionCode = appVersionCode
        versionName = appVersionName
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
