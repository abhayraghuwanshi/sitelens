package app.lagnabiodata.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.lagnabiodata.core.ForWhom
import app.lagnabiodata.core.FormStep
import app.lagnabiodata.core.Invocations
import app.lagnabiodata.core.fill
import app.lagnabiodata.ui.FieldEditor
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
import app.lagnabiodata.vm.FormViewModel
import app.lagnabiodata.vm.SectionsViewModel
import app.lagnabiodata.vm.TopLineViewModel

/** One step of the form. [single] means it was opened to change just this part. */
@Composable
fun FormScreen(vm: FormViewModel, single: Boolean, onBack: () -> Unit, onDone: (last: Boolean) -> Unit) {
    val s = words
    val state by vm.ui.collectAsStateWithLifecycle()
    val ui = state ?: return Page(s.edit, onBack) { CircularProgressIndicator() }
    val title = when (val step = ui.step) {
        FormStep.Who -> s.whoTitle
        is FormStep.Fields -> step.section.title.get(LocalLang.current)
        FormStep.Photo -> s.photoTitle
    }
    Page(
        title, onBack,
        actions = { if (!single) QuietButton(s.skip) { onDone(ui.isLast) } },
        bottom = { MainButton(if (single) s.done else s.next) { if (vm.next()) onDone(ui.isLast) } },
    ) {
        if (!single) {
            Text(s.stepOf.fill(ui.index + 1, ui.count), style = MaterialTheme.typography.labelMedium)
            LinearProgressIndicator(progress = { (ui.index + 1f) / ui.count }, modifier = Modifier.fillMaxWidth())
        }
        if (ui.saveFailed) Note(s.saveFailed, error = true)
        when (val step = ui.step) {
            FormStep.Who -> PickOne(
                listOf(ForWhom.SELF to s.whoSelf, ForWhom.SIBLING to s.whoSibling, ForWhom.DAUGHTER to s.whoDaughter, ForWhom.SON to s.whoSon),
                ui.biodata.forWhom, vm::setWho,
            )
            is FormStep.Fields -> {
                Note(s.optionalNote)
                step.section.fields.forEach { f ->
                    key(f.id) {
                        FieldEditor(f, ui.biodata.values[f.id].orEmpty(), ui.problems[f.id]) { vm.setValue(f, it) }
                    }
                }
                if (!ui.saveFailed) Note(s.autosaved)
            }
            FormStep.Photo -> PhotoStep(vm)
        }
    }
}

@Composable
private fun PhotoStep(vm: FormViewModel) {
    val s = words
    val photo by vm.photo.collectAsStateWithLifecycle()
    val failed by vm.photoFailed.collectAsStateWithLifecycle()
    // The system picker gives access to just the picked photo, so no permission is asked.
    val picker = rememberLauncherForActivityResult(PickVisualMedia()) { uri -> if (uri != null) vm.setPhoto(uri) }
    fun pick() = picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))

    Note(s.photoNote)
    if (failed) Note(s.photoFailed, error = true)
    val picture = photo
    if (picture == null) {
        SecondButton(s.photoPick) { pick() }
    } else {
        Image(picture.asImageBitmap(), s.photoTitle, Modifier.fillMaxWidth().heightIn(max = LagnaTheme.space.card))
        SecondButton(s.photoChange) { pick() }
        QuietButton(s.photoRemove) { vm.removePhoto() }
    }
}

/** Where to go to change something in a finished biodata. */
@Composable
fun SectionsScreen(vm: SectionsViewModel, onBack: () -> Unit, onOpen: (Int) -> Unit) {
    val s = words
    val links by vm.links.collectAsStateWithLifecycle()
    Page(s.edit, onBack) {
        links.forEach { l ->
            SecondButton((l.title ?: s.photoTitle) + "  (${l.filled}/${l.total})") { onOpen(l.step) }
        }
    }
}

@Composable
fun TopLineScreen(vm: TopLineViewModel, onBack: () -> Unit) {
    val s = words
    val start = vm.initial ?: Invocations.DEFAULT
    var text by rememberSaveable { mutableStateOf(start) }
    var own by rememberSaveable { mutableStateOf(start.isNotEmpty() && start !in Invocations.suggestions) }
    val ownKey = "own"
    Page(s.topLine, onBack, bottom = { MainButton(s.done, onClick = onBack) }) {
        Note(s.topLineNote)
        PickOne(
            Invocations.suggestions.map { it to it } + listOf("" to s.topLineNone, ownKey to s.topLineOwn),
            if (own) ownKey else text,
        ) {
            own = it == ownKey
            if (!own) {
                text = it
                vm.set(it)
            }
        }
        if (own) Panel {
            OutlinedTextField(
                text,
                {
                    text = it.take(Invocations.MAX_LENGTH)
                    vm.set(text)
                },
                Modifier.fillMaxWidth(), singleLine = true, textStyle = MaterialTheme.typography.bodyLarge,
            )
        }
    }
}
