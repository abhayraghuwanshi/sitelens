package app.lagnabiodata.vm

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.lagnabiodata.AppGraph
import app.lagnabiodata.BuildConfig
import app.lagnabiodata.billing.PurchaseNotice
import app.lagnabiodata.core.AppConfig
import app.lagnabiodata.core.Biodata
import app.lagnabiodata.core.DocRow
import app.lagnabiodata.core.Field
import app.lagnabiodata.core.ForWhom
import app.lagnabiodata.core.FormStep
import app.lagnabiodata.core.Lang
import app.lagnabiodata.core.Problem
import app.lagnabiodata.core.Product
import app.lagnabiodata.core.PurchaseCoordinator
import app.lagnabiodata.core.ReelPlan
import app.lagnabiodata.core.ReelPrivacy
import app.lagnabiodata.core.Sample
import app.lagnabiodata.core.SimpleDate
import app.lagnabiodata.core.Stage
import app.lagnabiodata.core.Strings
import app.lagnabiodata.core.Template
import app.lagnabiodata.core.Unlock
import app.lagnabiodata.core.UnlockState
import app.lagnabiodata.core.Validation
import app.lagnabiodata.render.ReadyFile
import app.lagnabiodata.render.ReelEncoder
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Calendar

/*
 * Everything the screens show and do. The screens in ui/screens only draw this state and call these
 * functions, so a new design can replace them without touching anything here.
 */

private fun <T> ViewModel.state(flow: Flow<T>, initial: T): StateFlow<T> =
    flow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), initial)

private fun today(): SimpleDate = Calendar.getInstance().let {
    SimpleDate(it.get(Calendar.YEAR), it.get(Calendar.MONTH) + 1, it.get(Calendar.DAY_OF_MONTH))
}

/** Google's price once known, otherwise the one in the config. */
private fun Product.price(play: Map<String, String>) = play[id] ?: "₹$priceInr"

private fun AppConfig.offered(): List<Product> =
    products.filter { Unlock.REEL !in it.includes || (flags.reelEnabled && ReelEncoder.supported) }

data class PriceLine(val title: String, val price: String)

class StartViewModel(graph: AppGraph) : ViewModel() {
    val prices: StateFlow<List<PriceLine>> = combine(graph.config.config, graph.purchases.prices, graph.settings.lang) { c, play, lang ->
        c.offered().map { PriceLine(it.title.get(lang), it.price(play)) }
    }.let { state(it, emptyList()) }

    val count: StateFlow<Int> = state(graph.biodatas.biodatas.map { it.size }, graph.biodatas.biodatas.value.size)
}

data class ListItem(val id: String, val name: String, val changedOn: SimpleDate, val canDelete: Boolean)

class ListViewModel(private val graph: AppGraph) : ViewModel() {
    val items: StateFlow<List<ListItem>?> = combine(
        graph.biodatas.biodatas, graph.biodatas.loaded, graph.purchases.records,
    ) { all, loaded, records ->
        if (!loaded) null else all.map { b ->
            val c = Calendar.getInstance().apply { timeInMillis = b.updatedAt }
            val day = SimpleDate(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
            ListItem(b.id, b.fullName, day, PurchaseCoordinator.canDelete(records, b.id))
        }
    }.let { state(it, null) }

    fun delete(id: String) {
        if (!PurchaseCoordinator.canDelete(graph.purchases.records.value, id)) return
        val photo = graph.biodatas.get(id)?.photo
        graph.biodatas.delete(id)
        viewModelScope.launch {
            graph.photos.delete(photo)
            graph.exporter.clear(id)
        }
    }
}

data class TemplateCard(val template: Template, val picture: Bitmap?)

/** [biodataId] is null when the design is picked for a new biodata. */
class TemplateViewModel(private val graph: AppGraph, private val biodataId: String?) : ViewModel() {
    private val pictures = MutableStateFlow<Map<String, Bitmap>>(emptyMap())
    val current: String? = biodataId?.let { graph.biodatas.get(it)?.templateId }
    val cards: StateFlow<List<TemplateCard>> = combine(graph.config.config, pictures) { c, p ->
        c.templates.map { TemplateCard(it, p[it.id]) }
    }.let { state(it, emptyList()) }

    init {
        viewModelScope.launch {
            val config = graph.config.config.value
            val own = biodataId?.let(graph.biodatas::get)
            config.templates.forEach { t ->
                runCatching { graph.exporter.preview(config, Sample.orOwn(own, t.id), false, 540, 1).first() }
                    .onSuccess { pictures.value += t.id to it }
                    .onFailure { if (it is CancellationException) throw it }
            }
        }
    }

    /** Returns the biodata that now has this design, made here if it is new. */
    fun choose(templateId: String): String {
        if (biodataId == null) return graph.biodatas.create(templateId, Lang.MR).id
        graph.biodatas.update(biodataId) { it.copy(templateId = templateId) }
        return biodataId
    }
}

data class SectionLink(val step: Int, val title: String?, val isPhoto: Boolean, val filled: Int, val total: Int)

class SectionsViewModel(graph: AppGraph, id: String) : ViewModel() {
    val links: StateFlow<List<SectionLink>> = combine(graph.config.config, graph.biodatas.biodatas, graph.settings.lang) { c, all, lang ->
        val b = all.firstOrNull { it.id == id } ?: return@combine emptyList<SectionLink>()
        FormStep.all(c).mapIndexedNotNull { i, s ->
            when (s) {
                FormStep.Who -> null
                is FormStep.Fields -> SectionLink(i, s.section.title.get(lang), false, s.section.fields.count { !b.values[it.id].isNullOrBlank() }, s.section.fields.size)
                FormStep.Photo -> SectionLink(i, null, true, if (b.photo != null) 1 else 0, 1)
            }
        }
    }.let { state(it, emptyList()) }
}

data class FormUi(
    val step: FormStep,
    val index: Int,
    val count: Int,
    val biodata: Biodata,
    /** Hints under fields. A missing name shows only after "next" was pressed. */
    val problems: Map<String, Problem>,
    val saveFailed: Boolean,
) {
    val isLast: Boolean get() = index == count - 1
}

class FormViewModel(private val graph: AppGraph, private val id: String, private val index: Int) : ViewModel() {
    private val tried = MutableStateFlow(false)
    private val photoPicture = MutableStateFlow<Bitmap?>(null)
    private val photoError = MutableStateFlow(false)
    val photo: StateFlow<Bitmap?> = photoPicture
    val photoFailed: StateFlow<Boolean> = photoError

    val ui: StateFlow<FormUi?> = combine(
        graph.config.config, graph.biodatas.biodatas, tried, graph.biodatas.saveFailed,
    ) { config, all, tried, saveFailed -> build(config, all, tried, saveFailed) }
        .let { state(it, build(graph.config.config.value, graph.biodatas.biodatas.value, false, false)) }

    init {
        viewModelScope.launch {
            graph.biodatas.biodatas.map { all -> all.firstOrNull { it.id == id }?.photo }.distinctUntilChanged()
                .collect { name ->
                    photoPicture.value = withContext(Dispatchers.IO) { graph.photos.load(name, 700) }
                }
        }
    }

    private fun build(config: AppConfig, all: List<Biodata>, tried: Boolean, saveFailed: Boolean): FormUi? {
        val b = all.firstOrNull { it.id == id } ?: return null
        val steps = FormStep.all(config)
        val i = index.coerceIn(steps.indices)
        val step = steps[i]
        return FormUi(step, i, steps.size, b, problems(step, b).filterValues { tried || !Validation.blocks(it) }, saveFailed)
    }

    private fun problems(step: FormStep, b: Biodata): Map<String, Problem> =
        (step as? FormStep.Fields)?.section?.fields.orEmpty().mapNotNull { f ->
            Validation.check(f, b.values[f.id].orEmpty(), today())?.let { f.id to it }
        }.toMap()

    fun setWho(who: ForWhom) = graph.biodatas.update(id) { it.copy(forWhom = who) }
    fun setValue(field: Field, value: String) = graph.biodatas.update(id) { it.withValue(field.id, value) }

    /** True when it is fine to move on. A phone hint never holds anyone back. */
    fun next(): Boolean {
        tried.value = true
        val u = ui.value ?: return false
        val b = graph.biodatas.get(id) ?: return false
        return problems(u.step, b).values.none(Validation::blocks)
    }

    fun setPhoto(uri: Uri) {
        viewModelScope.launch {
            val name = graph.photos.import(uri)
            photoError.value = name == null
            if (name != null) replacePhoto(name)
        }
    }

    fun removePhoto() {
        viewModelScope.launch { replacePhoto(null) }
    }

    private suspend fun replacePhoto(name: String?) {
        val old = graph.biodatas.get(id)?.photo
        graph.biodatas.update(id) { it.copy(photo = name) }
        graph.photos.delete(old)
    }
}

class TopLineViewModel(private val graph: AppGraph, private val id: String) : ViewModel() {
    /** Null means the usual line, empty means none. */
    val initial: String? = graph.biodatas.get(id)?.invocation
    fun set(text: String?) = graph.biodatas.update(id) { it.copy(invocation = text) }
}

data class PreviewUi(val pages: List<Bitmap> = emptyList(), val failed: Boolean = false, val lang: Lang = Lang.MR, val hasTopLine: Boolean = false)

@OptIn(ExperimentalCoroutinesApi::class)
class PreviewViewModel(private val graph: AppGraph, private val id: String) : ViewModel() {
    val ui: StateFlow<PreviewUi> = combine(
        graph.config.config,
        graph.biodatas.biodatas.map { all -> all.firstOrNull { it.id == id } }.distinctUntilChanged(),
        graph.purchases.records,
    ) { c, b, r -> Triple(c, b, r) }.mapLatest { (config, b, records) ->
        if (b == null) return@mapLatest PreviewUi(failed = true)
        val clean = Unlock.PDF in graph.purchases.unlocks(records, id)
        val top = config.template(b.templateId).invocation
        try {
            PreviewUi(graph.exporter.preview(config, b, watermarked = !clean, width = 1000), false, b.lang, top)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            PreviewUi(failed = true, lang = b.lang, hasTopLine = top)
        }
    }.let { state(it, PreviewUi()) }

    fun setLang(lang: Lang) = graph.biodatas.update(id) { it.copy(lang = lang) }
}

data class ProductUi(
    val id: String,
    val title: String,
    val price: String,
    val state: UnlockState,
    /** Another biodata's payment for the same product is unfinished; Google allows one at a time. */
    val openElsewhere: Boolean,
    val lastNotCompleted: Boolean,
    val canBuy: Boolean,
)

sealed interface Work {
    data object Idle : Work
    data object Pdf : Work
    data class Reel(val progress: Float) : Work
    data class Ready(val file: ReadyFile) : Work
    data class Failed(val reel: Boolean) : Work
}

data class ExportUi(
    val nameMissing: Boolean = false,
    val nameStep: Int = 0,
    val products: List<ProductUi> = emptyList(),
    val hasPdf: Boolean = false,
    val hasReel: Boolean = false,
    val reelLeftOut: Int = 0,
    val buyingAvailable: Boolean = false,
)

class ExportViewModel(private val graph: AppGraph, private val id: String) : ViewModel() {
    val ui: StateFlow<ExportUi> = combine(
        graph.config.config, graph.biodatas.biodatas, graph.purchases.records, graph.purchases.prices, graph.settings.lang,
    ) { c, all, records, play, lang ->
        val b = all.firstOrNull { it.id == id } ?: return@combine ExportUi()
        val unlocked = graph.purchases.unlocks(records, id)
        val missing = Validation.blocking(c, b, today())
        ExportUi(
            nameMissing = missing.isNotEmpty(),
            nameStep = missing.keys.firstOrNull()?.let { FormStep.indexOf(c, it) } ?: 0,
            products = c.offered().map { p ->
                val state = PurchaseCoordinator.stateOf(p, records, unlocked, id)
                val open = PurchaseCoordinator.openElsewhere(p.id, records, id)
                ProductUi(
                    id = p.id, title = p.title.get(lang), price = p.price(play), state = state, openElsewhere = open,
                    lastNotCompleted = records.any { it.biodataId == id && it.productId == p.id && it.stage == Stage.NOT_COMPLETED },
                    canBuy = graph.purchases.canSell && p.id in play && state == UnlockState.LOCKED && !open,
                )
            },
            hasPdf = Unlock.PDF in unlocked,
            // A reel already paid for stays available even if selling reels is switched off.
            hasReel = Unlock.REEL in unlocked,
            reelLeftOut = if (Unlock.REEL in unlocked) ReelPlan.build(c, b).leftOut else 0,
            buyingAvailable = graph.purchases.canSell && play.isNotEmpty(),
        )
    }.let { state(it, ExportUi()) }

    private val current = MutableStateFlow<Work>(Work.Idle)
    val work: StateFlow<Work> = current
    val notices = graph.purchases.notices
    private var job: Job? = null

    fun makePdf(clean: Boolean) = run(reel = false) {
        current.value = Work.Pdf
        val allowed = clean && Unlock.PDF in graph.purchases.unlocks(graph.purchases.records.value, id)
        graph.exporter.pdf(graph.config.config.value, biodata(), watermarked = !allowed)
    }

    fun makeReel() = run(reel = true) {
        check(Unlock.REEL in graph.purchases.unlocks(graph.purchases.records.value, id))
        current.value = Work.Reel(0f)
        graph.exporter.reel(graph.config.config.value, biodata()) { p ->
            current.value = Work.Reel(p)
        }
    }

    fun cancel() {
        job?.cancel()
    }

    fun dismiss() {
        if (job?.isActive != true) current.value = Work.Idle
    }

    fun buy(activity: Activity, productId: String) = graph.purchases.buy(activity, productId, id)
    fun checkAgain() = graph.onForeground()

    fun shareIntent(ready: ReadyFile, title: String): Intent = graph.exporter.shareIntent(ready, title)

    fun save(ready: ReadyFile, to: Uri, done: (Boolean) -> Unit) {
        viewModelScope.launch { done(graph.exporter.saveTo(ready, to)) }
    }

    private fun biodata() = checkNotNull(graph.biodatas.get(id))

    private fun run(reel: Boolean, make: suspend () -> ReadyFile) {
        if (job?.isActive == true) return
        job = viewModelScope.launch {
            current.value = try {
                Work.Ready(make())
            } catch (e: CancellationException) {
                current.value = Work.Idle
                throw e
            } catch (_: Exception) {
                Work.Failed(reel)
            }
        }
    }
}

data class ReelSwitch(val row: DocRow, val on: Boolean)

class ReelPrivacyViewModel(private val graph: AppGraph, private val id: String) : ViewModel() {
    val switches: StateFlow<List<ReelSwitch>> = combine(graph.config.config, graph.biodatas.biodatas) { c, all ->
        val b = all.firstOrNull { it.id == id } ?: return@combine emptyList<ReelSwitch>()
        ReelPrivacy.switches(c, b).map { ReelSwitch(it, it.fieldId in b.reelShow) }
    }.let { state(it, emptyList()) }

    fun set(fieldId: String, on: Boolean) = graph.biodatas.update(id) {
        it.copy(reelShow = if (on) it.reelShow + fieldId else it.reelShow - fieldId)
    }
}

class SettingsViewModel(private val graph: AppGraph) : ViewModel() {
    val lang: StateFlow<Lang> = graph.settings.lang
    val supportEmail: String = BuildConfig.SUPPORT_EMAIL
    fun setLang(lang: Lang) = graph.settings.setLang(lang)
}

/** For the notices that need words. */
fun PurchaseNotice.text(s: Strings): String = when (this) {
    PurchaseNotice.CANCELLED -> s.buyCancelled
    PurchaseNotice.NOT_STARTED -> s.buyNotStarted
    PurchaseNotice.SAVE_FAILED -> s.saveFailed
}
