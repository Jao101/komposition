package io.github.jao101.komposition

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** Offener Zug einer gespeicherten Reise (kern/reise.js startWidget). d = Verspätung in Minuten, gl = Gleis von der Abfahrtstafel */
class Zug(o: JSONObject, live: JSONObject? = null) {
  val id = o.getInt("id"); val i = o.getInt("i"); val dep = o.getLong("dep"); val from: String = o.getString("from"); val st: String = o.getString("st"); val to: String = o.getString("to"); val line: String = o.getString("line"); val nr: String = o.getString("nr")
  val key = "$id-$i-$dep"
  val d = live?.optInt("d") ?: 0; val weg = live?.optBoolean("x") ?: false; private val neu = live?.optString("pl").orEmpty(); val pl: String = neu.ifEmpty { o.getString("pl") }; val plNeu = neu.isNotEmpty() && neu != o.getString("pl") && o.getString("pl").isNotEmpty()
  val ab get() = dep + d * MIN

  companion object {
    const val MIN = 60_000L; const val LIVE = 90 * MIN
    /** Der Zug, der als Nächstes fährt (bis 5 Min. nach der Abfahrt) */
    fun naechster(list: String, live: String, now: Long): Zug? = try { val a = JSONArray(list); val l = JSONObject(live); (0 until a.length()).map { a.getJSONObject(it).let { o -> Zug(o, l.optJSONObject("${o.getInt("id")}-${o.getInt("i")}-${o.getLong("dep")}")) } }.filter { it.ab + 5 * MIN > now }.minByOrNull { it.dep } } catch (e: JSONException) { null }
    /** Verspätung und Gleis aus der Abfahrtstafel (transport.opendata.ch): gleiche Minute und gleiche Zugnummer, sonst null */
    fun tafel(z: Zug, body: String): JSONObject? { val n = z.nr.filter { it.isDigit() }.trimStart('0'); if (n.isEmpty()) return null; val b = try { JSONObject(body).optJSONArray("stationboard") } catch (e: JSONException) { null } ?: return null
      for (k in 0 until b.length()) { val s = b.getJSONObject(k); val h = s.optJSONObject("stop") ?: continue; if (s.optString("name").filter { it.isDigit() }.trimStart('0') != n || Math.abs(h.optLong("departureTimestamp") * 1000 - z.dep) >= MIN) continue
        fun text(o: JSONObject?, f: String) = if (o == null || o.isNull(f)) "" else o.optString(f)
        return JSONObject().put("d", if (h.isNull("delay")) 0 else maxOf(0, h.optInt("delay"))).put("pl", text(h.optJSONObject("prognosis"), "platform").ifEmpty { text(h, "platform") }) }
      return null }
    /** Wann das Widget wieder nachsehen soll: kurz vor der Fahrt alle 5 Min., sonst zu Beginn der letzten 90 Min. oder nach Mitternacht */
    fun wieder(z: Zug?, now: Long): Long { val nacht = Instant.ofEpochMilli(now).atZone(ZH).truncatedTo(ChronoUnit.DAYS).plusDays(1).toInstant().toEpochMilli() + MIN
      return if (z == null) 0 else if (z.dep - now > LIVE) minOf(z.dep - LIVE, nacht) else now + 5 * MIN }
    val ZH: ZoneId = ZoneId.of("Europe/Zurich")
  }
}

/** Die eingecheckte Fahrt, ab 30 Min. vor der Abfahrt bis zur Ankunft. Ohne Countdown, damit nichts Altes dasteht, wenn Android das Widget einmal später auffrischt. */
class Fahrt private constructor(val id: Long, val klein: String, val gross: String, val titel: String, val spaet: Int, val weg: Boolean, val sub: String, val bis: Long) {
  companion object {
    private fun uhr(t: Long): String = Instant.ofEpochMilli(t).atZone(Zug.ZH).format(DateTimeFormatter.ofPattern("HH:mm"))
    private fun lesen(list: String, stand: String): List<Ride> { val o = try { JSONObject(stand) } catch (e: JSONException) { JSONObject() }; return Ride.list(list).onEach { if (it.id == o.optLong("id")) it.apply(o.optJSONObject("v")) } }
    fun jetzt(list: String, stand: String, now: Long): Fahrt? { val r = Ride.current(lesen(list, stand), now) ?: return null; val dep = r.departure(); val arr = r.arrival(); if (dep - now > Ride.EARLY || now >= arr) return null; val a = r.stops.first(); val b = r.stops.last()
      if (r.cancelled) return Fahrt(r.id, "Zug", r.line, r.line, 0, true, "${r.from} → ${r.to}", dep)
      if (now < dep) return Fahrt(r.id, if (a.quay.isEmpty()) "Zug" else "Gleis", a.quay.ifEmpty { r.line }, "${uhr(dep)} ${r.line}", Ride.diff(a.depPlan, a.dep), false, "${r.from} → ${r.to}", dep)
      val n = r.stops.drop(1).firstOrNull { it.at() > now } ?: b; val ziel = n === b
      return Fahrt(r.id, "Ankunft", uhr(arr), "Bis ${b.name}", b.late(), false, if (ziel) "Nächster Halt" + (if (b.quay.isEmpty()) "" else ", Gleis ${b.quay}") else "Nächster Halt ${n.name}, ${uhr(n.at())}", n.at()) }
    /** Beginn der nächsten Fahrt, die noch nicht im Widget steht (0 = keine) */
    fun beginn(list: String, now: Long): Long = Ride.list(list).map { it.departure() - Ride.EARLY }.filter { it > now }.minOrNull() ?: 0
  }
}

/** Widget «Nächste Reise» auf dem Startbildschirm; während einer eingecheckten Fahrt zeigt es die Fahrt. Die Reisen meldet der Kern, solange die App läuft; Verspätung und Gleis holt das Widget selbst, Ausfälle kommen mit den Mitteilungen. */
class ReiseWidget : AppWidgetProvider() {
  override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = holen(c)
  override fun onAppWidgetOptionsChanged(c: Context, m: AppWidgetManager, id: Int, o: android.os.Bundle) = zeigen(c)
  override fun onReceive(c: Context, i: Intent) { if (i.action == WECKER) holen(c) else super.onReceive(c, i) }
  override fun onDisabled(c: Context) { c.getSystemService(AlarmManager::class.java).cancel(wecker(c)) }

  /** Zuerst zeigen, was bekannt ist, dann bei Bedarf die Abfahrtstafel fragen */
  private fun holen(c: Context) {
    if (!da(c)) return; zeigen(c); if (fahrt(c) != null) return; val z = zug(c) ?: return; if (z.st.isEmpty() || z.dep - System.currentTimeMillis() > Zug.LIVE) return
    val p = goAsync(); thread { try { frage(z)?.let { merken(c, z.key, it); zeigen(c) } } catch (e: IOException) { Log.i("Widget", "Kein Netz", e) } finally { p?.finish() } }
  }

  companion object {
    private const val WECKER = "io.github.jao101.komposition.WIDGET"
    private val http by lazy { Kern.client().newBuilder().callTimeout(8, TimeUnit.SECONDS).build() }
    private fun prefs(c: Context) = c.getSharedPreferences("widget", Context.MODE_PRIVATE)
    private fun ids(c: Context) = AppWidgetManager.getInstance(c)?.getAppWidgetIds(ComponentName(c, ReiseWidget::class.java)) ?: IntArray(0)
    private fun da(c: Context) = ids(c).isNotEmpty()
    private fun wecker(c: Context) = PendingIntent.getBroadcast(c, 1, Intent(c, ReiseWidget::class.java).setAction(WECKER), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    fun zug(c: Context, now: Long = System.currentTimeMillis()) = prefs(c).let { Zug.naechster(it.getString("list", "[]")!!, it.getString("live", "{}")!!, now) }
    fun fahrt(c: Context, now: Long = System.currentTimeMillis()) = LiveService.prefs(c).let { Fahrt.jetzt(it.getString("list", "[]")!!, it.getString("stand", "{}")!!, now) }
    fun save(c: Context, list: String) { prefs(c).edit().putString("list", list).apply(); kick(c) }
    /** Neu ansehen (Reisen geändert, Neustart, Update der App) */
    fun kick(c: Context) { if (da(c)) c.sendBroadcast(Intent(c, ReiseWidget::class.java).setAction(WECKER)) }

    /** Nur die Angaben zum nächsten Zug behalten; ein gemeldeter Ausfall bleibt, bis «fährt doch» kommt (die Abfahrtstafel kennt keine Ausfälle). */
    @Synchronized fun merken(c: Context, key: String, neu: JSONObject) { val alt = try { JSONObject(prefs(c).getString("live", "{}")!!).optJSONObject(key) } catch (e: JSONException) { null } ?: JSONObject()
      neu.keys().forEach { alt.put(it, neu.get(it)) }; prefs(c).edit().putString("live", JSONObject().put(key, alt).toString()).apply() }
    /** Mitteilung zu einer gespeicherten Reise (Kennung «plan-7-0-cancel»): Ausfall ins Widget, alles andere holt es frisch */
    fun meldung(c: Context, d: JSONObject) { val m = Regex("plan-(\\d+)-(\\d+)-(\\w+)").matchEntire(d.optString("tag")) ?: return; val z = zug(c) ?: return
      if (z.id != m.groupValues[1].toInt() || z.i != m.groupValues[2].toInt()) return
      if (m.groupValues[3] == "cancel") merken(c, z.key, JSONObject().put("x", !d.optString("title").endsWith("fährt doch"))); kick(c) }
    private fun frage(z: Zug): JSONObject? { val t = Instant.ofEpochMilli(z.dep).atZone(Zug.ZH).format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"))
      val u = "https://transport.opendata.ch/v1/stationboard".toHttpUrl().newBuilder().addQueryParameter("id", z.st).addQueryParameter("datetime", t).addQueryParameter("limit", "20").build()
      return http.newCall(Request.Builder().url(u).header("User-Agent", Kern.AGENT).build()).execute().use { r -> if (r.isSuccessful) Zug.tafel(z, r.body?.string().orEmpty()) else null } }

    fun zeigen(c: Context) { val ids = ids(c); if (ids.isEmpty()) return; val now = System.currentTimeMillis(); val z = zug(c, now); val f = fahrt(c, now); AppWidgetManager.getInstance(c).updateAppWidget(ids, if (f != null) bild(c, f) else bild(c, z, now))
      val a = c.getSystemService(AlarmManager::class.java); val t = if (f != null) maxOf(f.bis, now) + 2_000 else listOf(Zug.wieder(z, now), Fahrt.beginn(LiveService.prefs(c).getString("list", "[]")!!, now)).filter { it > 0 }.minOrNull() ?: 0; if (t > 0) a.set(AlarmManager.RTC, t, wecker(c)) else a.cancel(wecker(c)) } // RTC: weckt das Handy nicht, holt es beim Einschalten nach

    fun bild(c: Context, f: Fahrt): RemoteViews { val v = RemoteViews(c.packageName, R.layout.widget_reise); val s = SpannableStringBuilder(f.titel); if (f.spaet > 0) farbig(c, s, " +${f.spaet}", R.color.w_warn); if (f.weg) farbig(c, s, " fällt aus", R.color.w_bad)
      v.setViewVisibility(R.id.w_tile, View.VISIBLE); v.setTextViewText(R.id.w_small, f.klein); v.setTextViewText(R.id.w_big, f.gross); v.setTextViewText(R.id.w_title, s); v.setTextViewText(R.id.w_sub, f.sub); tipp(c, v, "#/live/${f.id}"); return v }
    private fun farbig(c: Context, s: SpannableStringBuilder, x: String, f: Int) { val a = s.length; s.append(x); s.setSpan(ForegroundColorSpan(c.getColor(f)), a, s.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
    private fun tipp(c: Context, v: RemoteViews, hash: String) = v.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java).setAction("open:$hash").putExtra("hash", hash).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))

    fun bild(c: Context, z: Zug?, now: Long): RemoteViews { val v = RemoteViews(c.packageName, R.layout.widget_reise); val hash: String
      if (z == null) { v.setViewVisibility(R.id.w_tile, View.GONE); v.setTextViewText(R.id.w_title, "Keine Reise gespeichert"); v.setTextViewText(R.id.w_sub, "Tippen und Reise planen"); hash = "#/reise" }
      else { val uhr = DateTimeFormatter.ofPattern("HH:mm"); val t = Instant.ofEpochMilli(z.dep).atZone(Zug.ZH); val tag = ChronoUnit.DAYS.between(Instant.ofEpochMilli(now).atZone(Zug.ZH).toLocalDate(), t.toLocalDate())
        v.setViewVisibility(R.id.w_tile, View.VISIBLE); v.setTextViewText(R.id.w_small, if (z.pl.isEmpty()) "Zug" else if (z.plNeu) "neu Gleis" else "Gleis"); v.setTextViewText(R.id.w_big, z.pl.ifEmpty { z.line })
        val s = SpannableStringBuilder(if (tag == 0L) "" else if (tag == 1L) "Morgen " else t.format(DateTimeFormatter.ofPattern("d.M. "))).append(t.format(uhr))
        if (z.d > 0 && !z.weg) farbig(c, s, " +${z.d}", R.color.w_warn); s.append(" ${z.line}"); if (z.weg) farbig(c, s, " fällt aus", R.color.w_bad)
        v.setTextViewText(R.id.w_title, s); v.setTextViewText(R.id.w_sub, "${z.from} → ${z.to}")
        hash = if (z.weg) "#/reise/ersatz/${z.id}/${z.i}/${maxOf(now, z.dep) / Zug.MIN}" else if (z.dep - now <= 60 * Zug.MIN) "#/reise/einchecken/${z.id}/${z.i}" else "#/reise" }
      tipp(c, v, hash); return v }

    /** Android fragen, ob das Widget auf den Startbildschirm soll. false: Das Handy kann es nicht. */
    fun anbieten(c: Context): Boolean { val m = AppWidgetManager.getInstance(c) ?: return false; return m.isRequestPinAppWidgetSupported && m.requestPinAppWidget(ComponentName(c, ReiseWidget::class.java), null, null) }
  }
}
