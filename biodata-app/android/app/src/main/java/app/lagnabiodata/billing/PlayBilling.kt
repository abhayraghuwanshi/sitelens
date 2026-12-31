package app.lagnabiodata.billing

import android.app.Activity
import android.content.Context
import app.lagnabiodata.core.PlayPurchase
import app.lagnabiodata.core.PlayStore
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.ConsumeParams
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/** Thin wrapper over Play Billing. What to do with a purchase is decided in core's PurchaseCoordinator. */
class PlayBilling(context: Context) : PlayStore {
    /** Response code and purchases, on the main thread, each time Google reports a purchase. */
    var onUpdate: (Int, List<PlayPurchase>) -> Unit = { _, _ -> }

    private val listener = PurchasesUpdatedListener { result, purchases ->
        onUpdate(result.responseCode, purchases.orEmpty().mapNotNull { it.toPlay() })
    }

    private val client = BillingClient.newBuilder(context)
        .setListener(listener)
        .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
        .enableAutoServiceReconnection()
        .build()

    private val connecting = Mutex()
    private val details = MutableStateFlow<Map<String, ProductDetails>>(emptyMap())
    private val priceMap = MutableStateFlow<Map<String, String>>(emptyMap())

    /** Google's own price text by product id. Empty until loaded. */
    val prices: StateFlow<Map<String, String>> = priceMap

    private suspend fun connect(): Boolean = connecting.withLock {
        if (client.isReady) return true
        withTimeoutOrNull(TIMEOUT) {
            withContext(Dispatchers.Main) {
                suspendCancellableCoroutine<Boolean> { done ->
                    client.startConnection(object : BillingClientStateListener {
                        override fun onBillingSetupFinished(result: BillingResult) {
                            // Can be called again after a reconnection.
                            if (done.isActive) done.resume(result.responseCode == BillingResponseCode.OK)
                        }

                        override fun onBillingServiceDisconnected() = Unit
                    })
                }
            }
        } ?: false
    }

    suspend fun loadProducts(ids: List<String>) {
        if (ids.isEmpty() || !connect()) return
        val params = QueryProductDetailsParams.newBuilder().setProductList(
            ids.map {
                QueryProductDetailsParams.Product.newBuilder().setProductId(it).setProductType(BillingClient.ProductType.INAPP).build()
            },
        ).build()
        val found = withTimeoutOrNull(TIMEOUT) {
            suspendCancellableCoroutine<List<ProductDetails>> { done ->
                client.queryProductDetailsAsync(params) { result, answer ->
                    val list = if (result.responseCode == BillingResponseCode.OK) answer.productDetailsList else emptyList()
                    if (done.isActive) done.resume(list)
                }
            }
        }.orEmpty()
        if (found.isEmpty()) return
        details.value = found.associateBy { it.productId }
        priceMap.value = found.mapNotNull { d -> d.offer()?.formattedPrice?.let { d.productId to it } }.toMap()
    }

    /** Opens Google's payment sheet. Must run on the main thread. */
    fun launch(activity: Activity, productId: String, biodataId: String): Int {
        val product = details.value[productId] ?: return BillingResponseCode.ITEM_UNAVAILABLE
        val item = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product)
        product.offer()?.offerToken?.takeIf { it.isNotEmpty() }?.let { item.setOfferToken(it) }
        val params = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(listOf(item.build()))
            // A random id made on this phone. It comes back with the purchase, even days later.
            .setObfuscatedAccountId(biodataId)
            .build()
        return client.launchBillingFlow(activity, params).responseCode
    }

    override suspend fun unfinished(): List<PlayPurchase>? {
        if (!connect()) return null
        val params = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build()
        return withTimeoutOrNull(TIMEOUT) {
            suspendCancellableCoroutine<List<PlayPurchase>?> { done ->
                client.queryPurchasesAsync(params) { result, purchases ->
                    val list = if (result.responseCode == BillingResponseCode.OK) purchases.mapNotNull { it.toPlay() } else null
                    if (done.isActive) done.resume(list)
                }
            }
        }
    }

    override suspend fun consume(token: String): Boolean {
        if (!connect()) return false
        val params = ConsumeParams.newBuilder().setPurchaseToken(token).build()
        return withTimeoutOrNull(TIMEOUT) {
            suspendCancellableCoroutine<Boolean> { done ->
                client.consumeAsync(params) { result, _ ->
                    // "Not owned" means an earlier try got through.
                    val ok = result.responseCode == BillingResponseCode.OK || result.responseCode == BillingResponseCode.ITEM_NOT_OWNED
                    if (done.isActive) done.resume(ok)
                }
            }
        } ?: false
    }

    private fun ProductDetails.offer() = oneTimePurchaseOfferDetailsList?.firstOrNull() ?: oneTimePurchaseOfferDetails

    @Suppress("DEPRECATION") // Purchase.products still works in 9.2; each purchase here holds one product.
    private fun Purchase.toPlay(): PlayPurchase? {
        val paid = when (purchaseState) {
            Purchase.PurchaseState.PURCHASED -> true
            Purchase.PurchaseState.PENDING -> false
            else -> return null
        }
        return PlayPurchase(purchaseToken, products.firstOrNull() ?: return null, paid, accountIdentifiers?.obfuscatedAccountId)
    }

    private companion object { const val TIMEOUT = 15_000L }
}
