package app.lagnabiodata.core

/** A still picture in the reel. The motion between them is worked out by [ReelPlan.frame]. */
sealed interface ReelScene {
    data class Cover(val invocation: String?, val name: String, val highlights: List<String>) : ReelScene
    data class Details(val title: String, val rows: List<DocRow>) : ReelScene
    data class Closing(val name: String, val line: String) : ReelScene
}

/** Scene [scene] at [zoom], with the next scene laid over it at [nextAlpha] during a cross-fade. */
data class ReelFrame(val scene: Int, val zoom: Float, val next: Int?, val nextAlpha: Float, val nextZoom: Float)

data class ReelPlan(
    val scenes: List<ReelScene>,
    val framesPerScene: Int,
    val fps: Int = FPS,
    /** Rows that didn't fit the time limit; they stay in the PDF. */
    val leftOut: Int,
) {
    val frameCount: Int get() = scenes.size * framesPerScene
    val seconds: Float get() = frameCount / fps.toFloat()

    fun frame(index: Int): ReelFrame {
        require(index in 0 until frameCount)
        val scene = index / framesPerScene
        val inScene = index % framesPerScene
        val untilEnd = framesPerScene - inScene
        val hasNext = scene < scenes.lastIndex
        val fading = hasNext && untilEnd <= FADE_FRAMES
        // The next scene starts zooming during the fade, so there is no jump when it takes over.
        val lead = if (scene > 0) FADE_FRAMES else 0
        return ReelFrame(
            scene = scene,
            zoom = zoom(inScene + lead),
            next = if (fading) scene + 1 else null,
            nextAlpha = if (fading) (FADE_FRAMES - untilEnd + 1) / (FADE_FRAMES + 1f) else 0f,
            nextZoom = if (fading) zoom(FADE_FRAMES - untilEnd) else 1f,
        )
    }

    private fun zoom(frame: Int) = 1f + MAX_ZOOM * frame / (framesPerScene + FADE_FRAMES)

    companion object {
        const val WIDTH = 1080
        const val HEIGHT = 1920
        const val FPS = 30
        const val FADE_FRAMES = 12
        const val MAX_ZOOM = 0.04f
        const val ROWS_PER_SCENE = 5
        const val MAX_DETAIL_SCENES = 4
        private const val MIN_FRAMES = 12 * FPS
        private const val MAX_FRAMES = 15 * FPS

        fun build(config: AppConfig, biodata: Biodata): ReelPlan {
            val lang = biodata.lang
            val fields = config.allFields.associateBy { it.id }
            val doc = BiodataDocument.build(config, biodata)
            val sections = doc.sections.mapNotNull { s ->
                val rows = s.rows.filter { r -> ReelPrivacy.shown(fields.getValue(r.fieldId), r.value, biodata) }
                rows.takeIf { it.isNotEmpty() }?.let { s.copy(rows = it) }
            }
            // One scene per section first, then second halves while there is room, so a long
            // first section can't push the family out of the reel.
            val chunks = sections.map { s -> s.rows.chunked(ROWS_PER_SCENE).map { ReelScene.Details(s.title, it) } }
            val picked = chunks.flatMapIndexed { si, c -> c.mapIndexed { ci, scene -> Triple(ci, si, scene) } }
                .sortedWith(compareBy({ it.first }, { it.second }))
                .take(MAX_DETAIL_SCENES)
                .sortedWith(compareBy({ it.second }, { it.first }))
                .map { it.third }
            val highlights = listOf("birthDate", "education", "job", "nativePlace").mapNotNull { id ->
                sections.firstNotNullOfOrNull { s -> s.rows.firstOrNull { it.fieldId == id } }?.value
            }.take(3)
            val scenes = buildList {
                add(ReelScene.Cover(doc.invocation, doc.name, highlights))
                addAll(picked)
                add(ReelScene.Closing(doc.name, if (lang == Lang.MR) "अधिक माहितीसाठी संपर्क करा" else "Please get in touch to know more"))
            }
            val total = (scenes.size * 2.5f * FPS).toInt().coerceIn(MIN_FRAMES, MAX_FRAMES)
            return ReelPlan(scenes, total / scenes.size, FPS, sections.sumOf { it.rows.size } - picked.sumOf { it.rows.size })
        }
    }
}

object ReelPrivacy {
    /** Private in the config, or a phone number whatever the config says. */
    fun isPrivate(field: Field): Boolean = field.private || field.kind == FieldKind.PHONE

    /**
     * Also catches a phone number typed into an ordinary field, such as "मामा: राम, 98220 12345":
     * a reel gets forwarded far beyond the people it was sent to.
     */
    fun needsPermission(field: Field, value: String): Boolean = isPrivate(field) || hasPhoneNumber(value)

    fun shown(field: Field, value: String, biodata: Biodata): Boolean =
        !needsPermission(field, value) || field.id in biodata.reelShow

    /** The switches to offer: filled-in fields that are left out unless turned on. */
    fun switches(config: AppConfig, biodata: Biodata): List<DocRow> = config.allFields.mapNotNull { f ->
        BiodataDocument.row(f, biodata, biodata.lang)?.takeIf { f.id != FULL_NAME && needsPermission(f, it.value) }
    }

    fun hasPhoneNumber(value: String): Boolean =
        Regex("""(?<!\d)(?:\+?91[ -]?|0)?[6-9](?:[ -]?\d){9}(?!\d)""").containsMatchIn(Digits.toLatin(value))
}
