package app.lagnabiodata.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/** The only two calls the app makes. Neither carries anything written in a biodata. */
class ApiClient(
    private val baseUrl: String,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    private val timeoutMs: Int = 15_000,
) : PurchaseVerifier {
    private val json = Json { ignoreUnknownKeys = true }

    val configured: Boolean get() = baseUrl.isNotBlank()

    data class FetchedConfig(val text: String, val etag: String?)

    /** Null when nothing changed or the server can't be reached; the app then goes on with what it has. */
    suspend fun fetchConfig(etag: String?): FetchedConfig? = withContext(io) {
        if (!configured) return@withContext null
        attempt {
            val c = open("/v1/config")
            try {
                etag?.let { c.setRequestProperty("If-None-Match", it) }
                if (c.responseCode == 200) FetchedConfig(c.inputStream.readLimited(), c.getHeaderField("ETag")) else null
            } finally {
                c.disconnect()
            }
        }
    }

    @Serializable
    private data class VerifyRequest(val productId: String, val purchaseToken: String, val biodataId: String)

    @Serializable
    private data class VerifyResponse(val valid: Boolean = false, val receipt: String? = null, val reason: String? = null)

    override suspend fun verify(productId: String, token: String, biodataId: String): VerifyResult = withContext(io) {
        if (!configured) return@withContext VerifyResult.TryLater
        attempt {
            val c = open("/v1/purchases/verify")
            try {
                c.requestMethod = "POST"
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                val body = json.encodeToString(VerifyRequest.serializer(), VerifyRequest(productId, token, biodataId))
                c.outputStream.use { it.write(body.toByteArray()) }
                val code = c.responseCode
                val text = (if (code < 400) c.inputStream else c.errorStream)?.readLimited().orEmpty()
                verdict(code, text)
            } finally {
                c.disconnect()
            }
        } ?: VerifyResult.TryLater
    }

    /** Only a clear 402 from the server counts as "not paid". 429, 5xx and anything odd mean ask again later. */
    internal fun verdict(code: Int, body: String): VerifyResult {
        val r = runCatching { json.decodeFromString<VerifyResponse>(body) }.getOrNull()
        return when (code) {
            200 -> r?.receipt?.takeIf { r.valid }?.let(VerifyResult::Granted) ?: VerifyResult.TryLater
            402 -> when (r?.reason) {
                "pending" -> VerifyResult.Pending
                "cancelled", "not_purchased" -> VerifyResult.NotCompleted
                else -> VerifyResult.TryLater
            }
            409 -> VerifyResult.UsedElsewhere
            else -> VerifyResult.TryLater
        }
    }

    private fun open(path: String) = (URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
        connectTimeout = timeoutMs
        readTimeout = timeoutMs
        instanceFollowRedirects = false
        setRequestProperty("Accept", "application/json")
    }

    private inline fun <T> attempt(block: () -> T?): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    private fun InputStream.readLimited(max: Int = 1_000_000): String = use { input ->
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            check(out.size() + n <= max) { "answer too large" }
            out.write(buffer, 0, n)
        }
        out.toString("UTF-8")
    }
}
