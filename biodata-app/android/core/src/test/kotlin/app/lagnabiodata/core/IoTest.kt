package app.lagnabiodata.core

import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import java.io.File
import java.net.InetSocketAddress
import java.nio.file.Files
import kotlin.test.*

class ApiTest {
    private var reply = 200 to ""
    private var got = ""
    private var ifNoneMatch: String? = null
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { x ->
            got = x.requestBody.readBytes().decodeToString()
            ifNoneMatch = x.requestHeaders.getFirst("If-None-Match")
            x.responseHeaders.add("ETag", "\"e1\"")
            val body = reply.second.toByteArray()
            x.sendResponseHeaders(reply.first, if (body.isEmpty()) -1 else body.size.toLong())
            if (body.isNotEmpty()) x.responseBody.write(body)
            x.close()
        }
        start()
    }
    private val api = ApiClient("http://127.0.0.1:${server.address.port}")

    @AfterTest fun stop() = server.stop(0)

    private fun verify(code: Int, body: String = "") = runBlocking { reply = code to body; api.verify("clean_pdf", "tok", ID) }

    @Test fun `answers map to the right outcome`() {
        assertEquals(VerifyResult.Granted("r"), verify(200, """{"valid":true,"receipt":"r"}"""))
        assertEquals("""{"productId":"clean_pdf","purchaseToken":"tok","biodataId":"$ID"}""", got)
        assertEquals(VerifyResult.Pending, verify(402, """{"valid":false,"reason":"pending"}"""))
        assertEquals(VerifyResult.NotCompleted, verify(402, """{"valid":false,"reason":"cancelled"}"""))
        assertEquals(VerifyResult.UsedElsewhere, verify(409, "{}"))
    }

    @Test fun `trouble is never reported as a failed payment`() {
        for (code in listOf(400, 404, 413, 429, 500, 502, 503, 504)) assertEquals(VerifyResult.TryLater, verify(code, "x"), "$code")
        assertEquals(VerifyResult.TryLater, verify(200, "<html>wifi login</html>"))
        assertEquals(VerifyResult.TryLater, verify(402, "nonsense"))
        server.stop(0)
        assertEquals(VerifyResult.TryLater, runBlocking { api.verify("clean_pdf", "tok", ID) })
        assertEquals(VerifyResult.TryLater, runBlocking { ApiClient("").verify("clean_pdf", "tok", ID) })
    }

    @Test fun `config fetch uses the etag`() = runBlocking {
        reply = 200 to "{}"
        assertEquals(ApiClient.FetchedConfig("{}", "\"e1\""), api.fetchConfig(null))
        reply = 304 to ""
        assertNull(api.fetchConfig("\"e1\"")); assertEquals("\"e1\"", ifNoneMatch)
        reply = 500 to "x"
        assertNull(api.fetchConfig(null))
    }
}

class StorageTest {
    private val dir: File = Files.createTempDirectory("lagna").toFile()
    @AfterTest fun clean() { dir.deleteRecursively() }

    private fun <T> withRepo(block: suspend (BiodataRepository) -> T): T = runBlocking {
        val job = Job()
        val repo = BiodataRepository(File(dir, "b"), CoroutineScope(Dispatchers.Default + job)).apply { start() }
        repo.loaded.first { it }
        block(repo).also { job.cancelAndJoin() }
    }

    private suspend fun until(what: () -> Boolean) = withTimeout(5000) { while (!what()) delay(5) }

    @Test fun `each change is saved and survives a restart`() {
        val id = withRepo { r ->
            val b = r.create("warli", Lang.MR)
            for (n in listOf("स", "स्", "स्ने", "स्नेहा")) r.update(b.id) { it.withValue("fullName", n) }
            until { File(dir, "b/${b.id}.json").let { it.exists() && "स्नेहा" in it.readText() } }
            b.id
        }
        assertTrue(Regex("[0-9a-f-]{36}").matches(id))
        withRepo { r ->
            assertEquals("स्नेहा", r.get(id)!!.fullName)
            r.delete(id); until { !File(dir, "b/$id.json").exists() }
        }
        withRepo { assertTrue(it.biodatas.value.isEmpty()) }
    }

    @Test fun `one damaged file does not hide the others`() {
        val id = withRepo { r -> r.create("warli", Lang.MR).id.also { until { File(dir, "b/$it.json").exists() } } }
        File(dir, "b/bad.json").writeText("{")
        withRepo { assertEquals(listOf(id), it.biodatas.value.map { b -> b.id }) }
        assertTrue(File(dir, "b/bad.json").exists())
    }

    @Test fun `a failed save is reported`() {
        File(dir, "b").writeText("a file where the folder should be")
        withRepo { r -> r.create("warli", Lang.MR); withTimeout(5000) { r.saveFailed.first { it } } }
    }

    @Test fun `ledger round trip keeps an unreadable file aside`() = runBlocking {
        val f = File(dir, "p.json")
        val rec = PurchaseRecord("clean_pdf", ID, Stage.PAID, "t")
        FileLedger(f).save(listOf(rec))
        assertEquals(listOf(rec), FileLedger(f).load())
        f.writeText("garbage")
        assertEquals(emptyList(), FileLedger(f).load())
        assertTrue(dir.list()!!.any { it.startsWith("p.json.unreadable-") })
    }
}
