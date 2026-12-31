package app.lagnabiodata.core

import kotlin.test.*

class BiodataTest {
    private fun field(id: String) = bundled.allFields.first { it.id == id }

    @Test fun `only the name is needed`() {
        assertEquals(mapOf("fullName" to Problem.NAME_MISSING), Validation.blocking(bundled, Biodata(ID, "paithani"), today))
        assertTrue(Validation.blocking(bundled, Biodata(ID, "paithani", values = mapOf("fullName" to "अ")), today).isEmpty())
    }

    @Test fun `odd phone numbers are a hint, never a block`() {
        assertNull(Validation.check(field("phone"), "+91 98220-12345", today))
        assertNull(Validation.check(field("phone"), "९८२२० १२३४५", today))
        val p = Validation.check(field("phone"), "12345", today)
        assertEquals(Problem.PHONE_LOOKS_WRONG, p)
        assertFalse(Validation.blocks(p!!))
    }

    @Test fun `birth date checks`() {
        assertNull(Validation.check(field("birthDate"), "2000-02-29", today))
        assertEquals(Problem.DATE_INVALID, Validation.check(field("birthDate"), "1999-02-29", today))
        assertEquals(Problem.DATE_IN_FUTURE, Validation.check(field("birthDate"), "2027-01-01", today))
    }

    @Test fun `dates convert both ways for the picker`() {
        for (d in listOf(SimpleDate(1970, 1, 1), SimpleDate(1969, 12, 31), SimpleDate(2000, 2, 29), SimpleDate(1999, 3, 1), today)) {
            assertEquals(java.time.LocalDate.of(d.year, d.month, d.day).toEpochDay() * 86_400_000, d.toUtcMillis())
            assertEquals(d, SimpleDate.fromUtcMillis(d.toUtcMillis()))
        }
    }

    @Test fun `values read naturally in both languages`() {
        assertEquals("५ एप्रिल १९९९", ValueText.date("1999-04-05", Lang.MR))
        assertEquals("5 April 1999", ValueText.date("1999-04-05", Lang.EN))
        assertEquals("सकाळी ६:३०", ValueText.time("06:30", Lang.MR))
        assertEquals("रात्री १२:०५", ValueText.time("00:05", Lang.MR))
        assertEquals("12:05 AM", ValueText.time("00:05", Lang.EN))
        assertEquals("दुपारी १२:००", ValueText.time("12:00", Lang.MR))
        assertEquals("मेष", ValueText.format(field("rashi"), "mesh", Lang.MR))
        assertEquals("", ValueText.format(field("rashi"), "removed_choice", Lang.MR))
    }

    @Test fun `top line can be usual, own or off`() {
        val t = bundled.template("paithani")
        assertEquals(Invocations.DEFAULT, sample().invocationFor(t))
        assertEquals("॥ जय जिजाऊ ॥", sample().copy(invocation = " ॥ जय जिजाऊ ॥ ").invocationFor(t))
        assertNull(sample().copy(invocation = "").invocationFor(t))
        assertNull(sample().invocationFor(t.copy(invocation = false)))
    }

    @Test fun `document leaves out empty fields and sections`() {
        val doc = BiodataDocument.build(bundled, sample("education" to "  "))
        assertEquals(listOf("personal", "horoscope", "family", "contact"), doc.sections.map { it.id })
        assertTrue(doc.sections.flatMap { it.rows }.none { it.fieldId == "education" || it.fieldId == "fullName" })
        assertTrue(doc.sections.last().rows.any { it.value == "98220 12345" })
    }

    @Test fun `form has who first, photo last and one step per section`() {
        val steps = FormStep.all(bundled)
        assertEquals(FormStep.Who, steps.first())
        assertEquals(FormStep.Photo, steps.last())
        assertEquals(bundled.sections.size + 2, steps.size)
        assertEquals(1, FormStep.indexOf(bundled, "fullName"))
    }
}

class PaginatorTest {
    private fun line(n: Int, h: Float = 10f, before: Float = 0f, keep: Boolean = false) = Block(List(n) { h }, before, keep)

    @Test fun `short content stays on one page`() {
        val pages = Paginator.paginate(listOf(line(1), line(2, before = 5f)), 20f, 10f, 100f)
        assertEquals(1, pages.size)
        assertEquals(listOf(Slice(0, 0, 1, 20f), Slice(1, 0, 2, 35f)), pages[0])
    }

    @Test fun `a block that does not fit moves whole`() {
        val pages = Paginator.paginate(listOf(line(7), line(3, before = 5f)), 10f, 10f, 100f)
        assertEquals(listOf(Slice(1, 0, 3, 10f)), pages[1])
    }

    @Test fun `a heading never ends a page`() {
        val pages = Paginator.paginate(listOf(line(8), line(1, keep = true), line(2)), 10f, 10f, 100f)
        assertEquals(listOf(1, 2), pages[1].map { it.block })
    }

    @Test fun `every line is printed exactly once and inside the page`() {
        val r = java.util.Random(7)
        repeat(500) {
            val blocks = List(1 + r.nextInt(25)) { line(1 + r.nextInt(30), 5f + r.nextInt(12), r.nextInt(9).toFloat(), r.nextInt(5) == 0) }
            val pages = Paginator.paginate(blocks, 10f + r.nextInt(60), 10f, 100f)
            assertTrue(pages.none { it.isEmpty() } || pages[0].isEmpty() && pages.size > 1)
            blocks.forEachIndexed { i, b ->
                val lines = pages.flatten().filter { it.block == i }.flatMap { it.fromLine until it.toLine }
                assertEquals(b.lineHeights.indices.toList(), lines)
            }
            pages.forEach { p ->
                var bottom = 10f
                p.forEach { s ->
                    assertTrue(s.y >= bottom - 0.01f)
                    bottom = s.y + blocks[s.block].lineHeights.subList(s.fromLine, s.toLine).sum()
                    assertTrue(bottom <= 100.01f)
                }
            }
        }
    }

    @Test fun `a line taller than the page does not loop forever`() =
        assertEquals(1, Paginator.paginate(listOf(line(1, 500f)), 10f, 10f, 100f).size)
}
