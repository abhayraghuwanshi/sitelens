package app.lagnabiodata.render

import android.content.Context
import android.graphics.Canvas
import android.graphics.Typeface
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import androidx.core.content.res.ResourcesCompat
import app.lagnabiodata.R
import app.lagnabiodata.core.TemplateColors
import app.lagnabiodata.core.parseColor

/** The typefaces drawn on biodatas and reels. The app's own screens take theirs from ui/theme. */
class Fonts(context: Context) {
    val regular: Typeface = load(context, R.font.mukta_regular)
    val semibold: Typeface = load(context, R.font.mukta_semibold)
    val bold: Typeface = load(context, R.font.mukta_bold)

    private fun load(context: Context, id: Int) = ResourcesCompat.getFont(context, id) ?: Typeface.DEFAULT
}

class Palette(c: TemplateColors) {
    val paper = parseColor(c.paper)
    val ink = parseColor(c.ink)
    val accent = parseColor(c.accent)
    val accent2 = parseColor(c.accent2)
}

fun textPaint(face: Typeface, size: Float, color: Int) = TextPaint(TextPaint.ANTI_ALIAS_FLAG or TextPaint.SUBPIXEL_TEXT_FLAG).apply {
    typeface = face
    textSize = size
    this.color = color
}

/** StaticLayout shapes Devanagari properly; Canvas.drawText on pieces of a word would break conjuncts. */
fun layoutText(text: String, paint: TextPaint, width: Int, centred: Boolean = false, maxLines: Int = Int.MAX_VALUE): StaticLayout {
    val b = StaticLayout.Builder.obtain(text, 0, text.length, paint, width.coerceAtLeast(1))
        .setAlignment(if (centred) Layout.Alignment.ALIGN_CENTER else Layout.Alignment.ALIGN_NORMAL)
        .setIncludePad(false)
        .setMaxLines(maxLines)
    if (maxLines != Int.MAX_VALUE) b.setEllipsize(TextUtils.TruncateAt.END)
    if (Build.VERSION.SDK_INT >= 28) b.setUseLineSpacingFromFallbacks(true)
    return b.build()
}

/** Shrinks the text until it fits in [maxLines] lines; below [minSize] it is cut with an ellipsis. */
fun fitText(text: String, paint: TextPaint, width: Int, maxLines: Int, minSize: Float, centred: Boolean): StaticLayout {
    while (paint.textSize > minSize) {
        val l = layoutText(text, paint, width, centred)
        if (l.lineCount <= maxLines) return l
        paint.textSize = (paint.textSize * 0.92f).coerceAtLeast(minSize)
    }
    return layoutText(text, paint, width, centred, maxLines)
}

fun StaticLayout.lineHeights(): List<Float> = (0 until lineCount).map { (getLineBottom(it) - getLineTop(it)).toFloat() }

/** Draws lines [from, to) with the first one's top at [y]. */
fun StaticLayout.drawLines(canvas: Canvas, x: Float, y: Float, from: Int = 0, to: Int = lineCount) {
    val last = minOf(to, lineCount)
    if (from >= last) return
    canvas.save()
    canvas.translate(x, y - getLineTop(from))
    if (from > 0 || last < lineCount) {
        canvas.clipRect(0f, getLineTop(from).toFloat(), width.toFloat(), getLineBottom(last - 1).toFloat())
    }
    draw(canvas)
    canvas.restore()
}
