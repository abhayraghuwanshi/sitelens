package app.lagnabiodata.ui.screens

import android.content.ActivityNotFoundException
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.CreateDocument
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.toggleable
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.lagnabiodata.core.Lang
import app.lagnabiodata.core.LayoutSpec
import app.lagnabiodata.core.UnlockState
import app.lagnabiodata.core.fill
import app.lagnabiodata.render.ReadyFile
import app.lagnabiodata.ui.LocalLang
import app.lagnabiodata.ui.MainButton
import app.lagnabiodata.ui.Note
import app.lagnabiodata.ui.Page
import app.lagnabiodata.ui.Panel
import app.lagnabiodata.ui.PickOne
import app.lagnabiodata.ui.QuietButton
import app.lagnabiodata.ui.SecondButton
import app.lagnabiodata.ui.theme.LagnaTheme
import app.lagnabiodata.ui.words
import app.lagnabiodata.vm.ExportViewModel
import app.lagnabiodata.vm.PreviewViewModel
import app.lagnabiodata.vm.ProductUi
import app.lagnabiodata.vm.ReelPrivacyViewModel
import app.lagnabiodata.vm.SettingsViewModel
import app.lagnabiodata.vm.Work
import app.lagnabiodata.vm.text
import kotlinx.coroutines.launch

@Composable
fun PreviewScreen(
    vm: PreviewViewModel,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onDesign: () -> Unit,
    onTopLine: () -> Unit,
    onExport: () -> Unit,
) {
    val s = words
    val ui by vm.ui.collectAsStateWithLifecycle()
    Page(s.previewTitle, onBack, bottom = { MainButton(s.downloadShare, onClick = onExport) }) {
        when {
            ui.failed -> Note(s.previewFailed, error = true)
            ui.pages.isEmpty() -> CircularProgressIndicator()
            else -> ui.pages.forEachIndexed { i, page ->
                val label = s.pageOf.fill(i + 1, ui.pages.size)
                if (ui.pages.size > 1) Text(label, style = MaterialTheme.typography.labelMedium)
                Image(
                    page.asImageBitmap(), label,
                    Modifier.fillMaxWidth().aspectRatio(LayoutSpec.PAGE_WIDTH / LayoutSpec.PAGE_HEIGHT.toFloat()),
                )
            }
        }
        SecondButton(s.edit, onClick = onEdit)
        SecondButton(s.changeDesign, onClick = onDesign)
        if (ui.hasTopLine) SecondButton(s.topLine, onClick = onTopLine)
        Text(s.printLanguage, style = MaterialTheme.typography.titleSmall)
        PickOne(listOf(Lang.MR to s.marathi, Lang.EN to s.english), ui.lang, vm::setLang)
    }
}

@Composable
fun ExportScreen(vm: ExportViewModel, onBack: () -> Unit, onFixName: (Int) -> Unit, onReelPrivacy: () -> Unit) {
    val s = words
    val ui by vm.ui.collectAsStateWithLifecycle()
    val work by vm.work.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val busy = work is Work.Pdf || work is Work.Reel
    LaunchedEffect(vm, s) { vm.notices.collect { snackbar.showSnackbar(it.text(s)) } }

    Page(s.exportTitle, onBack, snackbar) {
        if (ui.nameMissing) {
            Text(s.nameNeededTitle, style = MaterialTheme.typography.titleLarge)
            MainButton(s.nameMissing) { onFixName(ui.nameStep) }
            return@Page
        }
        WorkPanel(vm, work, snackbar)
        Panel {
            Text(s.freePdf, style = MaterialTheme.typography.titleMedium)
            Text(s.free, style = MaterialTheme.typography.headlineSmall)
            SecondButton(s.makeFreePdf, enabled = !busy) { vm.makePdf(clean = false) }
        }
        if (ui.hasPdf) Panel {
            Text(s.bought, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.tertiary)
            MainButton(s.makeCleanPdf, enabled = !busy) { vm.makePdf(clean = true) }
            if (ui.hasReel) {
                MainButton(s.makeReel, enabled = !busy) { vm.makeReel() }
                QuietButton(s.reelPrivacy, onClick = onReelPrivacy)
                if (ui.reelLeftOut > 0) Note(s.reelLeftOut.fill(ui.reelLeftOut))
            }
        }
        ui.products.filter { it.state != UnlockState.UNLOCKED }.forEach { ProductPanel(vm, it) }
        if (!ui.buyingAvailable && ui.products.any { it.state == UnlockState.LOCKED }) Note(s.buyUnavailable)
        Note(s.priceNote)
    }
}

@Composable
private fun ProductPanel(vm: ExportViewModel, p: ProductUi) {
    val s = words
    val activity = LocalActivity.current
    Panel {
        Text(p.title, style = MaterialTheme.typography.titleMedium)
        Text(p.price, style = MaterialTheme.typography.headlineSmall)
        when (p.state) {
            UnlockState.LOCKED -> {
                if (p.openElsewhere) Note(s.openElsewhere)
                if (p.lastNotCompleted) Note(s.notCompleted)
                MainButton(s.buy.fill(p.price), enabled = p.canBuy && activity != null) { activity?.let { vm.buy(it, p.id) } }
            }
            UnlockState.WAITING_FOR_PAYMENT -> Waiting(s.waitingPayment, vm)
            UnlockState.CONFIRMING -> Waiting(s.confirming, vm)
            UnlockState.USED_ELSEWHERE -> Note(s.usedElsewhere)
            UnlockState.UNLOCKED -> Unit
        }
    }
}

@Composable
private fun Waiting(text: String, vm: ExportViewModel) {
    LinearProgressIndicator(Modifier.fillMaxWidth())
    Note(text)
    SecondButton(words.checkAgain) { vm.checkAgain() }
}

/** What is being made right now, or the finished file with ways to send and keep it. */
@Composable
private fun WorkPanel(vm: ExportViewModel, work: Work, snackbar: SnackbarHostState) {
    val s = words
    when (work) {
        Work.Idle -> Unit
        Work.Pdf -> Panel { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        is Work.Reel -> Panel {
            KeepScreenOn()
            Text(s.reelMaking, style = MaterialTheme.typography.titleMedium)
            LinearProgressIndicator(progress = { work.progress }, modifier = Modifier.fillMaxWidth())
            QuietButton(s.cancel) { vm.cancel() }
        }
        is Work.Failed -> Panel { Note(if (work.reel) s.reelFailed else s.pdfFailed, error = true) }
        is Work.Ready -> ReadyPanel(vm, work.file, snackbar)
    }
}

@Composable
private fun ReadyPanel(vm: ExportViewModel, ready: ReadyFile, snackbar: SnackbarHostState) {
    val s = words
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    // The system's own "save as" screen, so no storage permission is needed.
    val saver = rememberLauncherForActivityResult(remember(ready.mime) { CreateDocument(ready.mime) }) { uri ->
        if (uri != null) vm.save(ready, uri) { ok ->
            scope.launch { snackbar.showSnackbar(if (ok) s.savedToPhone else s.saveToPhoneFailed) }
        }
    }
    Panel {
        Text(s.fileReady, style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.tertiary)
        MainButton(s.share) {
            try {
                context.startActivity(vm.shareIntent(ready, s.share))
            } catch (_: ActivityNotFoundException) {
                scope.launch { snackbar.showSnackbar(s.nothingToShare) }
            }
        }
        SecondButton(s.saveToPhone) {
            try {
                saver.launch(ready.file.name)
            } catch (_: ActivityNotFoundException) {
                scope.launch { snackbar.showSnackbar(s.saveToPhoneFailed) }
            }
        }
        QuietButton(s.done) { vm.dismiss() }
    }
}

@Composable
private fun KeepScreenOn() {
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
}

@Composable
fun ReelPrivacyScreen(vm: ReelPrivacyViewModel, onBack: () -> Unit) {
    val s = words
    val switches by vm.switches.collectAsStateWithLifecycle()
    Page(s.reelPrivacy, onBack, bottom = { MainButton(s.done, onClick = onBack) }) {
        Note(s.reelPrivacyNote)
        if (switches.isEmpty()) Note(s.reelPrivacyEmpty)
        switches.forEach { item ->
            Panel {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = LagnaTheme.space.touch)
                        .toggleable(item.on, role = Role.Switch) { vm.set(item.row.fieldId, it) },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(item.row.label, style = MaterialTheme.typography.titleSmall)
                        Text(item.row.value, style = MaterialTheme.typography.bodyLarge)
                    }
                    Switch(item.on, onCheckedChange = null)
                }
            }
        }
    }
}

@Composable
fun SettingsScreen(vm: SettingsViewModel, onBack: () -> Unit) {
    val s = words
    Page(s.settings, onBack) {
        Text(s.appLanguage, style = MaterialTheme.typography.titleMedium)
        PickOne(listOf(Lang.MR to s.marathi, Lang.EN to s.english), LocalLang.current, vm::setLang)
        Panel {
            Text(s.privacyTitle, style = MaterialTheme.typography.titleMedium)
            Text(s.privacyLong, style = MaterialTheme.typography.bodyLarge)
        }
        if (vm.supportEmail.isNotEmpty()) Panel {
            Text(s.help, style = MaterialTheme.typography.titleMedium)
            Text(s.helpNote.fill(vm.supportEmail), style = MaterialTheme.typography.bodyLarge)
        }
        Note(s.fontCredit)
    }
}
