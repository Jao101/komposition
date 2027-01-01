package io.github.jao101.komposition

import android.content.Context
import android.util.Log
import com.dokar.quickjs.QuickJs
import com.dokar.quickjs.binding.define
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Headers.Companion.toHeaders
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject

class Toast(val text: String, val label: String, val id: Int, val at: Long = System.nanoTime())

/**
 * Die Logik der Website (js/, gebündelt in kern.js) in QuickJS, ohne Browser. Alles läuft in einem eigenen Thread.
 * Die Oberfläche fragt mit view() Daten zum Zeichnen ab und löst mit call() etwas aus; changes zählt hoch, wenn sich etwas geändert hat.
 */
class Kern(private val app: Context, private val http: Call.Factory = client(), private val ort: Ort? = null, private val vorher: suspend () -> Unit = {}) {
  private val thread = Executors.newSingleThreadExecutor { Thread(null, it, "kern", 16L shl 20) }.asCoroutineDispatcher()
  private val scope = CoroutineScope(SupervisorJob() + thread)
  private val lock = Mutex()
  private lateinit var js: QuickJs
  private val ready = CompletableDeferred<Unit>()
  val changes = MutableStateFlow(0)
  /** Warum der Kern nicht startet (sonst leer) */
  val fehler = MutableStateFlow("")
  /** Rückfragen des Kerns: { id, title, text, opts: [{ k, t }] }, Antwort mit call("answer", { id, k }) */
  val asks = MutableSharedFlow<JSONObject>(extraBufferCapacity = 4)
  val toasts = MutableSharedFlow<Toast>(extraBufferCapacity = 8)
  /** Der Kern will eine andere Seite zeigen («#/fahrt/3»); mit «+» davor kommt sie zur jetzigen dazu */
  val gos = MutableSharedFlow<String>(extraBufferCapacity = 4)

  /** Anmeldung bei Träwelling öffnen: Adresse der Seite, Antwort mit call("trwlBack", { url }) */
  val logins = MutableSharedFlow<String>(extraBufferCapacity = 1)

  /** Mitteilungen: «ein:<Schlüssel>» = bei Google anmelden, «aus» = abmelden (Push.kt) */
  val push = MutableSharedFlow<String>(replay = 4)
  /** Android um Erlaubnis für Mitteilungen fragen: «erste» oder «nochmals» (dann notfalls die Handy-Einstellungen) */
  val erlaubnis = MutableSharedFlow<String>(extraBufferCapacity = 1)

  /** Bildschirm anlassen (Live-Seite) */
  val wach = MutableStateFlow(false)
  /** Letzter Stand der Seiten (Name + Angaben → JSON), damit sie beim Öffnen sofort da sind */
  /** Letzter Stand der Kartenseite (Linien und Ausschnitt), damit sie beim nächsten Öffnen gleich da ist */
  @Volatile var karte: Any? = null
  val letzte = ConcurrentHashMap<String, String>()
  /** Eigene Fahrten für die Live-Mitteilung, als JSON-Liste */
  val fahrten = MutableStateFlow("")
  /** Offene Züge der gespeicherten Reisen für das Widget, als JSON-Liste (leer = noch nichts gemeldet) */
  val reisen = MutableStateFlow("")

  private val prefs = app.getSharedPreferences("speicher", Context.MODE_PRIVATE)
  private val dir = File(app.filesDir, "kv").apply { mkdirs() }
  private val timers = HashMap<Int, Job>()
  private val calls = ConcurrentHashMap<Int, Call>()
  private val done = ConcurrentHashMap<Int, Pair<String, String>>()
  private val waiting = ConcurrentHashMap<Int, CompletableDeferred<JSONObject>>()
  private val sockets = ConcurrentHashMap<Int, WebSocket>()
  private val ruck by lazy { Bewegung(app) { post("__motion(${JSONObject.quote(it)})") } }
  private val ids = AtomicInteger()

  init { scope.launch { try { start(); ready.complete(Unit) } catch (e: Throwable) { Log.e(TAG, "Kern startet nicht", e); fehler.value = "${e.javaClass.simpleName}: ${e.message}".take(400); ready.completeExceptionally(e) } } }

  private suspend fun start() {
    vorher()
    js = QuickJs.create(thread).apply { maxStackSize = 8L shl 20; memoryLimit = 512L shl 20 }
    js.define("__host") {
      function("log") { a -> val s = a[0].toString(); if (s.startsWith("E")) Log.e(TAG, s.drop(2)) else Log.i(TAG, s.drop(2)); null }
      function("timer") { a -> val id = num(a[0]).toInt(); val ms = num(a[1]).toLong(); timers.remove(id)?.cancel(); timers[id] = scope.launch { delay(ms); timers.remove(id); run("__fire($id)") }; null }
      function("clear") { a -> timers.remove(num(a[0]).toInt())?.cancel(); null }
      function("fetch") { a -> fetch(num(a[0]).toInt(), a[1].toString(), JSONObject(a[2].toString())); null }
      function("abort") { a -> calls.remove(num(a[0]).toInt())?.cancel(); null }
      function("meta") { a -> done[num(a[0]).toInt()]!!.first }
      function("body") { a -> done.remove(num(a[0]).toInt())!!.second }
      function("lget") { a -> prefs.getString(a[0].toString(), null) }
      function("lset") { a -> prefs.edit().putString(a[0].toString(), a[1].toString()).apply(); null }
      function("ldel") { a -> prefs.edit().remove(a[0].toString()).apply(); null }
      function("lkeys") { _ -> JSONArray(prefs.all.keys).toString() }
      function("kget") { a -> file(a[0].toString()).takeIf { it.exists() }?.readText() }
      function("kset") { a -> kset(file(a[0].toString()), a[1].toString()) }
      function("random") { a -> hex(ByteArray(num(a[0]).toInt()).also { SecureRandom().nextBytes(it) }) }
      function("sha256") { a -> val h = a[0].toString(); hex(MessageDigest.getInstance("SHA-256").digest(ByteArray(h.length / 2) { h.substring(it * 2, it * 2 + 2).toInt(16).toByte() })) }
      function("geo") { a -> val id = num(a[0]).toInt(); val back = { r: JSONObject -> post("__geo($id,${JSONObject.quote(r.toString())})"); Unit }; if (ort == null) back(JSONObject().put("code", 2)) else ort.start(id, a[1] as Boolean, num(a[2]).toLong(), num(a[3]).toLong(), back); null }
      function("geostop") { a -> ort?.stop(num(a[0]).toInt()); null }
      function("ws") { a -> open(num(a[0]).toInt(), a[1].toString()); null }
      function("wssend") { a -> sockets[num(a[0]).toInt()]?.send(a[1].toString()); null }
      function("wsclose") { a -> sockets.remove(num(a[0]).toInt())?.close(1000, null); null }
      function("motion") { a -> ruck.on(a[0] as Boolean); null }
      function("zone") { a -> zone(a[0].toString(), num(a[1]).toLong()) }
      function("emit") { a -> event(a[0].toString(), a[1].toString()); null }
    }
    // Übersetzten Kern merken: spart beim nächsten Start das Einlesen. Android leert den Ordner bei jedem Update.
    val f = File(app.codeCacheDir, "kern.bin"); val fertig = if (f.exists()) try { f.readBytes() } catch (e: IOException) { null } else null
    if (fertig != null) try { js.evaluate<Any?>(fertig); return } catch (e: com.dokar.quickjs.QuickJsException) { Log.w(TAG, "Gemerkter Kern unbrauchbar", e); f.delete() }
    val code = withContext(kotlinx.coroutines.Dispatchers.IO) { app.assets.open("kern.js").use { it.readBytes().decodeToString() } }
    val b = js.compile("$code;0", "kern.js", false); js.evaluate<Any?>(b)
    try { val t = File(f.path + ".neu"); t.writeBytes(b); t.renameTo(f) } catch (e: IOException) { Log.w(TAG, "Kern merken", e) }
  }

  private suspend fun run(code: String) { lock.withLock { try { js.evaluate<Any?>("$code;0") } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; Log.e(TAG, code.take(80), e) } } }
  private fun post(code: String) = scope.launch { ready.await(); run(code) }

  private fun event(type: String, data: String) {
    when (type) {
      "change" -> changes.value++
      "toast" -> JSONObject(data).let { toasts.tryEmit(Toast(it.getString("text"), it.getString("label"), it.getInt("id"))) }
      "go" -> gos.tryEmit(data)
      "login" -> logins.tryEmit(data)
      "push" -> push.tryEmit(data)
      "erlaubnis" -> erlaubnis.tryEmit(data)
      "awake" -> wach.value = data == "1"
      "trips" -> fahrten.value = data
      "plans" -> reisen.value = data
      "vibrate" -> vibrate(JSONArray(data))
      "ask" -> asks.tryEmit(JSONObject(data))
      "reply" -> JSONObject(data).let { waiting.remove(it.getInt("id"))?.complete(it.getJSONObject("r").put("failed", it.optBoolean("failed"))) }
    }
  }

  /**
   * Daten einer Seite als JSON-Text («null», solange niemand angemeldet ist).
   * Nicht abbrechbar, sobald JavaScript läuft: Beim Abbrechen (Seite gewechselt) unterbricht QuickJS den Kern und wirft alle wartenden Promises weg, auch fremde Abfragen.
   */
  suspend fun view(name: String, args: JSONObject = JSONObject()): String { ready.await(); return withContext(thread) { lock.withLock { withContext(NonCancellable) { js.evaluate<String>("__view(${JSONObject.quote(name)},${JSONObject.quote(args.toString())})") } } } }

  /** Etwas auslösen und auf das Ergebnis warten (msg = Meldung für den Nutzer, failed = ging nicht). */
  suspend fun call(name: String, args: JSONObject = JSONObject()): JSONObject {
    val id = ids.incrementAndGet(); val d = CompletableDeferred<JSONObject>(); waiting[id] = d
    post("__call($id,${JSONObject.quote(name)},${JSONObject.quote(args.toString())})"); return d.await()
  }
  fun send(name: String, args: JSONObject = JSONObject()) { scope.launch { call(name, args) } }

  fun online(on: Boolean) { post("__online($on)") }
  fun hidden(h: Boolean) { post("__hidden($h)") }
  /** Darf die App den Standort lesen? */
  fun place(on: Boolean) { post("__place($on)") }
  fun close() { ruck.on(false); sockets.values.forEach { it.cancel() }; scope.launch { timers.values.forEach { it.cancel() }; calls.values.forEach { it.cancel() }; lock.withLock { js.close() } } }

  // ---- Netz ----
  private fun fetch(id: Int, url: String, o: JSONObject) {
    fun end(meta: JSONObject, body: String) { calls.remove(id); done[id] = meta.toString() to body; post("__done($id)") }
    fun fail(e: Throwable) = end(JSONObject().put("error", e.message ?: e.javaClass.simpleName), "")
    if (!url.startsWith("https://")) { // Daten, die zur App gehören (data/…)
      scope.launch(kotlinx.coroutines.Dispatchers.IO) { try { end(JSONObject().put("status", 200), app.assets.open(url).use { it.readBytes().decodeToString() }) } catch (e: IOException) { fail(e) } }; return
    }
    try {
      val h = o.getJSONObject("headers"); val headers = h.keys().asSequence().associateWith { h.getString(it) }
      val method = o.getString("method").uppercase(); val text = if (o.isNull("body")) null else o.getString("body")
      val body = (if (o.has("b64")) java.util.Base64.getDecoder().decode(o.getString("b64")) else text?.toByteArray())?.toRequestBody((headers["content-type"] ?: "text/plain;charset=UTF-8").toMediaTypeOrNull()) ?: if (method in setOf("POST", "PUT", "PATCH")) ByteArray(0).toRequestBody() else null
      val c = http.newCall(Request.Builder().url(url).headers(headers.toHeaders()).header("User-Agent", AGENT).method(method, body).build()); calls[id] = c
      c.enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) = fail(e)
        override fun onResponse(call: Call, response: Response) { try { response.use { r -> end(JSONObject().put("status", r.code).put("statusText", r.message).put("url", url).put("headers", JSONObject(r.headers.toMap() as Map<*, *>)), r.body?.string() ?: "") } } catch (e: IOException) { fail(e) } }
      })
    } catch (e: IllegalArgumentException) { fail(e) }
  }

  /** Dauerhafte Verbindung (Standorte der anderen) */
  private fun open(id: Int, url: String) {
    fun tell(k: String, d: String) { post("__ws($id,${JSONObject.quote(k)},${JSONObject.quote(d)})") }
    val f = http as? WebSocket.Factory ?: return tell("error", "keine Verbindung")
    try {
      sockets[id] = f.newWebSocket(Request.Builder().url(url).header("User-Agent", AGENT).build(), object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) = tell("open", "")
        override fun onMessage(webSocket: WebSocket, text: String) = tell("text", text)
        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null); sockets.remove(id); tell("close", reason) }
        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { sockets.remove(id); tell("error", t.message ?: "") }
      })
    } catch (e: IllegalArgumentException) { tell("error", e.message ?: "") }
  }

  private fun vibrate(p: JSONArray) = try { app.getSystemService(android.os.Vibrator::class.java)?.vibrate(android.os.VibrationEffect.createWaveform(LongArray(p.length() + 1) { if (it == 0) 0 else p.getLong(it - 1) }, -1)) } catch (e: RuntimeException) { Log.w(TAG, "Vibration", e) }

  // ---- Speicher ----
  private fun file(k: String) = datei(app, k)
  private fun kset(f: File, v: String): Boolean { if (v.isEmpty()) { f.delete(); return true }; val t = File(dir, f.name + ".neu"); return try { t.writeText(v); t.renameTo(f) } catch (e: IOException) { t.delete(); false } }

  companion object {
    /** Datei zu einem Schlüssel des grossen Speichers */
    fun datei(c: Context, k: String) = File(File(c.filesDir, "kv").apply { mkdirs() }, hex(k.toByteArray()))
    private const val TAG = "Kern"
    const val AGENT = "komposition (github.com/Jao101/komposition)"
    fun client(): OkHttpClient = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(90, TimeUnit.SECONDS).build()
    private fun num(x: Any?) = (x as Number).toDouble()
    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    /** Abstand zur Weltzeit in Minuten und Kürzel («MEZ»), null bei unbekannter Zone */
    fun zone(tz: String, ms: Long): String? = try {
      val z = ZoneId.of(tz); val i = Instant.ofEpochMilli(ms)
      "${z.rules.getOffset(i).totalSeconds / 60}|${TimeZone.getTimeZone(z).getDisplayName(z.rules.isDaylightSavings(i), TimeZone.SHORT, Locale("de", "CH"))}"
    } catch (e: java.time.DateTimeException) { null }
  }
}
