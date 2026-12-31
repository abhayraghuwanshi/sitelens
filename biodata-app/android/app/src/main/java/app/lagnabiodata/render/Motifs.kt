package app.lagnabiodata.render

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import app.lagnabiodata.core.MotifKind
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

/** Border patterns, drawn as shapes so they stay sharp at any size. Shared by the PDF, previews and reel. */
class Motifs(private val colors: Palette) {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }

    /** A band [height] tall from [left] to [right], repeated a whole number of times. */
    fun band(canvas: Canvas, kind: MotifKind, left: Float, right: Float, top: Float, height: Float) {
        if (kind == MotifKind.NONE) return
        val count = ((right - left) / (height * if (kind == MotifKind.TORAN) 1.1f else 1.5f)).roundToInt().coerceAtLeast(1)
        val step = (right - left) / count
        for (i in 0 until count) {
            val cx = left + step * (i + 0.5f)
            when (kind) {
                MotifKind.PAITHANI -> lotus(canvas, cx, top, step, height)
                MotifKind.TORAN -> leaf(canvas, cx, top, step, height, i % 2 == 0)
                MotifKind.WARLI -> dancer(canvas, cx, top, height, i % 2 == 0)
                MotifKind.NONE -> Unit
            }
        }
        if (kind == MotifKind.PAITHANI || kind == MotifKind.WARLI) {
            stroke.color = colors.accent
            stroke.strokeWidth = height * 0.06f
            canvas.drawLine(left, top + height, right, top + height, stroke)
            if (kind == MotifKind.PAITHANI) canvas.drawLine(left, top, right, top, stroke)
        }
    }

    private fun lotus(c: Canvas, cx: Float, top: Float, w: Float, h: Float) {
        val base = top + h * 0.86f
        fill.color = colors.accent
        for (a in listOf(-52f, 52f, -26f, 26f, 0f)) {
            fill.color = if (a == 0f) colors.accent2 else colors.accent
            c.save()
            c.rotate(a, cx, base)
            c.drawPath(petal(cx, base, h * 0.17f, h * 0.7f), fill)
            c.restore()
        }
        fill.color = colors.accent2
        c.drawPath(
            Path().apply {
                val x = cx - w / 2
                val m = top + h / 2
                moveTo(x, m - h * 0.14f); lineTo(x + h * 0.1f, m); lineTo(x, m + h * 0.14f); lineTo(x - h * 0.1f, m); close()
            },
            fill,
        )
    }

    private fun petal(x: Float, y: Float, w: Float, h: Float) = Path().apply {
        moveTo(x, y)
        quadTo(x - w, y - h * 0.55f, x, y - h)
        quadTo(x + w, y - h * 0.55f, x, y)
        close()
    }

    private fun leaf(c: Canvas, cx: Float, top: Float, w: Float, h: Float, flower: Boolean) {
        stroke.color = colors.accent2
        stroke.strokeWidth = h * 0.06f
        c.drawLine(cx - w / 2, top + h * 0.08f, cx + w / 2, top + h * 0.08f, stroke)
        if (flower) {
            fill.color = colors.accent
            for (i in 0 until 8) {
                val a = i * PI / 4
                c.drawCircle(cx + (cos(a) * h * 0.2f).toFloat(), top + h * 0.34f + (sin(a) * h * 0.2f).toFloat(), h * 0.11f, fill)
            }
            fill.color = colors.accent2
            c.drawCircle(cx, top + h * 0.34f, h * 0.13f, fill)
        } else {
            fill.color = colors.accent2
            c.save()
            c.rotate(180f, cx, top + h * 0.08f)
            c.drawPath(petal(cx, top + h * 0.08f, h * 0.3f, h * 0.88f), fill)
            c.restore()
        }
    }

    private fun dancer(c: Canvas, cx: Float, top: Float, h: Float, armsUp: Boolean) {
        fill.color = colors.accent
        stroke.color = colors.accent
        stroke.strokeWidth = h * 0.05f
        val waist = top + h * 0.46f
        val half = h * 0.17f
        c.drawCircle(cx, top + h * 0.12f, h * 0.075f, fill)
        c.drawPath(Path().apply { moveTo(cx - half, top + h * 0.24f); lineTo(cx + half, top + h * 0.24f); lineTo(cx, waist); close() }, fill)
        c.drawPath(Path().apply { moveTo(cx, waist); lineTo(cx - half, top + h * 0.68f); lineTo(cx + half, top + h * 0.68f); close() }, fill)
        val hand = top + if (armsUp) h * 0.06f else h * 0.44f
        c.drawLine(cx - half, top + h * 0.25f, cx - half * 2.1f, hand, stroke)
        c.drawLine(cx + half, top + h * 0.25f, cx + half * 2.1f, hand, stroke)
        c.drawLine(cx - half * 0.5f, top + h * 0.68f, cx - half * 0.9f, top + h * 0.94f, stroke)
        c.drawLine(cx + half * 0.5f, top + h * 0.68f, cx + half * 0.9f, top + h * 0.94f, stroke)
    }

    /** Fills [box] with the photo, keeping the upper part where the face usually is. */
    fun photo(c: Canvas, bitmap: Bitmap, box: RectF, frame: Float) {
        val want = box.width() / box.height()
        val have = bitmap.width / bitmap.height.toFloat()
        val src = if (have > want) {
            val w = (bitmap.height * want).toInt()
            Rect((bitmap.width - w) / 2, 0, (bitmap.width + w) / 2, bitmap.height)
        } else {
            val h = (bitmap.width / want).toInt()
            val y = ((bitmap.height - h) * 0.2f).toInt()
            Rect(0, y, bitmap.width, y + h)
        }
        c.drawBitmap(bitmap, src, box, Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
        stroke.color = colors.accent
        stroke.strokeWidth = frame
        c.drawRect(box, stroke)
    }
}
