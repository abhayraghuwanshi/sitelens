package app.lagnabiodata.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import app.lagnabiodata.core.Field
import app.lagnabiodata.core.FieldKind
import app.lagnabiodata.core.Problem
import app.lagnabiodata.core.SimpleDate
import app.lagnabiodata.core.ValueText
import app.lagnabiodata.ui.theme.LagnaTheme

/** One field of the form, whatever its type in the config. The label sits above, always in view. */
@Composable
fun FieldEditor(field: Field, value: String, problem: Problem?, onChange: (String) -> Unit) {
    val s = words
    val lang = LocalLang.current
    Column(verticalArrangement = Arrangement.spacedBy(LagnaTheme.space.xs)) {
        Text(field.label.get(lang), style = MaterialTheme.typography.titleSmall)
        when (field.kind) {
            FieldKind.TEXT, FieldKind.MULTILINE, FieldKind.PHONE -> TypedField(field, value, problem, onChange)
            FieldKind.CHOICE -> ChoiceField(field, value, onChange)
            FieldKind.DATE -> DateField(ValueText.format(field, value, lang), value, onChange)
            FieldKind.TIME -> TimeField(ValueText.format(field, value, lang), value, onChange)
        }
        val message = when (problem) {
            Problem.NAME_MISSING -> s.nameMissing
            Problem.REQUIRED_MISSING -> s.required
            Problem.PHONE_LOOKS_WRONG -> s.phoneHint
            Problem.DATE_IN_FUTURE -> s.dateFuture
            Problem.DATE_INVALID -> s.dateInvalid
            null -> null
        }
        if (message != null) Note(message, error = true)
    }
}

@Composable
private fun TypedField(field: Field, value: String, problem: Problem?, onChange: (String) -> Unit) {
    // The box keeps its own copy: text that comes back late from storage breaks Marathi keyboards mid-word.
    var text by rememberSaveable(field.id) { mutableStateOf(value) }
    val multiline = field.kind == FieldKind.MULTILINE
    OutlinedTextField(
        value = text,
        onValueChange = {
            text = it
            onChange(it)
        },
        modifier = Modifier.fillMaxWidth().heightIn(min = LagnaTheme.space.touch),
        textStyle = MaterialTheme.typography.bodyLarge,
        isError = problem != null,
        singleLine = !multiline,
        minLines = if (multiline) 3 else 1,
        shape = MaterialTheme.shapes.small,
        keyboardOptions = KeyboardOptions(
            capitalization = if (field.kind == FieldKind.PHONE) KeyboardCapitalization.None else KeyboardCapitalization.Words,
            keyboardType = if (field.kind == FieldKind.PHONE) KeyboardType.Phone else KeyboardType.Text,
            imeAction = if (multiline) ImeAction.Default else ImeAction.Next,
        ),
    )
}

/** Looks like a field, opens a picker. */
@Composable
private fun PickerBox(text: String, placeholder: String, onClear: (() -> Unit)?, onOpen: () -> Unit) {
    val space = LagnaTheme.space
    Surface(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onOpen),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(space.line, MaterialTheme.colorScheme.outline),
    ) {
        Row(Modifier.heightIn(min = space.touch).padding(horizontal = space.m), verticalAlignment = Alignment.CenterVertically) {
            Text(
                text.ifEmpty { placeholder },
                Modifier.weight(1f),
                style = MaterialTheme.typography.bodyLarge,
                color = if (text.isEmpty()) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            )
            if (onClear != null) TextButton(onClear) { Text(words.clear) }
        }
    }
}

@Composable
private fun ChoiceField(field: Field, value: String, onChange: (String) -> Unit) {
    val lang = LocalLang.current
    val options = field.choices.map { it.id to it.label.get(lang) }
    var open by remember { mutableStateOf(false) }
    PickerBox(
        text = options.firstOrNull { it.first == value }?.second.orEmpty(),
        placeholder = words.choose,
        onClear = if (value.isEmpty()) null else ({ onChange("") }),
    ) { open = true }
    if (open) AlertDialog(
        onDismissRequest = { open = false },
        title = { Text(field.label.get(lang)) },
        text = {
            LazyColumn {
                items(options, key = { it.first }) { (id, label) ->
                    Box(
                        Modifier.fillMaxWidth().heightIn(min = LagnaTheme.space.touch)
                            .clickable(role = Role.Button) { onChange(id); open = false },
                        Alignment.CenterStart,
                    ) {
                        Text(
                            label,
                            style = MaterialTheme.typography.titleMedium,
                            color = if (id == value) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                        )
                    }
                }
            }
        },
        confirmButton = { TextButton({ open = false }) { Text(words.cancel) } },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DateField(shown: String, value: String, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    PickerBox(shown, words.chooseDate, if (value.isEmpty()) null else ({ onChange("") })) { open = true }
    if (open) {
        val start = SimpleDate.parse(value)?.toUtcMillis()
        val picker = rememberDatePickerState(
            initialSelectedDateMillis = start,
            // Opens near the usual birth years instead of today.
            initialDisplayedMonthMillis = start ?: SimpleDate(1998, 1, 1).toUtcMillis(),
            yearRange = 1940..SimpleDate.fromUtcMillis(System.currentTimeMillis()).year,
        )
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton({
                    picker.selectedDateMillis?.let { onChange(SimpleDate.fromUtcMillis(it).iso()) }
                    open = false
                }) { Text(words.ok) }
            },
            dismissButton = { TextButton({ open = false }) { Text(words.cancel) } },
        ) { DatePicker(picker) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TimeField(shown: String, value: String, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    PickerBox(shown, words.chooseTime, if (value.isEmpty()) null else ({ onChange("") })) { open = true }
    if (open) {
        val parts = value.split(':').mapNotNull { it.toIntOrNull() }
        val picker = rememberTimePickerState(parts.getOrElse(0) { 6 }, parts.getOrElse(1) { 0 }, is24Hour = false)
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Text(words.chooseTime) },
            text = { TimePicker(picker) },
            confirmButton = {
                TextButton({
                    onChange("${picker.hour.toString().padStart(2, '0')}:${picker.minute.toString().padStart(2, '0')}")
                    open = false
                }) { Text(words.ok) }
            },
            dismissButton = { TextButton({ open = false }) { Text(words.cancel) } },
        )
    }
}
