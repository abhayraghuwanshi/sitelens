package app.lagnabiodata.render

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.pdf.PdfDocument
import android.net.Uri
import androidx.core.content.FileProvider
import app.lagnabiodata.core.AppConfig
import app.lagnabiodata.core.Biodata
import app.lagnabiodata.core.BiodataDocument
import app.lagnabiodata.core.LayoutSpec
import app.lagnabiodata.core.ReelPlan
import app.lagnabiodata.core.Strings
import app.lagnabiodata.data.PhotoStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException

data class ReadyFile(val file: File, val mime: String) {
    val isReel: Boolean get() = mime == MIME_MP4

    companion object {
        const val MIME_PDF = "application/pdf"
        const val MIME_MP4 = "video/mp4"
    }
}

/** Makes previews, PDFs and reels, all on the phone. */
class Exporter(private val context: Context, private val fonts: Fonts, private val photos: PhotoStore) {
    private val shared = File(context.cacheDir, "shared")

    private fun painter(config: AppConfig, b: Biodata, watermarked: Boolean, photoSide: Int) = PagePainter(
        template = config.template(b.templateId),
        doc = BiodataDocument.build(config, b),
        photo = photos.load(b.photo, photoSide),
        watermark = if (watermarked) Strings.of(b.lang).watermark else null,
        lang = b.lang,
        fonts = fonts,
    )

    /** Page pictures [width] pixels wide; at most [limit] of them. */
    suspend fun preview(config: AppConfig, b: Biodata, watermarked: Boolean, width: Int, limit: Int = Int.MAX_VALUE): List<Bitmap> =
        withContext(Dispatchers.Default) {
            val p = painter(config, b, watermarked, 500)
            val scale = width / LayoutSpec.PAGE_WIDTH.toFloat()
            List(minOf(p.pageCount, limit)) { page ->
                ensureActive()
                Bitmap.createBitmap(width, (LayoutSpec.PAGE_HEIGHT * scale).toInt(), Bitmap.Config.ARGB_8888).also {
                    val c = Canvas(it)
                    c.scale(scale, scale)
                    p.draw(c, page)
                }
            }
        }

    suspend fun pdf(config: AppConfig, b: Biodata, watermarked: Boolean): ReadyFile = withContext(Dispatchers.IO) {
        val p = painter(config, b, watermarked, 900)
        val out = target(b, if (watermarked) "-free.pdf" else ".pdf")
        val pdf = PdfDocument()
        try {
            repeat(p.pageCount) { i ->
                ensureActive()
                val page = pdf.startPage(PdfDocument.PageInfo.Builder(LayoutSpec.PAGE_WIDTH, LayoutSpec.PAGE_HEIGHT, i + 1).create())
                p.draw(page.canvas, i)
                pdf.finishPage(page)
            }
            out.outputStream().use { pdf.writeTo(it) }
        } catch (e: Exception) {
            out.delete()
            throw e
        } finally {
            pdf.close()
        }
        ReadyFile(out, ReadyFile.MIME_PDF)
    }

    suspend fun reel(config: AppConfig, b: Biodata, onProgress: (Float) -> Unit): ReadyFile {
        val out = withContext(Dispatchers.IO) { target(b, ".mp4") }
        val painter = ReelPainter(config.template(b.templateId), withContext(Dispatchers.IO) { photos.load(b.photo, 830) }, fonts)
        ReelEncoder.encode(ReelPlan.build(config, b), painter, out, onProgress)
        return ReadyFile(out, ReadyFile.MIME_MP4)
    }

    suspend fun saveTo(ready: ReadyFile, target: Uri): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            val stream = context.contentResolver.openOutputStream(target) ?: throw IOException("cannot write there")
            stream.use { to -> ready.file.inputStream().use { it.copyTo(to) } }
        }.isSuccess
    }

    /** The system share sheet, where WhatsApp is listed. The other app may read just this one file. */
    fun shareIntent(ready: ReadyFile, title: String): Intent {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", ready.file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = ready.mime
            putExtra(Intent.EXTRA_STREAM, uri)
            clipData = android.content.ClipData.newRawUri(null, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return Intent.createChooser(send, title)
    }

    /** Files can be made again at any time, so copies older than a day are cleared. */
    fun clearOld() {
        val limit = System.currentTimeMillis() - 24 * 60 * 60 * 1000L
        shared.listFiles()?.filter { it.lastModified() < limit }?.forEach { it.deleteRecursively() }
    }

    fun clear(biodataId: String) {
        File(shared, biodataId).deleteRecursively()
    }

    private fun target(b: Biodata, ending: String): File {
        val folder = File(shared, b.id)
        if (!folder.isDirectory && !folder.mkdirs()) throw IOException("no room for the file")
        val name = b.fullName.replace(Regex("[^\\p{L}\\p{M}\\p{N}]+"), "-").trim('-').take(40).ifEmpty { "biodata" }
        return File(folder, "biodata-$name$ending")
    }
}
