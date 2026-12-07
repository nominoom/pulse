pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "Pulse"

include(":wear-os")
project(":wear-os").projectDir = file("wear-os/app")

include(":android-companion")
project(":android-companion").projectDir = file("android-companion/app")
