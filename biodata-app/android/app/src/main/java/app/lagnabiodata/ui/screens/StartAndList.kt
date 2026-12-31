package app.lagnabiodata.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.lagnabiodata.core.LayoutSpec
import app.lagnabiodata.core.ValueText
import app.lagnabiodata.core.fill
import app.lagnabiodata.ui.LocalLang
import app.lagnabiodata.ui.MainButton
import app.lagnabiodata.ui.Note
import app.lagnabiodata.ui.Page
import app.lagnabiodata.ui.Panel
import app.lagnabiodata.ui.QuietButton
import app.lagnabiodata.ui.SecondButton
import app.lagnabiodata.ui.theme.LagnaTheme
import app.lagnabiodata.ui.words
import app.lagnabiodata.vm.ListItem
import app.lagnabiodata.vm.ListViewModel
import app.lagnabiodata.vm.StartViewModel
import app.lagnabiodata.vm.TemplateViewModel

@Composable
fun StartScreen(vm: StartViewModel, onNew: () -> Unit, onList: () -> Unit, onSettings: () -> Unit) {
    val s = words
    val prices by vm.prices.collectAsStateWithLifecycle()
    val count by vm.count.collectAsStateWithLifecycle()
    Page(s.appName, onBack = null, actions = { QuietButton(s.settings, onClick = onSettings) }) {
        Text(s.startTagline, style = MaterialTheme.typography.headlineSmall)
        MainButton(s.newBiodata, onClick = onNew)
        SecondButton(if (count > 0) "${s.myBiodatas} ($count)" else s.myBiodatas, onClick = onList)
        Panel {
            Text(s.pricesTitle, style = MaterialTheme.typography.titleMedium)
            PriceRow(s.freePdf, s.free)
            prices.forEach { PriceRow(it.title, it.price) }
            Note(s.priceNote)
        }
        Note(s.privacyNote)
    }
}

@Composable
private fun PriceRow(title: String, price: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(LagnaTheme.space.m)) {
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        Text(price, style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
fun ListScreen(
    vm: ListViewModel,
    onBack: () -> Unit,
    onNew: () -> Unit,
    onOpen: (String) -> Unit,
    onEdit: (String) -> Unit,
    onExport: (String) -> Unit,
) {
    val s = words
    val lang = LocalLang.current
    val items by vm.items.collectAsStateWithLifecycle()
    var deleting by remember { mutableStateOf<ListItem?>(null) }
    Page(s.myBiodatas, onBack, bottom = { MainButton(s.newBiodata, onClick = onNew) }) {
        val list = items
        when {
            list == null -> CircularProgressIndicator()
            list.isEmpty() -> Note(s.emptyList)
            else -> list.forEach { item ->
                Panel {
                    Text(item.name.ifEmpty { s.unnamed }, style = MaterialTheme.typography.titleLarge)
                    Note(s.lastChanged.fill(ValueText.date(item.changedOn.iso(), lang)))
                    MainButton(s.downloadShare) { onExport(item.id) }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        QuietButton(s.open) { onOpen(item.id) }
                        QuietButton(s.edit) { onEdit(item.id) }
                        QuietButton(s.delete) { deleting = item }
                    }
                }
            }
        }
    }
    deleting?.let { item ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(s.deleteAsk) },
            text = { Text(if (item.canDelete) s.deleteWarn else s.deleteBlocked) },
            confirmButton = {
                if (item.canDelete) TextButton({ vm.delete(item.id); deleting = null }) { Text(s.delete) }
            },
            dismissButton = { TextButton({ deleting = null }) { Text(s.cancel) } },
        )
    }
}

@Composable
fun TemplateScreen(vm: TemplateViewModel, onBack: () -> Unit, onChosen: (String) -> Unit) {
    val s = words
    val lang = LocalLang.current
    val cards by vm.cards.collectAsStateWithLifecycle()
    Page(s.pickTemplate, onBack) {
        Note(s.pickTemplateNote)
        cards.forEach { card ->
            val name = card.template.name.get(lang)
            Panel {
                Text(name, style = MaterialTheme.typography.titleLarge)
                val picture = card.picture
                if (picture != null) Image(
                    picture.asImageBitmap(), name,
                    Modifier.fillMaxWidth().aspectRatio(LayoutSpec.PAGE_WIDTH / LayoutSpec.PAGE_HEIGHT.toFloat()),
                ) else CircularProgressIndicator()
                MainButton(s.useThis, enabled = card.template.id != vm.current) { onChosen(vm.choose(card.template.id)) }
            }
        }
    }
}
