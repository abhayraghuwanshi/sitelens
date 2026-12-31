package app.lagnabiodata.core

import kotlinx.serialization.Serializable

@Serializable
enum class ForWhom { SELF, SIBLING, DAUGHTER, SON }

/** One biodata as kept on the phone. Choice fields hold the choice id, dates "yyyy-MM-dd", times "HH:mm". */
@Serializable
data class Biodata(
    val id: String,
    val templateId: String,
    val forWhom: ForWhom? = null,
    /** Language of the labels printed on the biodata, separate from the app's own language. */
    val lang: Lang = Lang.MR,
    val values: Map<String, String> = emptyMap(),
    /** File name inside the app's private photo folder. */
    val photo: String? = null,
    /** The line at the top. Null means the usual one, an empty text means none. */
    val invocation: String? = null,
    /** Private fields the person chose to show in the reel. Empty by default. */
    val reelShow: Set<String> = emptySet(),
    val createdAt: Long = 0,
    val updatedAt: Long = 0,
) {
    val fullName: String get() = values[FULL_NAME].orEmpty().trim()

    fun withValue(fieldId: String, value: String): Biodata =
        copy(values = if (value.isEmpty()) values - fieldId else values + (fieldId to value))

    fun invocationFor(template: Template): String? {
        if (!template.invocation) return null
        return (invocation ?: Invocations.DEFAULT).trim().ifEmpty { null }
    }
}

object Invocations {
    const val DEFAULT = "॥ श्री गणेशाय नमः ॥"
    const val MAX_LENGTH = 60
    val suggestions = listOf(DEFAULT, "॥ श्री गणेश प्रसन्न ॥", "॥ श्री कुलस्वामिनी प्रसन्न ॥")
}

/** The steps of the form, one screen each. */
sealed interface FormStep {
    data object Who : FormStep
    data class Fields(val section: Section) : FormStep
    data object Photo : FormStep

    companion object {
        fun all(config: AppConfig): List<FormStep> =
            listOf(Who) + config.sections.filter { it.fields.isNotEmpty() }.map(::Fields) + Photo

        /** The step that holds [fieldId], to send the person straight to what is missing. */
        fun indexOf(config: AppConfig, fieldId: String): Int =
            all(config).indexOfFirst { s -> s is Fields && s.section.fields.any { it.id == fieldId } }.coerceAtLeast(0)
    }
}

enum class Problem { NAME_MISSING, REQUIRED_MISSING, PHONE_LOOKS_WRONG, DATE_IN_FUTURE, DATE_INVALID }

object Validation {
    /**
     * Only a missing required field stops an export. Everything else is a hint next to the field,
     * because a landline or an unusual entry may well be what the person means.
     */
    fun blocks(p: Problem) = p == Problem.NAME_MISSING || p == Problem.REQUIRED_MISSING

    fun check(field: Field, value: String, today: SimpleDate): Problem? {
        val v = value.trim()
        if (v.isEmpty()) return when {
            field.id == FULL_NAME -> Problem.NAME_MISSING
            field.required -> Problem.REQUIRED_MISSING
            else -> null
        }
        return when (field.kind) {
            FieldKind.PHONE -> Problem.PHONE_LOOKS_WRONG.takeUnless { looksLikePhone(v) }
            FieldKind.DATE -> SimpleDate.parse(v).let {
                when {
                    it == null -> Problem.DATE_INVALID
                    it > today -> Problem.DATE_IN_FUTURE
                    else -> null
                }
            }
            else -> null
        }
    }

    fun blocking(config: AppConfig, biodata: Biodata, today: SimpleDate): Map<String, Problem> =
        config.allFields.mapNotNull { f ->
            check(f, biodata.values[f.id].orEmpty(), today)?.takeIf(::blocks)?.let { f.id to it }
        }.toMap()

    /** 10 digits after an optional +91, 91 or 0. Accepts Devanagari digits, spaces and dashes. */
    fun looksLikePhone(value: String): Boolean {
        val s = Digits.toLatin(value).filterNot { it in " -()." }
        return Regex("""(\+91|91|0)?[1-9]\d{9}""").matches(s)
    }
}

object Digits {
    fun toLatin(s: String): String = s.map { if (it in '०'..'९') '0' + (it - '०') else it }.joinToString("")
    fun toDevanagari(s: String): String = s.map { if (it in '0'..'9') '०' + (it - '0') else it }.joinToString("")
}

/** java.time needs Android 8, and this app supports Android 7. */
data class SimpleDate(val year: Int, val month: Int, val day: Int) : Comparable<SimpleDate> {
    override fun compareTo(other: SimpleDate) = compareValuesBy(this, other, { it.year }, { it.month }, { it.day })

    fun iso(): String =
        "${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}"

    /** Milliseconds at UTC midnight, which is what Material's date picker uses. */
    fun toUtcMillis(): Long {
        val y = if (month <= 2) year - 1L else year.toLong()
        val era = y.floorDiv(400L)
        val yoe = y - era * 400
        val doy = (153 * (month + (if (month > 2) -3 else 9)) + 2) / 5 + day - 1
        return (era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468) * 86_400_000L
    }

    companion object {
        fun parse(s: String): SimpleDate? {
            val m = Regex("""(\d{4})-(\d{2})-(\d{2})""").matchEntire(s) ?: return null
            val (y, mo, d) = m.destructured.toList().map(String::toInt)
            return SimpleDate(y, mo, d).takeIf { mo in 1..12 && d in 1..daysIn(y, mo) }
        }

        fun fromUtcMillis(ms: Long): SimpleDate {
            val z = ms.floorDiv(86_400_000L) + 719468
            val era = z.floorDiv(146097L)
            val doe = z - era * 146097
            val yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365
            val doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
            val mp = (5 * doy + 2) / 153
            val month = (if (mp < 10) mp + 3 else mp - 9).toInt()
            return SimpleDate((yoe + era * 400 + if (month <= 2) 1 else 0).toInt(), month, (doy - (153 * mp + 2) / 5 + 1).toInt())
        }

        private fun daysIn(y: Int, m: Int) = when (m) {
            2 -> if (y % 4 == 0 && (y % 100 != 0 || y % 400 == 0)) 29 else 28
            4, 6, 9, 11 -> 30
            else -> 31
        }
    }
}

/** Turns stored values into the words printed on the biodata. */
object ValueText {
    private val monthsMr = listOf("जानेवारी", "फेब्रुवारी", "मार्च", "एप्रिल", "मे", "जून", "जुलै", "ऑगस्ट", "सप्टेंबर", "ऑक्टोबर", "नोव्हेंबर", "डिसेंबर")
    private val monthsEn = listOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")

    fun format(field: Field, raw: String, lang: Lang): String {
        val v = raw.trim()
        if (v.isEmpty()) return ""
        return when (field.kind) {
            FieldKind.DATE -> date(v, lang)
            FieldKind.TIME -> time(v, lang)
            // A choice removed from a later config leaves the id behind. Never print that id.
            FieldKind.CHOICE -> field.choices.firstOrNull { it.id == v }?.label?.get(lang).orEmpty()
            else -> v
        }
    }

    fun date(iso: String, lang: Lang): String {
        val d = SimpleDate.parse(iso) ?: return iso
        return when (lang) {
            Lang.MR -> Digits.toDevanagari("${d.day} ${monthsMr[d.month - 1]} ${d.year}")
            Lang.EN -> "${d.day} ${monthsEn[d.month - 1]} ${d.year}"
        }
    }

    fun time(hhmm: String, lang: Lang): String {
        val m = Regex("""(\d{2}):(\d{2})""").matchEntire(hhmm) ?: return hhmm
        val h = m.groupValues[1].toInt()
        val min = m.groupValues[2]
        val h12 = if (h % 12 == 0) 12 else h % 12
        return when (lang) {
            Lang.EN -> "$h12:$min ${if (h < 12) "AM" else "PM"}"
            Lang.MR -> {
                val part = when (h) {
                    in 4..11 -> "सकाळी"
                    in 12..15 -> "दुपारी"
                    in 16..19 -> "सायंकाळी"
                    else -> "रात्री"
                }
                Digits.toDevanagari("$part $h12:$min")
            }
        }
    }
}
