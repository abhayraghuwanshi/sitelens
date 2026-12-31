package app.lagnabiodata.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import kotlin.io.encoding.Base64

@Serializable
data class ReceiptPayload(
    val v: Int,
    val productId: String,
    val biodataId: String,
    val includes: List<String>,
    val issuedAt: Long,
)

private val base64Url = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT_OPTIONAL)

/**
 * Checks receipts offline. A receipt is base64url(JSON) + "." + base64url(signature), and the Ed25519
 * signature covers the decoded JSON bytes. Android only has Ed25519 built in from version 13, hence BouncyCastle.
 */
class ReceiptVerifier private constructor(private val key: Ed25519PublicKeyParameters) {

    /** The payload when the receipt is genuine and was issued for [biodataId], otherwise null. */
    fun read(receipt: String, biodataId: String): ReceiptPayload? = runCatching {
        val parts = receipt.split('.')
        if (parts.size != 2) return null
        val payload = base64Url.decode(parts[0])
        val signature = base64Url.decode(parts[1])
        val signer = Ed25519Signer().apply { init(false, key); update(payload, 0, payload.size) }
        if (!signer.verifySignature(signature)) return null
        json.decodeFromString<ReceiptPayload>(payload.decodeToString()).takeIf { it.v == 1 && it.biodataId == biodataId }
    }.getOrNull()

    companion object {
        private val json = Json { ignoreUnknownKeys = true }

        /** Null when the key is missing or isn't 32 bytes of base64url. */
        fun fromRawKey(base64: String): ReceiptVerifier? = runCatching {
            val raw = base64Url.decode(base64.trim())
            require(raw.size == 32)
            ReceiptVerifier(Ed25519PublicKeyParameters(raw, 0))
        }.getOrNull()
    }
}
