package app.lagnabiodata.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import app.lagnabiodata.R
import app.lagnabiodata.ui.theme.LagnaTheme

/** The frame every screen shares: title, one scrolling column, and the main button within thumb's reach. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Page(
    title: String,
    onBack: (() -> Unit)?,
    snackbar: SnackbarHostState = remember { SnackbarHostState() },
    actions: @Composable () -> Unit = {},
    bottom: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val space = LagnaTheme.space
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(title) },
                navigationIcon = {
                    if (onBack != null) IconButton(onClick = onBack) { Icon(painterResource(R.drawable.ic_back), words.back) }
                },
                actions = { actions() },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            if (bottom != null) Box(Modifier.fillMaxWidth().navigationBarsPadding().imePadding(), Alignment.Center) {
                Column(
                    Modifier.widthIn(max = space.column).fillMaxWidth().padding(horizontal = space.m, vertical = space.s),
                    verticalArrangement = Arrangement.spacedBy(space.s),
                    content = bottom,
                )
            }
        },
    ) { inner ->
        Box(Modifier.fillMaxSize().padding(inner), Alignment.TopCenter) {
            Column(
                Modifier.widthIn(max = space.column).fillMaxWidth().verticalScroll(rememberScrollState()).padding(space.m),
                verticalArrangement = Arrangement.spacedBy(space.m),
                content = content,
            )
        }
    }
}

@Composable
fun MainButton(text: String, enabled: Boolean = true, onClick: () -> Unit) {
    Button(onClick, Modifier.fillMaxWidth().heightIn(min = LagnaTheme.space.touch), enabled, shape = MaterialTheme.shapes.medium) {
        Text(text, textAlign = TextAlign.Center)
    }
}

@Composable
fun SecondButton(text: String, enabled: Boolean = true, onClick: () -> Unit) {
    OutlinedButton(onClick, Modifier.fillMaxWidth().heightIn(min = LagnaTheme.space.touch), enabled, shape = MaterialTheme.shapes.medium) {
        Text(text, textAlign = TextAlign.Center)
    }
}

@Composable
fun QuietButton(text: String, enabled: Boolean = true, onClick: () -> Unit) {
    TextButton(onClick, Modifier.heightIn(min = LagnaTheme.space.touch), enabled) { Text(text) }
}

@Composable
fun Panel(content: @Composable ColumnScope.() -> Unit) {
    val space = LagnaTheme.space
    Surface(
        Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(space.line, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(space.m), verticalArrangement = Arrangement.spacedBy(space.s), content = content)
    }
}

@Composable
fun Note(text: String, error: Boolean = false) {
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium,
        color = if (error) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

/** Large rows to pick one of a few answers. */
@Composable
fun <T> PickOne(options: List<Pair<T, String>>, selected: T?, onPick: (T) -> Unit) {
    val space = LagnaTheme.space
    Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(space.s)) {
        options.forEach { (value, label) ->
            val on = value == selected
            Surface(
                Modifier.fillMaxWidth().selectable(on, role = Role.RadioButton) { onPick(value) },
                shape = MaterialTheme.shapes.medium,
                color = if (on) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainer,
                border = BorderStroke(space.line, if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
            ) {
                Row(
                    Modifier.heightIn(min = space.touch).padding(horizontal = space.m, vertical = space.s),
                    horizontalArrangement = Arrangement.spacedBy(space.m),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(on, onClick = null)
                    Text(label, style = MaterialTheme.typography.bodyLarge)
                }
            }
        }
    }
}
