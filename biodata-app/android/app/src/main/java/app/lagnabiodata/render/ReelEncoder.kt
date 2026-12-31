package app.lagnabiodata.render

import android.graphics.Bitmap
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaMuxer
import app.lagnabiodata.core.ReelPlan
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File

/** Makes the silent H.264 MP4. Each scene is painted once; the graphics chip does the zoom and cross-fade. */
object ReelEncoder {
    private const val MIME = MediaFormat.MIMETYPE_VIDEO_AVC

    private fun format(fps: Int) = MediaFormat.createVideoFormat(MIME, ReelPlan.WIDTH, ReelPlan.HEIGHT).apply {
        setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
        setInteger(MediaFormat.KEY_BIT_RATE, 6_000_000)
        setInteger(MediaFormat.KEY_FRAME_RATE, fps)
        setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
    }

    /** Asked before the reel is offered for sale, so nobody pays for one their phone can't make. */
    val supported: Boolean by lazy {
        runCatching { MediaCodecList(MediaCodecList.REGULAR_CODECS).findEncoderForFormat(format(ReelPlan.FPS)) != null }.getOrDefault(false)
    }

    /**
     * Writes [out]; cancelling the coroutine stops within a frame. A half-made file is removed.
     * [onProgress] gets 0 to 1 and may be called from any thread.
     */
    suspend fun encode(plan: ReelPlan, painter: ReelPainter, out: File, onProgress: (Float) -> Unit) = withContext(Dispatchers.Default) {
        // No suspension points inside: OpenGL must stay on one thread.
        var finished = false
        var codec: MediaCodec? = null
        var gl: GlStage? = null
        var writer: Writer? = null
        try {
            val encoder = MediaCodec.createEncoderByType(MIME).also { codec = it }
            encoder.configure(format(plan.fps), null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            val stage = GlStage(encoder.createInputSurface(), ReelPlan.WIDTH, ReelPlan.HEIGHT).also { gl = it }
            encoder.start()
            val sink = Writer(encoder, out).also { writer = it }
            val textures = mutableMapOf<Int, Int>()

            fun texture(scene: Int): Int = textures.getOrPut(scene) {
                val bitmap: Bitmap = painter.paint(plan.scenes[scene])
                stage.upload(bitmap).also { bitmap.recycle() }
            }

            for (i in 0 until plan.frameCount) {
                ensureActive()
                val f = plan.frame(i)
                textures.keys.filter { it < f.scene }.forEach { stage.delete(textures.remove(it)!!) }
                stage.clear()
                stage.draw(texture(f.scene), f.zoom, 1f)
                f.next?.let { stage.draw(texture(it), f.nextZoom, f.nextAlpha) }
                sink.drain(end = false)
                stage.show(i * 1_000_000_000L / plan.fps)
                onProgress((i + 1f) / plan.frameCount)
            }
            encoder.signalEndOfInputStream()
            sink.drain(end = true)
            sink.finish()
            finished = true
        } finally {
            runCatching { gl?.release() }
            runCatching { codec?.stop() }
            runCatching { codec?.release() }
            runCatching { writer?.release() }
            if (!finished) out.delete()
        }
    }

    private class Writer(private val codec: MediaCodec, out: File) {
        private val muxer = MediaMuxer(out.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        private val info = MediaCodec.BufferInfo()
        private var track = -1

        fun drain(end: Boolean) {
            var idle = 0
            while (true) {
                val index = codec.dequeueOutputBuffer(info, if (end) 10_000L else 0L)
                when {
                    index == MediaCodec.INFO_TRY_AGAIN_LATER -> {
                        if (!end) return
                        check(++idle < 1000) { "the encoder stopped answering" }
                    }
                    index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        track = muxer.addTrack(codec.outputFormat)
                        muxer.start()
                    }
                    index >= 0 -> {
                        idle = 0
                        val data = checkNotNull(codec.getOutputBuffer(index))
                        val isSetup = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
                        if (!isSetup && info.size > 0) {
                            check(track >= 0) { "frames before the format" }
                            muxer.writeSampleData(track, data, info)
                        }
                        codec.releaseOutputBuffer(index, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
                    }
                }
            }
        }

        /** Throws if the file couldn't be completed, for example on a full phone. */
        fun finish() = muxer.stop()
        fun release() = muxer.release()
    }
}
