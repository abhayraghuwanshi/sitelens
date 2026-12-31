package app.lagnabiodata.billing

import android.app.Activity
import app.lagnabiodata.core.PlayPurchase
import app.lagnabiodata.core.PurchaseCoordinator
import app.lagnabiodata.core.PurchaseRecord
import app.lagnabiodata.core.Stage
import com.android.billingclient.api.BillingClient.BillingResponseCode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

enum class PurchaseNotice { CANCELLED, NOT_STARTED, SAVE_FAILED }

/** Joins Google Play's callbacks to the coordinator and keeps trying until each payment is finished. */
class PurchaseCenter(
    private val billing: PlayBilling,
    private val coordinator: PurchaseCoordinator,
    private val scope: CoroutineScope,
    serverConfigured: Boolean,
) {
    /** False in a build without a server address or public key: buying is then not offered. */
    val canSell = serverConfigured && coordinator.canSell
    val records: StateFlow<List<PurchaseRecord>> = coordinator.records
    val prices: StateFlow<Map<String, String>> = billing.prices

    private val noticeFlow = MutableSharedFlow<PurchaseNotice>(extraBufferCapacity = 4)
    val notices: SharedFlow<PurchaseNotice> = noticeFlow

    private var asked: Pair<String, String>? = null
    private var retry: Job? = null
    private val loading = scope.launch { guarded { coordinator.load() } }

    init {
        billing.onUpdate = ::onUpdate
    }

    fun unlocks(records: List<PurchaseRecord>, biodataId: String) = coordinator.unlocks(records, biodataId)

    fun resume(productIds: List<String>) {
        scope.launch {
            loading.join()
            if (canSell && prices.value.size < productIds.size) billing.loadProducts(productIds)
        }
        keepTrying()
    }

    fun buy(activity: Activity, productId: String, biodataId: String) {
        scope.launch {
            loading.join()
            // Written down first, so the payment can be matched even if the app is closed meanwhile.
            if (!guarded { coordinator.started(productId, biodataId) }) return@launch
            asked = productId to biodataId
            val code = billing.launch(activity, productId, biodataId)
            if (code != BillingResponseCode.OK) onUpdate(code, emptyList())
        }
    }

    private fun onUpdate(code: Int, purchases: List<PlayPurchase>) {
        scope.launch {
            loading.join()
            when (code) {
                BillingResponseCode.OK -> {
                    purchases.forEach { p -> guarded { coordinator.onPurchase(p) } }
                    asked = null
                }
                BillingResponseCode.USER_CANCELED -> {
                    asked?.let { (p, b) -> guarded { coordinator.notStarted(p, b) } }
                    asked = null
                    noticeFlow.tryEmit(PurchaseNotice.CANCELLED)
                }
                // An earlier purchase of this product isn't finished; finishing it below is the fix.
                BillingResponseCode.ITEM_ALREADY_OWNED -> Unit
                // The payment may still have gone through, so say nothing about money and look again.
                else -> noticeFlow.tryEmit(PurchaseNotice.NOT_STARTED)
            }
            keepTrying()
        }
    }

    /** Tries now, then with growing gaps while a payment is unfinished. Starts over each time it is called. */
    fun keepTrying() {
        retry?.cancel()
        retry = scope.launch {
            loading.join()
            for (wait in listOf(0L, 5_000L, 15_000L, 60_000L, 300_000L, 900_000L)) {
                delay(wait)
                guarded { coordinator.recover() }
                if (records.value.none { it.stage == Stage.PENDING || it.stage == Stage.PAID || it.stage == Stage.UNLOCKED }) break
            }
        }
    }

    private suspend fun guarded(block: suspend () -> Unit): Boolean = try {
        block()
        true
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        noticeFlow.tryEmit(PurchaseNotice.SAVE_FAILED)
        false
    }
}
