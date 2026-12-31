package app.lagnabiodata.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID
import kotlin.math.max

/** Keeps a private, upright, reduced copy of the picked photo. Location and camera details are not copied. */
class PhotoStore(private val context: Context) {
    private val dir = File(context.filesDir, "photos")

    /** The new file's name, or null when the picture can't be read. */
    suspend fun import(uri: Uri): String? = withContext(Dispatchers.IO) {
        runCatching {
            val resolver = context.contentResolver
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            val degrees = runCatching { resolver.openInputStream(uri)?.use { ExifInterface(it).rotationDegrees } }.getOrNull() ?: 0
            val options = BitmapFactory.Options().apply { inSampleSize = sample(bounds.outWidth, bounds.outHeight, MAX_SIDE) }
            val raw = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) } ?: return@runCatching null
            val scale = (MAX_SIDE.toFloat() / max(raw.width, raw.height)).coerceAtMost(1f)
            val matrix = Matrix().apply { postScale(scale, scale); postRotate(degrees.toFloat()) }
            val upright = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, matrix, true)
            dir.mkdirs()
            val name = "${UUID.randomUUID()}.jpg"
            val tmp = File(dir, "$name.tmp")
            val written = tmp.outputStream().use { upright.compress(Bitmap.CompressFormat.JPEG, 90, it) }
            name.takeIf { written && tmp.renameTo(File(dir, name)) }
        }.getOrNull()
    }

    /** Blocking; call from a background thread. */
    fun load(name: String?, maxSide: Int): Bitmap? {
        val file = name?.let { File(dir, it) }?.takeIf { it.exists() } ?: return null
        return runCatching {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, bounds)
            BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample(bounds.outWidth, bounds.outHeight, maxSide) })
        }.getOrNull()
    }

    suspend fun delete(name: String?) = withContext(Dispatchers.IO) {
        if (name != null) File(dir, name).delete()
        Unit
    }

    /** The largest power of two that keeps the longer side at or above [target]. */
    private fun sample(w: Int, h: Int, target: Int): Int {
        var s = 1
        while (max(w, h) / (s * 2) >= target) s *= 2
        return s
    }

    private companion object { const val MAX_SIDE = 1600 }
}
