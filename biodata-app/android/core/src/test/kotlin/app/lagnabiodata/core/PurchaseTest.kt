package app.lagnabiodata.core

import kotlinx.coroutines.runBlocking
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import java.security.SecureRandom
import java.util.Base64
import kotlin.test.*

private val key = Ed25519PrivateKeyParameters(SecureRandom())
private val b64 = Base64.getUrlEncoder().withoutPadding()
private val publicKey = b64.encodeToString(key.generatePublicKey().encoded)

fun receipt(biodataId: String, vararg includes: String, signer: Ed25519PrivateKeyParameters = key, v: Int = 1): String {
    val json = """{"v":$v,"productId":"clean_pdf","biodataId":"$biodataId","includes":[${includes.joinToString { "\"$it\"" }}],"issuedAt":1}""".toByteArray()
    val s = Ed25519Signer().apply { init(true, signer); update(json, 0, json.size) }
    return b64.encodeToString(json) + "." + b64.encodeToString(s.generateSignature())
}

class ReceiptTest {
    private val verifier = ReceiptVerifier.fromRawKey(publicKey)!!

    @Test fun `genuine receipt unlocks its own biodata only`() {
        assertEquals(listOf("pdf"), verifier.read(receipt(ID, "pdf"), ID)?.includes)
        assertNull(verifier.read(receipt(ID, "pdf"), ID2))
    }

    @Test fun `changed, foreign or broken receipts are refused`() {
        val (_, sig) = receipt(ID, "pdf").split('.')
        assertNull(verifier.read(receipt(ID, "pdf", "reel").split('.')[0] + "." + sig, ID))
        assertNull(verifier.read(receipt(ID, "pdf", signer = Ed25519PrivateKeyParameters(SecureRandom())), ID))
        assertNull(verifier.read(receipt(ID, "pdf", v = 2), ID))
        listOf("", ".", "a.b", "a.b.c", "!!.??").forEach { assertNull(verifier.read(it, ID), it) }
    }

    /** Made by ../server/src/receipt.mjs with a throwaway key, so both sides are known to agree. */
    @Test fun `reads a receipt signed by the real server code`() {
        val v = ReceiptVerifier.fromRawKey("D96bOgnwpfxO-3AfKa4ZSMW1hD5oMzr22B42uHWUGOM")!!
        val r = "eyJ2IjoxLCJwcm9kdWN0SWQiOiJwZGZfcmVlbCIsImJpb2RhdGFJZCI6IjNmMGU4YTUyLTZjMGMtNGQxYy05YTUxLTBkMmY0YzFiN2ExMCIsImluY2x1ZGVzIjpbInBkZiIsInJlZWwiXSwiaXNzdWVkQXQiOjE3NjcxMzkyMDAwMDB9.sHoPnAqauV0r4tKr09bCZ0jdUY39Hz-9Z6M1nCru52Pz0bJb4hS4DcCqchLqK9-qh_cZqg-2kiVXfMkjWSyoCA"
        assertEquals(ReceiptPayload(1, "pdf_reel", ID, listOf("pdf", "reel"), 1767139200000), v.read(r, ID))
    }

    @Test fun `missing or malformed key gives no verifier`() =
        listOf("", "abc", b64.encodeToString(ByteArray(31))).forEach { assertNull(ReceiptVerifier.fromRawKey(it)) }
}

class PurchaseTest {
    private val steps = mutableListOf<String>()
    private var held: List<PlayPurchase>? = emptyList()
    private var answer: VerifyResult = VerifyResult.TryLater
    private var consumeWorks = true
    private var saveWorks = true
    private var disk = emptyList<PurchaseRecord>()
    private val pdf = bundled.product("clean_pdf")!!

    private fun coordinator() = PurchaseCoordinator(
        object : PlayStore {
            override suspend fun unfinished() = held
            override suspend fun consume(token: String): Boolean {
                steps += "consume"
                if (consumeWorks) held = held?.filterNot { it.token == token }
                return consumeWorks
            }
        },
        { _, _, id -> steps += "verify $id"; answer },
        ReceiptVerifier.fromRawKey(publicKey),
        object : Ledger {
            override suspend fun load() = disk
            override suspend fun save(records: List<PurchaseRecord>) {
                if (!saveWorks) throw java.io.IOException("full")
                steps += "save ${records.last().stage}"; disk = records
            }
        },
    )

    private fun PurchaseCoordinator.state(id: String = ID) =
        PurchaseCoordinator.stateOf(pdf, records.value, unlocks(records.value, id), id)

    private fun play(paid: Boolean = true, id: String? = ID) = PlayPurchase("t1", "clean_pdf", paid, id).also { held = listOf(it) }

    @Test fun `receipt is saved before the purchase is consumed`() = runBlocking {
        val c = coordinator()
        answer = VerifyResult.Granted(receipt(ID, "pdf"))
        c.started("clean_pdf", ID)
        c.onPurchase(play())
        assertEquals(listOf("save STARTED", "save PAID", "verify $ID", "save UNLOCKED", "consume", "save DONE"), steps)
        assertEquals(UnlockState.UNLOCKED, c.state())
        assertEquals(UnlockState.LOCKED, c.state(ID2))
    }

    @Test fun `server down means confirming, then unlocks after a restart`() = runBlocking {
        coordinator().run { onPurchase(play()); assertEquals(UnlockState.CONFIRMING, state()) }
        assertFalse("consume" in steps)
        val restarted = coordinator().apply { load() }
        assertEquals(UnlockState.CONFIRMING, restarted.state())
        answer = VerifyResult.Granted(receipt(ID, "pdf"))
        restarted.recover()
        assertEquals(UnlockState.UNLOCKED, restarted.state())
        assertEquals(Stage.DONE, disk.single().stage)
    }

    @Test fun `pending UPI payment waits, then finishes`() = runBlocking {
        val c = coordinator()
        c.onPurchase(play(paid = false))
        assertEquals(UnlockState.WAITING_FOR_PAYMENT, c.state())
        assertTrue(steps.none { it.startsWith("verify") })
        assertFalse(PurchaseCoordinator.canDelete(c.records.value, ID))
        assertTrue(PurchaseCoordinator.openElsewhere("clean_pdf", c.records.value, ID2))
        answer = VerifyResult.Granted(receipt(ID, "pdf"))
        play(paid = true); c.recover()
        assertEquals(UnlockState.UNLOCKED, c.state())
        assertTrue(PurchaseCoordinator.canDelete(c.records.value, ID))
    }

    @Test fun `expired UPI request goes back to locked only when the server says so`() = runBlocking {
        val c = coordinator()
        c.onPurchase(play(paid = false))
        held = emptyList(); c.recover()
        assertEquals(UnlockState.WAITING_FOR_PAYMENT, c.state())
        answer = VerifyResult.NotCompleted; c.recover()
        assertEquals(UnlockState.LOCKED, c.state())
        assertEquals(Stage.NOT_COMPLETED, c.records.value.single().stage)
    }

    @Test fun `Google Play being unreachable changes nothing`() = runBlocking {
        val c = coordinator()
        c.onPurchase(play(paid = false)); held = null; c.recover()
        assertEquals(UnlockState.WAITING_FOR_PAYMENT, c.state())
    }

    @Test fun `failed consume is tried again and stays unlocked`() = runBlocking {
        val c = coordinator()
        answer = VerifyResult.Granted(receipt(ID, "pdf")); consumeWorks = false
        c.onPurchase(play())
        assertEquals(UnlockState.UNLOCKED, c.state()); assertEquals(Stage.UNLOCKED, disk.single().stage)
        consumeWorks = true; c.recover()
        assertEquals(Stage.DONE, disk.single().stage)
    }

    @Test fun `never consumes when the receipt cannot be saved or checked`() = runBlocking {
        val c = coordinator()
        answer = VerifyResult.Granted(receipt(ID2, "pdf"))
        c.onPurchase(play())
        assertEquals(UnlockState.CONFIRMING, c.state())
        answer = VerifyResult.Granted(receipt(ID, "pdf")); saveWorks = false
        assertFails { c.recover() }
        assertFalse("consume" in steps)
    }

    @Test fun `purchase without an id goes to the biodata it was started for`() = runBlocking {
        val c = coordinator()
        answer = VerifyResult.Granted(receipt(ID2, "pdf"))
        c.started("clean_pdf", ID2); c.onPurchase(play(id = null))
        assertEquals(UnlockState.UNLOCKED, c.state(ID2))
    }

    @Test fun `closing the payment sheet leaves nothing behind`() = runBlocking {
        val c = coordinator()
        c.started("clean_pdf", ID)
        steps.clear()
        saveWorks = true
        c.notStarted("clean_pdf", ID2)
        assertEquals(1, c.records.value.size)
    }

    @Test fun `the 99 rupee pack also unlocks the PDF`() = runBlocking {
        val c = coordinator()
        answer = VerifyResult.Granted(receipt(ID, "pdf", "reel"))
        c.onPurchase(play().copy(productId = "pdf_reel"))
        assertEquals(UnlockState.UNLOCKED, c.state())
    }
}
