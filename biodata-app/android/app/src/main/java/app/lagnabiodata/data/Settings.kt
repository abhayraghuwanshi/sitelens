package app.lagnabiodata.data

import android.content.Context
import app.lagnabiodata.core.Lang
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Marathi first, whatever language the phone is in. */
class Settings(context: Context) {
    private val prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
    private val current = MutableStateFlow(if (prefs.getString(LANG, null) == Lang.EN.name) Lang.EN else Lang.MR)
    val lang: StateFlow<Lang> = current

    fun setLang(lang: Lang) {
        prefs.edit().putString(LANG, lang.name).apply()
        current.value = lang
    }

    private companion object { const val LANG = "lang" }
}
