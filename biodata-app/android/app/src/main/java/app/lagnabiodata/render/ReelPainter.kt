package app.lagnabiodata.render

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.text.StaticLayout
import app.lagnabiodata.core.MotifKind
import app.lagnabiodata.core.ReelPlan
import app.lagnabiodata.core.ReelScene
import app.lagnabiodata.core.Template

/** Draws one still scene of the reel, 1080 x 1920, with the same patterns and lettering as the pages. */
class ReelPainter(private val template: Template, private val photo: Bitmap?, private val fonts: Fonts) {
    private val colors = Palette(template.colors)
    private val motifs = Motifs(colors)
    private val w = ReelPlan.WIDTH.toFloat()
    private val h = ReelPlan.HEIGHT.toFloat()

    // Instagram and WhatsApp cover the top and bottom edges with their own buttons.
    private val side = 100f
    private val textWidth = (w - 2 * side).toInt()

    fun paint(scene: ReelScene): Bitmap {
        val bitmap = Bitmap.createBitmap(ReelPlan.WIDTH, ReelPlan.HEIGHT, Bitmap.Config.ARGB_8888)
        val c = Canvas(bitmap)
        c.drawColor(colors.paper)
        frame(c)
        when (scene) {
            is ReelScene.Cover -> cover(c, scene)
            is ReelScene.Details -> details(c, scene)
            is ReelScene.Closing -> closing(c, scene)
        }
        return bitmap
    }

    private fun frame(c: Canvas) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; color = colors.accent; strokeWidth = 6f }
        c.drawRect(44f, 44f, w - 44f, h - 44f, p)
        p.color = colors.accent2; p.strokeWidth = 2f
        c.drawRect(58f, 58f, w - 58f, h - 58f, p)
        if (template.motifKind != MotifKind.NONE) {
            motifs.band(c, template.motifKind, side, w - side, 90f, 84f)
            motifs.band(c, template.motifKind, side, w - side, h - 174f, 84f)
        }
    }

    private fun title(text: String, size: Float, color: Int, lines: Int) =
        fitText(text, textPaint(fonts.bold, size, color), textWidth, lines, size * 0.5f, true)

    private fun line(text: String, size: Float, color: Int, lines: Int = 1) =
        fitText(text, textPaint(fonts.semibold, size, color), textWidth, lines, size * 0.6f, true)

    private fun cover(c: Canvas, s: ReelScene.Cover) {
        val stack = buildList {
            add(title(s.name, 104f, colors.ink, 2) to 34f)
            s.highlights.forEach { add(line(it, 50f, colors.accent) to 10f) }
        }
        val top = s.invocation?.let { line(it, 54f, colors.accent) }
        top?.drawLines(c, side, 220f)
        if (photo != null) {
            val box = RectF((w - 660f) / 2, 350f, (w + 660f) / 2, 350f + 830f)
            motifs.photo(c, photo, box, 8f)
            stack(c, stack, 1230f)
        } else {
            stack(c, stack, (h - total(stack)) / 2)
        }
    }

    private fun details(c: Canvas, s: ReelScene.Details) {
        val stack = buildList {
            add(title(s.title, 76f, colors.accent, 1) to 50f)
            s.rows.forEach { r ->
                add(line(r.label, 38f, colors.accent) to 0f)
                add(fitText(r.value, textPaint(fonts.bold, 58f, colors.ink), textWidth, 2, 40f, true) to 34f)
            }
        }
        stack(c, stack, ((h - total(stack)) / 2).coerceAtLeast(200f))
    }

    private fun closing(c: Canvas, s: ReelScene.Closing) {
        val stack = listOf(title(s.name, 92f, colors.ink, 2) to 40f, line(s.line, 54f, colors.accent, 2) to 0f)
        stack(c, stack, (h - total(stack)) / 2)
    }

    private fun total(items: List<Pair<StaticLayout, Float>>) = items.sumOf { (it.first.height + it.second).toDouble() }.toFloat()

    private fun stack(c: Canvas, items: List<Pair<StaticLayout, Float>>, from: Float) {
        var y = from
        items.forEach { (l, gap) ->
            l.drawLines(c, side, y)
            y += l.height + gap
        }
    }
}
