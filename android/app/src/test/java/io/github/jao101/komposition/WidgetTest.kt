package io.github.jao101.komposition

import android.app.AlarmManager
import android.app.Application
import android.appwidget.AppWidgetManager
import android.graphics.Bitmap
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Widget «Nächste Reise»: welcher Zug, was steht da, wohin führt der Tipp */
@RunWith(RobolectricTestRunner::class) @GraphicsMode(GraphicsMode.Mode.NATIVE) @Config(sdk = [34])
class WidgetTest {
  private val app: Application = RuntimeEnvironment.getApplication(); private val now = System.currentTimeMillis() / Zug.MIN * Zug.MIN
  private fun zug(id: Int, i: Int, min: Int, pl: String = "3") = JSONObject().put("id", id).put("i", i).put("dep", now + min * Zug.MIN).put("arr", now + (min + 30) * Zug.MIN).put("from", "Rapperswil SG").put("st", "").put("to", "Zürich HB").put("line", "S 7").put("nr", "018766").put("pl", pl)
  private fun list(vararg z: JSONObject) = JSONArray(z.toList()).toString()
  private fun bild(z: Zug?, name: String): Pair<String, String> { val v = ReiseWidget.bild(app, z, now).apply(app, FrameLayout(app)); val d = app.resources.displayMetrics.density
    v.measure(View.MeasureSpec.makeMeasureSpec((320 * d).toInt(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((76 * d).toInt(), View.MeasureSpec.EXACTLY)); v.layout(0, 0, v.measuredWidth, v.measuredHeight)
    System.getProperty("bilder", "").let { if (it!!.isNotEmpty()) { File(it).mkdirs(); val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(android.graphics.Canvas(b)); File(it, "wi-$name.png").outputStream().use { o -> b.compress(Bitmap.CompressFormat.PNG, 100, o) } } }
    v.performClick(); return "${v.findViewById<TextView>(R.id.w_title).text}|${v.findViewById<TextView>(R.id.w_sub).text}|${v.findViewById<TextView>(R.id.w_small).text} ${v.findViewById<TextView>(R.id.w_big).text}" to (shadowOf(app).nextStartedActivity?.getStringExtra("hash") ?: "") }

  @Test fun welcherZug() { val l = list(zug(7, 1, 50), zug(7, 0, 10), zug(8, 0, -20))
    assertEquals(0, Zug.naechster(l, "{}", now)!!.i); assertEquals("nach der Abfahrt der Anschluss", 1, Zug.naechster(l, "{}", now + 16 * Zug.MIN)!!.i); assertNull(Zug.naechster(l, "{}", now + 90 * Zug.MIN)); assertNull(Zug.naechster("kaputt", "{}", now))
    val z = Zug(zug(7, 0, 10)); assertEquals("verspätet: bleibt länger", 0, Zug.naechster(l, JSONObject().put(z.key, JSONObject().put("d", 10)).toString(), now + 16 * Zug.MIN)!!.i) }
  @Test fun tafel() { val z = Zug(zug(7, 0, 10)); fun t(nr: String, dep: Long) = JSONObject().put("stationboard", JSONArray().put(JSONObject().put("name", nr).put("stop", JSONObject().put("departureTimestamp", dep / 1000).put("delay", 4).put("platform", "3").put("prognosis", JSONObject().put("platform", "5"))))).toString()
    assertEquals(4, Zug.tafel(z, t("018766", z.dep))!!.getInt("d")); assertEquals("5", Zug.tafel(z, t("018766", z.dep))!!.getString("pl")); assertNull("andere Zugnummer", Zug.tafel(z, t("018768", z.dep))); assertNull("andere Abfahrt", Zug.tafel(z, t("018766", z.dep + 30 * Zug.MIN))); assertNull(Zug.tafel(z, "<html>")) }
  @Test fun wannWieder() { assertEquals(0, Zug.wieder(null, now)); assertEquals(now + 5 * Zug.MIN, Zug.wieder(Zug(zug(7, 0, 60)), now)); val t = Zug.wieder(Zug(zug(7, 0, 300)), now); assertTrue(t > now && t <= now + 210 * Zug.MIN) }
  @Test fun aussehen() {
    val (a, h) = bild(Zug(zug(7, 0, 30)), "gleis"); assertTrue(a, a.contains(" S 7|Rapperswil SG → Zürich HB|Gleis 3")); assertEquals("#/reise/einchecken/7/0", h)
    val (b, _) = bild(Zug(zug(7, 0, 30), JSONObject().put("d", 4).put("pl", "5")), "spaet"); assertTrue(b, b.contains(" +4 S 7") && b.endsWith("neu Gleis 5"))
    val (x, g) = bild(Zug(zug(7, 0, 30), JSONObject().put("x", true)), "ausfall"); assertTrue(x, x.contains("S 7 fällt aus")); assertTrue(g, g.startsWith("#/reise/ersatz/7/0/"))
    val (f, r) = bild(Zug(zug(7, 0, 60 * 24 * 3, "")), "spaeter"); assertTrue(f, f.endsWith("Zug S 7")); assertEquals("#/reise", r)
    assertTrue(bild(null, "leer").first.startsWith("Keine Reise gespeichert")) }
  @Test @Config(qualifiers = "night") fun dunkel() { bild(Zug(zug(7, 0, 30), JSONObject().put("d", 4)), "dunkel") }
  @Test fun ausfallAusMitteilung() { val m = shadowOf(AppWidgetManager.getInstance(app)); val id = m.createWidget(ReiseWidget::class.java, R.layout.widget_reise); val zustellen = { shadowOf(app).broadcastIntents.last().let { assertEquals(ReiseWidget::class.java.name, it.component!!.className); ReiseWidget().onReceive(app, it) } } // Robolectric stellt gezielte Nachrichten nicht selbst zu
    ReiseWidget.save(app, list(zug(7, 0, 30))); zustellen()
    val text = { m.getViewFor(id).findViewById<TextView>(R.id.w_title).text.toString() }; assertTrue(text(), text().endsWith("S 7")); assertNotNull(shadowOf(app.getSystemService(AlarmManager::class.java)).nextScheduledAlarm)
    fun meldung(tag: String, t: String) { ReiseWidget.meldung(app, JSONObject().put("tag", tag).put("title", t)); zustellen() }
    meldung("plan-9-0-cancel", "S7 fällt aus"); assertFalse("andere Reise", text().contains("aus")); meldung("plan-7-0-cancel", "S7 fällt aus"); assertTrue(text(), text().endsWith("fällt aus")); meldung("plan-7-0-cancel", "S7 fährt doch"); assertFalse(text().contains("aus")) }

  private fun fahrt(ab: Int, an: Int, d: Int = 0) = JSONArray().put(JSONObject().put("id", 5).put("l", "S7").put("a", "Rapperswil SG").put("b", "Zürich HB").put("dep", now + ab * Zug.MIN).put("arr", now + an * Zug.MIN).put("d", d).put("k", "").put("s", JSONArray().put(JSONObject()).put(JSONObject().put("n", "Meilen").put("t", now + (ab + an) / 2 * Zug.MIN)).put(JSONObject()))).toString()
  private fun text(f: Fahrt, name: String): String { val v = ReiseWidget.bild(app, f).apply(app, FrameLayout(app)); val d = app.resources.displayMetrics.density; v.measure(View.MeasureSpec.makeMeasureSpec((320 * d).toInt(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((76 * d).toInt(), View.MeasureSpec.EXACTLY)); v.layout(0, 0, v.measuredWidth, v.measuredHeight)
    System.getProperty("bilder", "").let { if (it!!.isNotEmpty()) { File(it).mkdirs(); val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(android.graphics.Canvas(b)); File(it, "wi-$name.png").outputStream().use { o -> b.compress(Bitmap.CompressFormat.PNG, 100, o) } } }
    v.performClick(); assertEquals("#/live/5", shadowOf(app).nextStartedActivity.getStringExtra("hash")); return "${v.findViewById<TextView>(R.id.w_title).text}|${v.findViewById<TextView>(R.id.w_sub).text}|${v.findViewById<TextView>(R.id.w_small).text}" }
  @Test fun waehrendDerFahrt() { val l = fahrt(-10, 20)
    assertTrue(text(Fahrt.jetzt(l, "{}", now)!!, "fahrt").startsWith("Bis Zürich HB|Nächster Halt Meilen, ")); assertEquals("Bis Zürich HB|Nächster Halt|Ankunft", text(Fahrt.jetzt(l, "{}", now + 6 * Zug.MIN)!!, "fahrt-ziel"))
    assertTrue(text(Fahrt.jetzt(fahrt(-10, 20, 4), "{}", now)!!, "fahrt-spaet").startsWith("Bis Zürich HB +4|")); assertTrue(text(Fahrt.jetzt(fahrt(10, 40), "{}", now)!!, "fahrt-vorher").endsWith(" S7|Rapperswil SG → Zürich HB|Zug"))
    assertNull("noch zu früh", Fahrt.jetzt(fahrt(60, 90), "{}", now)); assertNull("angekommen", Fahrt.jetzt(l, "{}", now + 20 * Zug.MIN)); assertNull(Fahrt.jetzt("[]", "{}", now)); assertEquals(now + 30 * Zug.MIN, Fahrt.beginn(fahrt(60, 90), now)) }
  @Test fun fahrtEchtzeit() { fun h(n: String, ab: Int, an: Int, spaet: Int, q: String) = JSONObject().put("n", n).put("q", q).also { if (an != 0) it.put("ap", now + an * Zug.MIN).put("ae", now + (an + spaet) * Zug.MIN); if (ab != 0) it.put("dp", now + ab * Zug.MIN).put("de", now + (ab + spaet) * Zug.MIN) }
    val v = JSONObject().put("s", JSONArray().put(h("Rapperswil SG", -10, 0, 0, "3")).put(h("Zürich HB", 0, 20, 3, "41"))); val stand = JSONObject().put("id", 5).put("v", v).toString()
    assertEquals("Bis Zürich HB +3|Nächster Halt, Gleis 41|Ankunft", text(Fahrt.jetzt(fahrt(-10, 20), stand, now)!!, "fahrt-gleis")); assertEquals("Stand einer anderen Fahrt zählt nicht", 0, Fahrt.jetzt(fahrt(-10, 20), stand.replace("\"id\":5", "\"id\":6"), now)!!.spaet)
    v.put("x", true); assertTrue(text(Fahrt.jetzt(fahrt(5, 20), JSONObject().put("id", 5).put("v", v.put("s", JSONArray().put(h("Rapperswil SG", 5, 0, 0, "3")).put(h("Zürich HB", 0, 20, 0, "")))).toString(), now)!!, "fahrt-aus").startsWith("S7 fällt aus|")) }
  @Test fun fahrtVorReise() { val m = shadowOf(AppWidgetManager.getInstance(app)); val id = m.createWidget(ReiseWidget::class.java, R.layout.widget_reise); LiveService.prefs(app).edit().putString("list", fahrt(-10, 20)).commit(); ReiseWidget.save(app, list(zug(7, 1, 25))); ReiseWidget.zeigen(app)
    val text = { m.getViewFor(id).findViewById<TextView>(R.id.w_title).text.toString() }; assertEquals("Bis Zürich HB", text()); LiveService.prefs(app).edit().putString("list", "[]").commit(); ReiseWidget.zeigen(app); assertTrue(text(), text().endsWith("S 7")) }
}
