package app.lagnabiodata.core

import java.io.File
import kotlin.test.*

class ConfigTest {
    private val text = File(System.getProperty("bundledConfig")).readText()

    @Test fun `bundled config is usable and matches the contract`() {
        assertEquals(emptyList(), ConfigParser.problems(bundled))
        assertEquals(49, bundled.product("clean_pdf")!!.priceInr)
        assertEquals(listOf("pdf", "reel"), bundled.product("pdf_reel")!!.includes)
        assertEquals(listOf("fullName"), bundled.allFields.filter { it.required }.map { it.id })
        assertEquals(setOf("address", "phone", "phoneAlt"), bundled.allFields.filter { it.private }.map { it.id }.toSet())
    }

    @Test fun `every label has both languages`() {
        val labels = bundled.sections.map { it.title } + bundled.allFields.flatMap { f -> listOf(f.label) + f.choices.map { it.label } }
        assertTrue(labels.all { it.mr.isNotBlank() && it.en.isNotBlank() })
    }

    @Test fun `unknown layouts, motifs, field types and keys do not break an old app`() {
        val newer = text.replace("\"bordered\"", "\"hologram\"").replace("\"toran\"", "\"peacock\"")
            .replace("\"multiline\"", "\"voice\"").replaceFirst("{", "{\"somethingNew\":[1],")
        val c = assertNotNull(ConfigParser.parse(newer))
        assertEquals(LayoutKind.BORDERED, c.template("paithani").layoutKind)
        assertEquals(MotifKind.NONE, c.template("patrika").motifKind)
        assertEquals(FieldKind.TEXT, c.allFields.first { it.id == "siblings" }.kind)
    }

    @Test fun `broken configs are refused`() {
        assertNull(ConfigParser.parse("<html>502</html>"))
        assertNull(ConfigParser.parse(text.replaceFirst("#FFF8E8", "red")))
        assertNull(ConfigParser.parse(text.replace("\"fullName\"", "\"nameFull\"")))
        assertNull(ConfigParser.parse("""{"version":1}"""))
    }

    @Test fun `config choice prefers the server's unless it is older or needs a newer app`() {
        assertSame(bundled, ConfigChoice.pick(bundled, null, 1))
        val newer = bundled.copy(version = 2)
        assertSame(newer, ConfigChoice.pick(bundled, newer, 1))
        assertSame(bundled, ConfigChoice.pick(bundled, newer.copy(minAppVersion = 5), 1))
        assertSame(newer, ConfigChoice.pick(newer, bundled, 1))
    }

    @Test fun `unknown template falls back to the first`() = assertEquals("paithani", bundled.template("gone").id)
    @Test fun `colours are opaque`() = assertEquals(0xFF8A1458.toInt(), parseColor("#8A1458"))

    @Test fun `strings are complete in both languages with the same blanks to fill`() {
        val fields = Strings::class.java.declaredFields.filter { it.type == String::class.java }
        assertTrue(fields.size > 80)
        fields.forEach { f ->
            f.isAccessible = true
            val mr = f.get(Strings.of(Lang.MR)) as String
            val en = f.get(Strings.of(Lang.EN)) as String
            assertTrue(mr.isNotBlank() && en.isNotBlank(), f.name)
            assertEquals("{0}" in mr, "{0}" in en, f.name)
            assertEquals("{1}" in mr, "{1}" in en, f.name)
        }
        assertEquals("Step 2 of 7", Strings.of(Lang.EN).stepOf.fill(2, 7))
    }
}
