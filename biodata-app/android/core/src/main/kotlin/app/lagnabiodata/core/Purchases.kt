package app.lagnabiodata.core

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable

/** Where a payment has got to. Kept on the phone so it can be finished after a crash or days offline. */
@Serializable
enum class Stage {
    /** Google's payment sheet was opened. */
    STARTED,
    /** Google is still waiting for the money, for example a UPI request not approved yet. */
    PENDING,
    /** Google says it is paid; our server hasn't confirmed it yet. */
    PAID,
    /** The receipt is saved; Google still has to be told, so that the product can be bought again. */
    UNLOCKED,
    DONE,
    /** Google said the payment was cancelled or never completed. */
    NOT_COMPLETED,
    /** The server has this payment against another biodata. Needs a person to look at it. */
    USED_ELSEWHERE,
}

@Serializable
data class PurchaseRecord(
    val productId: String,
    val biodataId: String,
    val stage: Stage,
    val token: String? = null,
    val receipt: String? = null,
)

/** A purchase as Google Play reports it. */
data class PlayPurchase(val token: String, val productId: String, val paid: Boolean, val biodataId: String?)

interface PlayStore {
    /** Purchases Google still holds as unfinished, or null when Google Play can't be asked right now. */
    suspend fun unfinished(): List<PlayPurchase>?
    /** True when Google accepted it. */
    suspend fun consume(token: String): Boolean
}

sealed interface VerifyResult {
    data class Granted(val receipt: String) : VerifyResult
    data object Pending : VerifyResult
    data object NotCompleted : VerifyResult
    data object UsedElsewhere : VerifyResult
    /** No network, server trouble, or an answer we don't understand. Says nothing about the payment. */
    data object TryLater : VerifyResult
}

fun interface PurchaseVerifier {
    suspend fun verify(productId: String, token: String, biodataId: String): VerifyResult
}

interface Ledger {
    suspend fun load(): List<PurchaseRecord>
    /** Must not return before the records are safely on disk; throws when they can't be written. */
    suspend fun save(records: List<PurchaseRecord>)
}

enum class UnlockState {
    LOCKED,
    /** Waiting for the bank or UPI app. */
    WAITING_FOR_PAYMENT,
    /** Paid, and being confirmed. The person has nothing more to do. */
    CONFIRMING,
    USED_ELSEWHERE,
    UNLOCKED,
}

/**
 * Takes each payment from "paid" to "unlocked": check with the server, save the receipt, then consume it.
 * The order matters. Consuming first could lose the unlock; never consuming makes Google refund it after 3 days.
 */
class PurchaseCoordinator(
    private val play: PlayStore,
    private val verifier: PurchaseVerifier,
    private val receipts: ReceiptVerifier?,
    private val ledger: Ledger,
) {
    private val lock = Mutex()
    private val state = MutableStateFlow<List<PurchaseRecord>>(emptyList())
    val records: StateFlow<List<PurchaseRecord>> = state

    /** Without a public key nothing could be unlocked, so nothing may be sold. */
    val canSell: Boolean get() = receipts != null

    suspend fun load() = lock.withLock { state.value = ledger.load() }

    /** Call just before opening Google's payment sheet. */
    suspend fun started(productId: String, biodataId: String) = lock.withLock {
        put(PurchaseRecord(productId, biodataId, Stage.STARTED))
    }

    /** The person closed the payment sheet, or it never opened. */
    suspend fun notStarted(productId: String, biodataId: String) = lock.withLock {
        write(state.value.filterNot { it.stage == Stage.STARTED && it.productId == productId && it.biodataId == biodataId })
    }

    suspend fun onPurchase(purchase: PlayPurchase) = lock.withLock { handle(purchase) }

    /** Finishes whatever was left half done. Safe to call at every app start and return to the app. */
    suspend fun recover() = lock.withLock {
        val held = play.unfinished()
        held?.forEach { handle(it) }
        val heldTokens = held?.map { it.token }?.toSet()
        for (r in state.value) {
            val token = r.token ?: continue
            if (heldTokens != null && token in heldTokens) continue // handled above
            when (r.stage) {
                Stage.PAID -> confirm(r)
                // Google no longer lists it, so it was consumed already.
                Stage.UNLOCKED -> if (heldTokens != null) put(r.copy(stage = Stage.DONE)) else finish(r)
                // Not listed any more: the UPI request ran out or was refused. Let the server have the last word.
                Stage.PENDING -> if (heldTokens != null) confirm(r)
                // The app's key changed since this was issued: ask for a fresh receipt.
                Stage.DONE -> if (r.receipt?.let { receipts?.read(it, r.biodataId) } == null) confirm(r)
                else -> Unit
            }
        }
    }

    private suspend fun handle(p: PlayPurchase) {
        val known = state.value.firstOrNull { it.token == p.token }
        val biodataId = known?.biodataId ?: p.biodataId
            ?: state.value.lastOrNull { it.stage == Stage.STARTED && it.productId == p.productId }?.biodataId
            ?: return
        when {
            known?.stage == Stage.UNLOCKED || known?.stage == Stage.DONE -> finish(known)
            known?.stage == Stage.USED_ELSEWHERE -> Unit
            !p.paid -> put(PurchaseRecord(p.productId, biodataId, Stage.PENDING, p.token))
            else -> PurchaseRecord(p.productId, biodataId, Stage.PAID, p.token).let { put(it); confirm(it) }
        }
    }

    private suspend fun confirm(r: PurchaseRecord) {
        val token = r.token ?: return
        when (val result = verifier.verify(r.productId, token, r.biodataId)) {
            is VerifyResult.Granted -> {
                // A receipt we can't check would not unlock anything, so keep the payment open and try again.
                if (receipts?.read(result.receipt, r.biodataId) == null) return
                val unlocked = r.copy(stage = Stage.UNLOCKED, receipt = result.receipt)
                put(unlocked)
                finish(unlocked)
            }
            VerifyResult.Pending -> put(r.copy(stage = Stage.PENDING))
            VerifyResult.NotCompleted -> put(r.copy(stage = Stage.NOT_COMPLETED))
            VerifyResult.UsedElsewhere -> put(r.copy(stage = Stage.USED_ELSEWHERE))
            VerifyResult.TryLater -> Unit
        }
    }

    private suspend fun finish(r: PurchaseRecord) {
        val token = r.token ?: return
        if (play.consume(token)) put(r.copy(stage = Stage.DONE))
    }

    private suspend fun put(r: PurchaseRecord) {
        val others = state.value.filterNot {
            if (r.token != null && it.token == r.token) return@filterNot true
            // A new try replaces the earlier unfinished one for the same thing, never a paid one.
            it.productId == r.productId && it.biodataId == r.biodataId && it.stage in setOf(Stage.STARTED, Stage.NOT_COMPLETED)
        }
        write(others + r)
    }

    private suspend fun write(records: List<PurchaseRecord>) {
        ledger.save(records)
        state.value = records
    }

    fun unlocks(records: List<PurchaseRecord>, biodataId: String): Set<String> = records
        .filter { it.biodataId == biodataId && it.receipt != null }
        .flatMap { receipts?.read(it.receipt!!, biodataId)?.includes.orEmpty() }
        .toSet()

    companion object {
        /** The state to show for a product on one biodata. */
        fun stateOf(product: Product, records: List<PurchaseRecord>, unlocked: Set<String>, biodataId: String): UnlockState {
            if (unlocked.containsAll(product.includes)) return UnlockState.UNLOCKED
            val stages = records.filter { it.biodataId == biodataId && it.productId == product.id }.map { it.stage }
            return when {
                Stage.PAID in stages || Stage.UNLOCKED in stages || Stage.DONE in stages -> UnlockState.CONFIRMING
                Stage.PENDING in stages -> UnlockState.WAITING_FOR_PAYMENT
                Stage.USED_ELSEWHERE in stages -> UnlockState.USED_ELSEWHERE
                else -> UnlockState.LOCKED
            }
        }

        /** Google allows one unfinished purchase of a product at a time, whichever biodata it is for. */
        fun openElsewhere(productId: String, records: List<PurchaseRecord>, biodataId: String): Boolean =
            records.any { it.productId == productId && it.biodataId != biodataId && it.stage in OPEN }

        /** Deleting a biodata while its payment is unfinished would lose what was paid for. */
        fun canDelete(records: List<PurchaseRecord>, biodataId: String): Boolean =
            records.none { it.biodataId == biodataId && it.stage in OPEN }

        private val OPEN = setOf(Stage.PENDING, Stage.PAID, Stage.UNLOCKED)
    }
}
