package app.lagnabiodata.core

import kotlin.test.*

class ReelTest {
    private fun shownText(b: Biodata) = ReelPlan.build(bundled, b).scenes.toString()

    @Test fun `phone and address are left out by default`() {
        val s = shownText(sample("phoneAlt" to "9890011111"))
        assertFalse("98220" in s); assertFalse("98900" in s); assertFalse("कोथरूड" in s)
        assertTrue("राजेश" in s)
    }

    @Test fun `each private field is turned on separately`() {
        val s = shownText(sample().copy(reelShow = setOf("address")))
        assertTrue("कोथरूड" in s); assertFalse("98220" in s)
    }

    @Test fun `a phone field is private even if the config forgets to say so`() {
        val careless = bundled.copy(sections = bundled.sections.map { s -> s.copy(fields = s.fields.map { it.copy(private = false) }) })
        assertFalse("98220" in ReelPlan.build(careless, sample()).scenes.toString())
    }

    @Test fun `a phone number typed in another field is held back too`() {
        for (n in listOf("98220 12345", "९८२२०१२३४५", "+91-9822012345", "09822012345", "9 8 2 2 0 1 2 3 4 5")) {
            assertTrue(ReelPrivacy.hasPhoneNumber("मामा: राम $n"), n)
        }
        for (n in listOf("12,00,000", "1999", "५ फूट ४ इंच", "123456789012345")) assertFalse(ReelPrivacy.hasPhoneNumber(n), n)
        val b = sample("maternalUncle" to "राम जाधव 9822012345", "job" to "दुकान 9822012345")
        assertFalse("जाधव" in shownText(b)); assertFalse("दुकान" in shownText(b))
        assertEquals(setOf("maternalUncle", "job", "address", "phone"), ReelPrivacy.switches(bundled, b).map { it.fieldId }.toSet())
    }

    @Test fun `length is 12 to 15 seconds for a tiny and a full biodata`() {
        val full = Biodata(ID, "paithani", values = bundled.allFields.associate { f -> f.id to (f.choices.firstOrNull()?.id ?: "माहिती") })
        for (b in listOf(Biodata(ID, "paithani", values = mapOf("fullName" to "अ")), sample(), full)) {
            val p = ReelPlan.build(bundled, b)
            assertTrue(p.seconds in 11.9f..15f, "${p.seconds}")
            assertTrue(p.scenes.first() is ReelScene.Cover && p.scenes.last() is ReelScene.Closing)
        }
        val p = ReelPlan.build(bundled, full)
        assertTrue(p.leftOut > 0)
        assertTrue(p.scenes.filterIsInstance<ReelScene.Details>().any { "वडिलांचे नाव" in it.rows.map { r -> r.label } }, "family still gets a scene")
    }

    @Test fun `motion has no jumps`() {
        val p = ReelPlan.build(bundled, sample())
        val frames = (0 until p.frameCount).map(p::frame)
        frames.zipWithNext().forEach { (a, b) ->
            if (a.scene == b.scene) assertTrue(b.zoom >= a.zoom && b.zoom - a.zoom < 0.002f)
            else {
                assertEquals(b.scene, a.next); assertTrue(a.nextAlpha > 0.9f)
                assertTrue(kotlin.math.abs(b.zoom - a.nextZoom) < 0.002f, "${a.nextZoom} ${b.zoom}")
            }
        }
        assertNull(frames.last().next)
        assertTrue(frames.all { it.zoom in 1f..1.05f && it.nextAlpha in 0f..1f })
    }
}
