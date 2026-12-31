package app.lagnabiodata.core

data class DocRow(val fieldId: String, val label: String, val value: String)
data class DocSection(val id: String, val title: String, val rows: List<DocRow>)

/** What gets printed, in order, with every empty field left out. */
data class BiodataDocument(
    val invocation: String?,
    val heading: String,
    val name: String,
    val sections: List<DocSection>,
) {
    companion object {
        fun build(config: AppConfig, biodata: Biodata): BiodataDocument {
            val lang = biodata.lang
            return BiodataDocument(
                invocation = biodata.invocationFor(config.template(biodata.templateId)),
                heading = if (lang == Lang.MR) "परिचय पत्र" else "Marriage Biodata",
                name = biodata.fullName,
                sections = config.sections.mapNotNull { s ->
                    val rows = s.fields.filter { it.id != FULL_NAME }.mapNotNull { f -> row(f, biodata, lang) }
                    rows.takeIf { it.isNotEmpty() }?.let { DocSection(s.id, s.title.get(lang), it) }
                },
            )
        }

        internal fun row(f: Field, b: Biodata, lang: Lang): DocRow? =
            ValueText.format(f, b.values[f.id].orEmpty(), lang).takeIf { it.isNotEmpty() }
                ?.let { DocRow(f.id, f.label.get(lang), it) }
    }
}

/** One thing that takes up height on the page. The painter measures it; [Paginator] decides where it goes. */
data class Block(
    val lineHeights: List<Float>,
    val spaceBefore: Float = 0f,
    /** Keeps a heading with the block after it. */
    val keepWithNext: Boolean = false,
) {
    val height: Float get() = lineHeights.sum()
}

/** Lines [fromLine, toLine) of block [block], drawn with their top at [y]. */
data class Slice(val block: Int, val fromLine: Int, val toLine: Int, val y: Float)

object Paginator {
    /**
     * Fills pages top to bottom. A block that doesn't fit moves to the next page whole; one taller than
     * a full page is split between lines, so no text is ever cut off or lost.
     */
    fun paginate(blocks: List<Block>, firstPageTop: Float, pageTop: Float, pageBottom: Float): List<List<Slice>> {
        val full = pageBottom - pageTop
        require(full > 0 && firstPageTop >= pageTop) { "page has no room" }
        val pages = mutableListOf(mutableListOf<Slice>())
        var y = firstPageTop

        fun newPage() {
            pages += mutableListOf<Slice>()
            y = pageTop
        }

        blocks.forEachIndexed { i, b ->
            val atTop = pages.last().isEmpty() && y == pageTop
            val gap = if (pages.last().isEmpty()) 0f else b.spaceBefore
            val next = if (b.keepWithNext) blocks.getOrNull(i + 1) else null
            val needed = gap + b.height + (next?.let { it.spaceBefore + minOf(it.height, it.lineHeights.take(2).sum()) } ?: 0f)
            when {
                y + needed <= pageBottom -> y += gap
                b.height <= full && !atTop -> newPage()
                else -> y += gap
            }
            var from = 0
            while (from < b.lineHeights.size) {
                var to = from
                var h = 0f
                while (to < b.lineHeights.size && y + h + b.lineHeights[to] <= pageBottom) h += b.lineHeights[to++]
                if (to == from) {
                    if (y > pageTop) { newPage(); continue }
                    h = b.lineHeights[to++] // a single line taller than the page: draw it anyway
                }
                pages.last() += Slice(i, from, to, y)
                y += h
                from = to
                if (from < b.lineHeights.size) newPage()
            }
        }
        return pages
    }
}

/** Page measurements in PDF points (A4 = 595 x 842). Text sizes suit older readers and WhatsApp on a phone. */
data class LayoutSpec(
    val margin: Float,
    val rowText: Float,
    val sectionText: Float,
    val nameText: Float,
    val invocationText: Float,
    val rowGap: Float,
    val sectionGap: Float,
    /** Share of the content width given to labels. */
    val labelShare: Float,
    val photoWidth: Float,
    val photoHeight: Float,
    /** True when the photo sits across the top, false when it sits beside the first rows. */
    val photoOnTop: Boolean,
    val centreHeadings: Boolean,
) {
    companion object {
        const val PAGE_WIDTH = 595
        const val PAGE_HEIGHT = 842

        fun of(kind: LayoutKind): LayoutSpec = when (kind) {
            LayoutKind.BORDERED -> LayoutSpec(52f, 12.5f, 15f, 23f, 13f, 5f, 13f, 0.36f, 118f, 150f, false, true)
            LayoutKind.EDITORIAL -> LayoutSpec(48f, 12.5f, 13.5f, 30f, 12.5f, 6f, 16f, 0.34f, 124f, 158f, false, false)
            LayoutKind.PHOTO -> LayoutSpec(46f, 12.5f, 15f, 26f, 12.5f, 5f, 13f, 0.36f, 210f, 250f, true, true)
        }
    }
}
