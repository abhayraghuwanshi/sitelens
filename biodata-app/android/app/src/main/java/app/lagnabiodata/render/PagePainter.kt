package app.lagnabiodata.render

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.text.StaticLayout
import app.lagnabiodata.core.BiodataDocument
import app.lagnabiodata.core.Block
import app.lagnabiodata.core.Digits
import app.lagnabiodata.core.Lang
import app.lagnabiodata.core.LayoutKind
import app.lagnabiodata.core.LayoutSpec
import app.lagnabiodata.core.MotifKind
import app.lagnabiodata.core.Paginator
import app.lagnabiodata.core.Slice
import app.lagnabiodata.core.Template

/**
 * Draws the biodata's A4 pages in PDF points. The same code draws the PDF and the on-screen preview,
 * so what people see is what they get.
 */
class PagePainter(
    private val template: Template,
    private val doc: BiodataDocument,
    private val photo: Bitmap?,
    private val watermark: String?,
    private val lang: Lang,
    private val fonts: Fonts,
) {
    private sealed interface Item {
        class Title(val text: StaticLayout) : Item
        class Row(val label: StaticLayout, val value: StaticLayout, val valueX: Float) : Item
    }

    private val spec = LayoutSpec.of(template.layoutKind)
    private val colors = Palette(template.colors)
    private val motifs = Motifs(colors)
    private val width = LayoutSpec.PAGE_WIDTH.toFloat()
    private val height = LayoutSpec.PAGE_HEIGHT.toFloat()
    private val left = spec.margin
    private val contentWidth = width - 2 * spec.margin
    private val band = if (template.motifKind == MotifKind.NONE) 0f else 20f
    private val pageTop = spec.margin + band
    private val pageBottom = height - spec.margin - band
    private val footerY = height - spec.margin * 0.62f

    private val header = mutableListOf<Pair<StaticLayout, Float>>()
    private var photoBox: RectF? = null
    private val items = mutableListOf<Item>()
    private val pages: List<List<Slice>>

    val pageCount: Int get() = pages.size

    init {
        val firstTop = layOutHeader()
        pages = layOutBody(firstTop)
    }

    private fun layOutHeader(): Float {
        var y = pageTop
        fun add(text: String, paint: android.text.TextPaint, w: Float, centred: Boolean, gap: Float) {
            val l = layoutText(text, paint, w.toInt(), centred)
            header += l to y
            y += l.height + gap
        }
        doc.invocation?.let { add(it, textPaint(fonts.semibold, spec.invocationText, colors.accent), contentWidth, true, 6f) }
        val beside = photo != null && !spec.photoOnTop
        if (photo != null) {
            photoBox = if (spec.photoOnTop) {
                val x = (width - spec.photoWidth) / 2
                RectF(x, y + 2f, x + spec.photoWidth, y + 2f + spec.photoHeight).also { y = it.bottom + 10f }
            } else {
                val x = left + contentWidth - spec.photoWidth
                RectF(x, y + 2f, x + spec.photoWidth, y + 2f + spec.photoHeight)
            }
        }
        val w = if (beside) contentWidth - spec.photoWidth - PHOTO_GAP else contentWidth
        add(doc.heading, textPaint(fonts.regular, spec.sectionText, colors.accent), w, spec.centreHeadings, 0f)
        add(doc.name, textPaint(fonts.bold, spec.nameText, colors.ink), w, spec.centreHeadings, 8f)
        return y
    }

    private fun layOutBody(firstTop: Float): List<List<Slice>> {
        val title = textPaint(fonts.bold, spec.sectionText, colors.accent)
        val label = textPaint(fonts.semibold, spec.rowText, colors.accent)
        val value = textPaint(fonts.regular, spec.rowText, colors.ink)
        val besideBottom = photoBox?.takeIf { !spec.photoOnTop }?.let { it.bottom + 6f } ?: 0f
        val blocks = mutableListOf<Block>()
        var y = firstTop

        // Lines that start beside the photo are set narrower. Later ones use the full width.
        fun roomAt(gap: Float) = if (y + gap < besideBottom) contentWidth - spec.photoWidth - PHOTO_GAP else contentWidth
        fun add(item: Item, block: Block) {
            items += item
            blocks += block
            y += block.spaceBefore + block.height
        }
        doc.sections.forEach { s ->
            val t = layoutText(s.title, title, roomAt(spec.sectionGap).toInt())
            add(Item.Title(t), Block(t.lineHeights(), spec.sectionGap, keepWithNext = true))
            s.rows.forEach { r ->
                val room = roomAt(spec.rowGap)
                val labelWidth = room * spec.labelShare
                val valueWidth = room - labelWidth - COLUMN_GAP
                val l = layoutText(r.label, label, labelWidth.toInt())
                val v = layoutText(r.value, value, valueWidth.toInt())
                val lh = l.lineHeights()
                val vh = v.lineHeights()
                val lines = List(maxOf(lh.size, vh.size)) { i -> maxOf(lh.getOrElse(i) { 0f }, vh.getOrElse(i) { 0f }) }
                add(Item.Row(l, v, labelWidth + COLUMN_GAP), Block(lines, spec.rowGap))
            }
        }
        return Paginator.paginate(blocks, firstTop.coerceAtMost(pageBottom), pageTop, pageBottom)
    }

    fun draw(canvas: Canvas, page: Int) {
        canvas.drawColor(colors.paper)
        drawFrame(canvas)
        if (page == 0) {
            photoBox?.let { box -> photo?.let { motifs.photo(canvas, it, box, 1.5f) } }
            header.forEach { (l, y) -> l.drawLines(canvas, left, y) }
        }
        pages[page].forEach { s ->
            when (val item = items[s.block]) {
                is Item.Title -> item.text.drawLines(canvas, left, s.y, s.fromLine, s.toLine)
                is Item.Row -> {
                    item.label.drawLines(canvas, left, s.y, s.fromLine, s.toLine)
                    item.value.drawLines(canvas, left + item.valueX, s.y, s.fromLine, s.toLine)
                }
            }
        }
        drawFooter(canvas, page)
    }

    private fun drawFrame(c: Canvas) {
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
        val edge = spec.margin * 0.45f
        when (template.layoutKind) {
            LayoutKind.BORDERED -> {
                line.color = colors.accent; line.strokeWidth = 2.5f
                c.drawRect(edge, edge, width - edge, height - edge, line)
                line.color = colors.accent2; line.strokeWidth = 1f
                c.drawRect(edge + 5f, edge + 5f, width - edge - 5f, height - edge - 5f, line)
            }
            LayoutKind.EDITORIAL -> {
                line.color = colors.accent; line.strokeWidth = 3f
                c.drawLine(edge, edge, edge, height - edge, line)
            }
            LayoutKind.PHOTO -> {
                line.color = colors.accent; line.strokeWidth = 1f
                c.drawRect(edge, edge, width - edge, height - edge, line)
            }
        }
        val kind = template.motifKind
        val top = spec.margin * 0.72f
        motifs.band(c, kind, left, width - left, top, band * 0.95f)
        if (template.layoutKind != LayoutKind.EDITORIAL) motifs.band(c, kind, left, width - left, pageBottom + 2f, band * 0.8f)
    }

    private fun drawFooter(c: Canvas, page: Int) {
        val number = if (pageCount > 1) "${page + 1} / $pageCount".let { if (lang == Lang.MR) Digits.toDevanagari(it) else it } else null
        val text = listOfNotNull(watermark, number).joinToString("   ·   ")
        if (text.isEmpty()) return
        val paint = textPaint(fonts.regular, 9f, colors.ink).apply { alpha = 190 }
        val l = layoutText(text, paint, contentWidth.toInt(), centred = true, maxLines = 1)
        l.drawLines(c, left, footerY - l.height / 2f)
    }

    private companion object {
        const val PHOTO_GAP = 14f
        const val COLUMN_GAP = 8f
    }
}
