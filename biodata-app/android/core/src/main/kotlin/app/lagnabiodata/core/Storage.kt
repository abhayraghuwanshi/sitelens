package app.lagnabiodata.core

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID

private val storeJson = Json { ignoreUnknownKeys = true; encodeDefaults = false; coerceInputValues = true }

/** Writes to a second file and swaps it in, so a crash or full disk never leaves half a file. */
internal fun writeAtomically(file: File, text: String) {
    file.parentFile?.mkdirs()
    val tmp = File(file.path + ".tmp")
    FileOutputStream(tmp).use { out ->
        out.write(text.toByteArray())
        out.fd.sync()
    }
    if (!tmp.renameTo(file)) throw IOException("could not replace ${file.name}")
}

class JsonFile<T>(private val file: File, private val serializer: KSerializer<T>) {
    /** Null when there is no file or it can't be read. */
    fun read(): T? = runCatching { storeJson.decodeFromString(serializer, file.readText()) }.getOrNull()
    fun write(value: T) = writeAtomically(file, storeJson.encodeToString(serializer, value))
}

/** An unreadable ledger is set aside, not overwritten: it may be the only record of a payment. */
class FileLedger(private val file: File, private val io: CoroutineDispatcher = Dispatchers.IO) : Ledger {
    private val json = JsonFile(file, ListSerializer(PurchaseRecord.serializer()))

    override suspend fun load(): List<PurchaseRecord> = withContext(io) {
        json.read() ?: emptyList<PurchaseRecord>().also {
            if (file.exists()) file.renameTo(File(file.path + ".unreadable-" + System.currentTimeMillis()))
        }
    }

    override suspend fun save(records: List<PurchaseRecord>) = withContext(io) { json.write(records) }
}

/**
 * All biodatas, one JSON file each. [update] changes the list at once and saves right behind it,
 * so every keystroke is kept without the screen waiting for the disk.
 */
class BiodataRepository(
    private val dir: File,
    private val scope: CoroutineScope,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val list = MutableStateFlow<List<Biodata>>(emptyList())
    private val failed = MutableStateFlow(false)
    private val loadedState = MutableStateFlow(false)
    private val changes = Channel<Unit>(Channel.CONFLATED)
    private val onDisk = mutableMapOf<String, Biodata>()

    /** Newest change first. */
    val biodatas: StateFlow<List<Biodata>> = list.asStateFlow()
    /** True while the last save didn't work, for example because the phone is full. */
    val saveFailed: StateFlow<Boolean> = failed.asStateFlow()
    val loaded: StateFlow<Boolean> = loadedState.asStateFlow()

    fun start() {
        scope.launch(io) {
            val found = dir.listFiles { f -> f.name.endsWith(".json") }.orEmpty()
                .mapNotNull { JsonFile(it, Biodata.serializer()).read() }
            found.forEach { onDisk[it.id] = it }
            list.update { current -> (current + found.filter { f -> current.none { it.id == f.id } }).sorted() }
            loadedState.value = true
            for (change in changes) flush()
        }
    }

    fun get(id: String): Biodata? = list.value.firstOrNull { it.id == id }

    fun create(templateId: String, lang: Lang): Biodata {
        val t = now()
        val b = Biodata(UUID.randomUUID().toString(), templateId, lang = lang, createdAt = t, updatedAt = t)
        list.update { listOf(b) + it }
        changes.trySend(Unit)
        return b
    }

    fun update(id: String, change: (Biodata) -> Biodata) {
        list.update { all ->
            all.map { if (it.id == id) change(it).copy(id = id, updatedAt = now()) else it }.sorted()
        }
        changes.trySend(Unit)
    }

    fun delete(id: String) {
        list.update { all -> all.filterNot { it.id == id } }
        changes.trySend(Unit)
    }

    private fun flush() {
        val wanted = list.value.associateBy { it.id }
        failed.value = runCatching {
            wanted.values.filter { onDisk[it.id] != it }.forEach {
                JsonFile(file(it.id), Biodata.serializer()).write(it)
                onDisk[it.id] = it
            }
            (onDisk.keys - wanted.keys).forEach { id ->
                file(id).delete()
                onDisk -= id
            }
        }.isFailure
    }

    private fun file(id: String) = File(dir, "$id.json")
    private fun List<Biodata>.sorted() = sortedByDescending { it.updatedAt }
}
