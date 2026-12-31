package app.lagnabiodata.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

enum class Lang { MR, EN }

@Serializable
data class LocalText(val mr: String = "", val en: String = "") {
    /** Falls back to the other language rather than showing an empty label. */
    fun get(lang: Lang): String = when (lang) {
        Lang.MR -> mr.ifBlank { en }
        Lang.EN -> en.ifBlank { mr }
    }
}

@Serializable
data class AppConfig(
    val version: Int,
    val minAppVersion: Int = 1,
    val products: List<Product> = emptyList(),
    val templates: List<Template> = emptyList(),
    val sections: List<Section> = emptyList(),
    val flags: Flags = Flags(),
) {
    fun template(id: String): Template = templates.firstOrNull { it.id == id } ?: templates.first()
    fun product(id: String): Product? = products.firstOrNull { it.id == id }
    val allFields: List<Field> get() = sections.flatMap { it.fields }
}

@Serializable
data class Product(
    val id: String,
    val priceInr: Int,
    val title: LocalText = LocalText(),
    val includes: List<String> = emptyList(),
)

object Unlock {
    const val PDF = "pdf"
    const val REEL = "reel"
}

@Serializable
data class Flags(val reelEnabled: Boolean = true)

@Serializable
data class Template(
    val id: String,
    val name: LocalText = LocalText(),
    val layout: String = "bordered",
    val colors: TemplateColors = TemplateColors(),
    val motif: String = "none",
    val invocation: Boolean = true,
    val reel: Boolean = true,
) {
    val layoutKind: LayoutKind get() = LayoutKind.of(layout)
    val motifKind: MotifKind get() = MotifKind.of(motif)
}

@Serializable
data class TemplateColors(
    val paper: String = "#FFFFFF",
    val ink: String = "#222222",
    val accent: String = "#7A1F2B",
    val accent2: String = "#B98A2F",
)

/** An unknown name from a newer server config becomes the plainest choice, so old apps keep working. */
enum class LayoutKind {
    BORDERED, EDITORIAL, PHOTO;

    companion object {
        fun of(name: String) = entries.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: BORDERED
    }
}

enum class MotifKind {
    PAITHANI, WARLI, TORAN, NONE;

    companion object {
        fun of(name: String) = entries.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: NONE
    }
}

@Serializable
data class Section(val id: String, val title: LocalText = LocalText(), val fields: List<Field> = emptyList())

@Serializable
data class Field(
    val id: String,
    val label: LocalText = LocalText(),
    val type: String = "text",
    val required: Boolean = false,
    val private: Boolean = false,
    val choices: List<Choice> = emptyList(),
) {
    val kind: FieldKind get() = FieldKind.of(type)
}

@Serializable
data class Choice(val id: String, val label: LocalText = LocalText())

enum class FieldKind {
    TEXT, DATE, TIME, CHOICE, MULTILINE, PHONE;

    companion object {
        fun of(name: String) = entries.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: TEXT
    }
}

const val FULL_NAME = "fullName"

object ConfigParser {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    /** Returns null when the text can't safely drive the app; the caller then keeps the config it has. */
    fun parse(text: String): AppConfig? {
        val config = runCatching { json.decodeFromString<AppConfig>(text) }.getOrNull() ?: return null
        return config.takeIf { problems(it).isEmpty() }
    }

    fun problems(c: AppConfig): List<String> = buildList {
        if (c.version < 1) add("version must be 1 or more")
        if (c.templates.isEmpty()) add("no templates")
        if (c.products.isEmpty()) add("no products")
        c.products.filter { it.priceInr <= 0 || it.includes.isEmpty() }.forEach { add("product ${it.id} is incomplete") }
        c.templates.forEach { t ->
            listOf(t.colors.paper, t.colors.ink, t.colors.accent, t.colors.accent2)
                .filterNot(HEX::matches).forEach { add("template ${t.id}: bad colour $it") }
        }
        val fields = c.allFields
        if (fields.none { it.id == FULL_NAME }) add("no $FULL_NAME field")
        duplicates(fields.map { it.id }).forEach { add("field $it is there twice") }
        duplicates(c.templates.map { it.id }).forEach { add("template $it is there twice") }
        fields.filter { it.kind == FieldKind.CHOICE && it.choices.isEmpty() }.forEach { add("field ${it.id} has no choices") }
    }

    private val HEX = Regex("#[0-9A-Fa-f]{6}")
    private fun duplicates(ids: List<String>) = ids.groupingBy { it }.eachCount().filterValues { it > 1 }.keys
}

object ConfigChoice {
    /** The newest usable config that this app version understands; the bundled one is always usable. */
    fun pick(bundled: AppConfig, cached: AppConfig?, appVersion: Int): AppConfig =
        cached?.takeIf { it.version >= bundled.version && it.minAppVersion <= appVersion } ?: bundled
}

/** "#RRGGBB" to an opaque ARGB int. */
fun parseColor(hex: String): Int = (0xFF000000 or hex.removePrefix("#").toLong(16)).toInt()
