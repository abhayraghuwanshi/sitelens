package app.lagnabiodata.data

import android.content.Context
import app.lagnabiodata.BuildConfig
import app.lagnabiodata.core.ApiClient
import app.lagnabiodata.core.AppConfig
import app.lagnabiodata.core.ConfigChoice
import app.lagnabiodata.core.ConfigParser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import java.io.File

/** Starts from the bundled or last fetched config, then quietly takes a newer one from the server. */
class ConfigRepository(context: Context, private val api: ApiClient) {
    private val saved = File(context.filesDir, "config.json")
    private val savedEtag = File(context.filesDir, "config.etag")

    private val bundled: AppConfig = checkNotNull(
        ConfigParser.parse(context.assets.open("config.json").bufferedReader().use { it.readText() }),
    ) { "assets/config.json is not usable; :core:test checks it" }

    private val current = MutableStateFlow(pick(runCatching { saved.readText() }.getOrNull()?.let(ConfigParser::parse)))
    val config: StateFlow<AppConfig> = current

    suspend fun refresh() {
        val etag = withContext(Dispatchers.IO) {
            if (saved.exists()) runCatching { savedEtag.readText() }.getOrNull() else null
        }
        val fetched = api.fetchConfig(etag) ?: return
        val parsed = ConfigParser.parse(fetched.text) ?: return
        withContext(Dispatchers.IO) {
            runCatching {
                savedEtag.delete()
                val tmp = File(saved.path + ".tmp").apply { writeText(fetched.text) }
                if (tmp.renameTo(saved)) fetched.etag?.let(savedEtag::writeText)
            }
        }
        current.value = pick(parsed)
    }

    private fun pick(other: AppConfig?) = ConfigChoice.pick(bundled, other, BuildConfig.VERSION_CODE)
}
