package app.lagnabiodata

import android.app.Application
import android.content.Context
import app.lagnabiodata.billing.PlayBilling
import app.lagnabiodata.billing.PurchaseCenter
import app.lagnabiodata.core.ApiClient
import app.lagnabiodata.core.BiodataRepository
import app.lagnabiodata.core.FileLedger
import app.lagnabiodata.core.PurchaseCoordinator
import app.lagnabiodata.core.ReceiptVerifier
import app.lagnabiodata.data.ConfigRepository
import app.lagnabiodata.data.PhotoStore
import app.lagnabiodata.data.Settings
import app.lagnabiodata.render.Exporter
import app.lagnabiodata.render.Fonts
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.io.File

class LagnaApp : Application() {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        graph = AppGraph(this).also { it.start() }
    }
}

val Context.graph: AppGraph get() = (applicationContext as LagnaApp).graph

/** Everything the screens' ViewModels use, made once. */
class AppGraph(context: Context) {
    private val app = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val api = ApiClient(BuildConfig.API_BASE_URL)

    val settings = Settings(app)
    val config = ConfigRepository(app, api)
    val biodatas = BiodataRepository(File(app.filesDir, "biodatas"), scope)
    val photos = PhotoStore(app)
    val fonts = Fonts(app)
    val exporter = Exporter(app, fonts, photos)

    private val billing = PlayBilling(app)
    val purchases = PurchaseCenter(
        billing = billing,
        coordinator = PurchaseCoordinator(
            play = billing,
            verifier = api,
            receipts = ReceiptVerifier.fromRawKey(BuildConfig.RECEIPT_PUBLIC_KEY),
            ledger = FileLedger(File(app.filesDir, "purchases.json")),
        ),
        scope = scope,
        serverConfigured = api.configured,
    )

    fun start() {
        biodatas.start()
        scope.launch { config.refresh() }
        scope.launch(Dispatchers.IO) { exporter.clearOld() }
    }

    /** Called whenever the app comes to the front: finishes payments left half done. */
    fun onForeground() = purchases.resume(config.config.value.products.map { it.id })
}
