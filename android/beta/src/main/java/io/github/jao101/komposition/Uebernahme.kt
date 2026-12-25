package io.github.jao101.komposition

import android.annotation.SuppressLint
import android.content.Context
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.File
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

/**
 * Bis 2.5 war die App ein Fenster mit der Website. Beim ersten Start danach einmalig alles holen, was sie auf dem Gerät gespeichert hat
 * (Anmeldung, vorgemerkte Check-ins, Abos, Offline-Stand), danach dort löschen. Ohne Internet: Die Seite dazu kommt aus der App selbst.
 */
object Uebernahme {
  private const val ORIGIN = "https://jao101.github.io"
  /** Gleiche Adresse wie die Website, aber ausserhalb von /komposition/, sonst antwortet ihr Service Worker */
  private const val SEITE = "$ORIGIN/uebernahme"
  const val HTML = """<!doctype html><meta charset="utf-8"><script>(async () => {
  const r = { l: {}, k: {} };
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); r.l[k] = localStorage.getItem(k); } } catch (e) { r.err = String(e); }
  const gross = async () => {
    const db = await new Promise((ok, no) => { const q = indexedDB.open("komposition"); q.onupgradeneeded = () => q.transaction.abort(); q.onsuccess = () => ok(q.result); q.onerror = q.onblocked = () => no(); });
    await new Promise((ok, no) => { const q = db.transaction("kv").objectStore("kv").openCursor(); q.onsuccess = () => { const c = q.result; if (!c) return ok(); r.k[c.key] = JSON.stringify(c.value); c.continue(); }; q.onerror = () => no(); });
  };
  await Promise.race([gross().catch(() => {}), new Promise((ok) => setTimeout(ok, 5000))]);
  Alt.da(JSON.stringify(r));
})()</script>"""

  suspend fun wennNoetig(c: Context) {
    val p = c.getSharedPreferences("app", Context.MODE_PRIVATE); if (p.getBoolean("uebernommen", false)) return
    if (File(c.applicationInfo.dataDir, "app_webview").exists()) {
      val r = try { withTimeoutOrNull(12_000) { holen(c) } } catch (e: RuntimeException) { Log.w("Uebernahme", "kein WebView", e); null }
      val gut = r != null && !r.has("err") && withContext(Dispatchers.IO) { ablegen(c, r) }
      // Beim nächsten Start nochmals versuchen, höchstens dreimal
      if (!gut) { val n = p.getInt("versuche", 0) + 1; p.edit().putInt("versuche", n).putBoolean("uebernommen", n >= 3).apply(); return }
      p.edit().putBoolean("uebernommen", true).commit(); withContext(Dispatchers.Main) { WebStorage.getInstance().deleteOrigin(ORIGIN) }
    } else p.edit().putBoolean("uebernommen", true).apply()
  }

  /** Was schon da ist, bleibt */
  fun ablegen(c: Context, r: JSONObject): Boolean {
    val alt = r.getJSONObject("l"); val prefs = c.getSharedPreferences("speicher", Context.MODE_PRIVATE); val e = prefs.edit()
    alt.keys().forEach { if (!prefs.contains(it)) e.putString(it, alt.getString(it)) }
    val gross = r.getJSONObject("k"); gross.keys().forEach { k -> val f = Kern.datei(c, k); if (!f.exists()) try { f.writeText(gross.getString(k)) } catch (x: IOException) { f.delete() } } // nur der Offline-Stand, kommt sonst vom Server
    return e.commit()
  }

  private class Alt(val fertig: CompletableDeferred<JSONObject>) { @JavascriptInterface fun da(s: String) { fertig.complete(JSONObject(s)) } }
  @SuppressLint("SetJavaScriptEnabled")
  private suspend fun holen(c: Context): JSONObject = withContext(Dispatchers.Main) {
    val fertig = CompletableDeferred<JSONObject>(); val w = WebView(c)
    try {
      w.settings.apply { javaScriptEnabled = true; domStorageEnabled = true; allowFileAccess = false; allowContentAccess = false }
      w.addJavascriptInterface(Alt(fertig), "Alt")
      w.webViewClient = object : WebViewClient() { // nichts aus dem Netz
        override fun shouldInterceptRequest(v: WebView, q: WebResourceRequest) = WebResourceResponse("text/html", "utf-8", (if (q.url.toString() == SEITE) HTML else "").byteInputStream())
        override fun shouldOverrideUrlLoading(v: WebView, q: WebResourceRequest) = true
      }
      w.loadUrl(SEITE); fertig.await()
    } finally { w.destroy() }
  }
}
