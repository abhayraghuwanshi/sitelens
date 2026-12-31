package app.lagnabiodata.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import app.lagnabiodata.AppGraph
import app.lagnabiodata.core.Lang
import app.lagnabiodata.core.Strings
import app.lagnabiodata.ui.screens.ExportScreen
import app.lagnabiodata.ui.screens.FormScreen
import app.lagnabiodata.ui.screens.ListScreen
import app.lagnabiodata.ui.screens.PreviewScreen
import app.lagnabiodata.ui.screens.ReelPrivacyScreen
import app.lagnabiodata.ui.screens.SectionsScreen
import app.lagnabiodata.ui.screens.SettingsScreen
import app.lagnabiodata.ui.screens.StartScreen
import app.lagnabiodata.ui.screens.TemplateScreen
import app.lagnabiodata.ui.screens.TopLineScreen
import app.lagnabiodata.ui.theme.LagnaTheme
import app.lagnabiodata.vm.ExportViewModel
import app.lagnabiodata.vm.FormViewModel
import app.lagnabiodata.vm.ListViewModel
import app.lagnabiodata.vm.PreviewViewModel
import app.lagnabiodata.vm.ReelPrivacyViewModel
import app.lagnabiodata.vm.SectionsViewModel
import app.lagnabiodata.vm.SettingsViewModel
import app.lagnabiodata.vm.StartViewModel
import app.lagnabiodata.vm.TemplateViewModel
import app.lagnabiodata.vm.TopLineViewModel

val LocalLang = staticCompositionLocalOf { Lang.MR }

/** The app's words in the chosen language. */
val words: Strings @Composable get() = Strings.of(LocalLang.current)

// Not called "id": the entry has an id of its own, which would win.
private val NavBackStackEntry.biodataId: String get() = arguments?.getString("id").orEmpty()

@Composable
fun LagnaRoot(graph: AppGraph) {
    val lang by graph.settings.lang.collectAsStateWithLifecycle()
    CompositionLocalProvider(LocalLang provides lang) {
        LagnaTheme { Screens(graph, rememberNavController()) }
    }
}

/** Which screen leads where. Every form is a screen of its own. */
@Composable
private fun Screens(graph: AppGraph, nav: NavHostController) {
    // Ignores a second tap while the screen is already going away.
    val back: () -> Unit = { if (nav.previousBackStackEntry != null) nav.popBackStack() }
    fun toPreview(id: String) = nav.navigate("preview/$id") { popUpTo("start") }

    NavHost(nav, startDestination = "start") {
        composable("start") {
            StartScreen(
                vm = viewModel { StartViewModel(graph) },
                onNew = { nav.navigate("new") },
                onList = { nav.navigate("list") },
                onSettings = { nav.navigate("settings") },
            )
        }
        composable("new") {
            TemplateScreen(viewModel { TemplateViewModel(graph, null) }, back) { id ->
                nav.navigate("form/$id/0/new") { popUpTo("start") }
            }
        }
        composable("list") {
            ListScreen(
                vm = viewModel { ListViewModel(graph) },
                onBack = back,
                onNew = { nav.navigate("new") },
                onOpen = { nav.navigate("preview/$it") },
                onEdit = { nav.navigate("sections/$it") },
                onExport = { nav.navigate("export/$it") },
            )
        }
        composable("template/{id}") { e ->
            TemplateScreen(viewModel { TemplateViewModel(graph, e.biodataId) }, back) { back() }
        }
        composable("sections/{id}") { e ->
            SectionsScreen(viewModel { SectionsViewModel(graph, e.biodataId) }, back) { step -> nav.navigate("form/${e.biodataId}/$step/edit") }
        }
        // mode "new" walks through all steps; "edit" is one step, then back.
        composable("form/{id}/{step}/{mode}") { e ->
            val step = e.arguments?.getString("step")?.toIntOrNull() ?: 0
            val single = e.arguments?.getString("mode") == "edit"
            FormScreen(viewModel { FormViewModel(graph, e.biodataId, step) }, single, back) { last ->
                when {
                    single -> back()
                    last -> toPreview(e.biodataId)
                    else -> nav.navigate("form/${e.biodataId}/${step + 1}/new")
                }
            }
        }
        composable("preview/{id}") { e ->
            PreviewScreen(
                vm = viewModel { PreviewViewModel(graph, e.biodataId) },
                onBack = back,
                onEdit = { nav.navigate("sections/${e.biodataId}") },
                onDesign = { nav.navigate("template/${e.biodataId}") },
                onTopLine = { nav.navigate("topline/${e.biodataId}") },
                onExport = { nav.navigate("export/${e.biodataId}") },
            )
        }
        composable("topline/{id}") { e -> TopLineScreen(viewModel { TopLineViewModel(graph, e.biodataId) }, back) }
        composable("export/{id}") { e ->
            ExportScreen(
                vm = viewModel { ExportViewModel(graph, e.biodataId) },
                onBack = back,
                onFixName = { step -> nav.navigate("form/${e.biodataId}/$step/edit") },
                onReelPrivacy = { nav.navigate("reelprivacy/${e.biodataId}") },
            )
        }
        composable("reelprivacy/{id}") { e -> ReelPrivacyScreen(viewModel { ReelPrivacyViewModel(graph, e.biodataId) }, back) }
        composable("settings") { SettingsScreen(viewModel { SettingsViewModel(graph) }, back) }
    }
}
