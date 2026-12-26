package io.github.jao101.komposition

import android.content.Context
import android.os.SystemClock
import android.util.Log
import androidx.compose.runtime.staticCompositionLocalOf
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONException
import org.json.JSONObject

/** Gibt es eine neuere App-Datei? Beim Öffnen, höchstens alle 10 Minuten, oder auf Knopfdruck in den Einstellungen. Laden und installieren macht Updater. */
class Neu(private val c: Context, private val http: OkHttpClient, private val code: Int = Updater.code(c)) {
  /** Name der neueren Version oder leer */
  val da = MutableStateFlow(""); private var zuletzt = -HOUR; private var gesagt = -HOUR
  private suspend fun online(): JSONObject? = withContext(Dispatchers.IO) { try { http.newCall(Request.Builder().url(WEB + "app/version.json?" + System.currentTimeMillis()).build()).execute().use { if (it.isSuccessful) JSONObject(it.body!!.string()) else null } }
    catch (e: IOException) { null } catch (e: JSONException) { Log.w("Neu", e); null } }

  suspend fun pruefen(sagen: (Toast) -> Unit) {
    val p = c.getSharedPreferences("app", Context.MODE_PRIVATE); val was = p.getInt("version", if (Updater.updated(c)) 1 else 0); val erstmals = was != code
    if (!erstmals && SystemClock.elapsedRealtime() - zuletzt < PAUSE) return
    val n = online(); zuletzt = if (n == null) -HOUR else SystemClock.elapsedRealtime()
    if (erstmals) { p.edit().putInt("version", code).apply(); if (was in 1 until code) { val news = if (n?.optInt("code") == code) n.optString("news") else ""; sagen(Toast("Aktualisiert auf ${BuildInfo.version(c)}" + if (news.isEmpty()) "" else ": $news", "OK", NICHTS)) } }
    if (n != null && n.optInt("code") > code) { da.value = n.optString("name"); if (SystemClock.elapsedRealtime() - gesagt < HOUR) return; gesagt = SystemClock.elapsedRealtime() // Meldung höchstens einmal pro Stunde
      sagen(Toast("App-Version ${da.value} ist da.", "Aktualisieren", LADEN)) }
  }
  /** Knopf «Nach Update suchen»: sofort fragen. Antwort für den Knopf, leer wenn eine neue Version da ist (steht dann in da) */
  suspend fun suchen(): String { val n = online() ?: return "Suche hat nicht geklappt. Versuch es nochmals, sobald du Netz hast."; zuletzt = SystemClock.elapsedRealtime()
    if (n.optInt("code") <= code) return "Du hast die neuste Version."; da.value = n.optString("name"); gesagt = zuletzt; return "" }
  companion object { private const val HOUR = 3_600_000L; private const val PAUSE = 600_000L; const val LADEN = -1; const val NICHTS = -2 }
}
val LocalNeu = staticCompositionLocalOf<Neu?> { null }
