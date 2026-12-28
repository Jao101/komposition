package io.github.jao101.komposition

import android.app.Application
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/** Nur die Logik (kern.js in QuickJS), ohne Oberfläche */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class KernTest {
  private val ctx = ApplicationProvider.getApplicationContext<Context>()
  @Before fun log() { ShadowLog.stream = System.out }
  private suspend fun Kern.until(name: String, args: String = "{}", ok: (JSONObject) -> Boolean): JSONObject = withTimeout(20_000) { while (true) { val v = view(name, JSONObject(args)); if (v != "null" && ok(JSONObject(v))) return@withTimeout JSONObject(v); delay(50) }; @Suppress("UNREACHABLE_CODE") JSONObject() }

  @Test fun ladenUndRechnen() = runBlocking {
    val s = Server().fill(); ctx.getSharedPreferences("speicher", 0).edit().putString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s.session.toString()).commit()
    val k = Kern(ctx, s.client())
    try {
      assertEquals("Dilan", k.until("shell") { it.getString("screen") == "app" }.getString("name"))
      val f = k.until("feed") { it.getBoolean("loaded") && it.getJSONArray("cards").length() > 3 }; assertEquals(20, f.getJSONArray("cards").length()); assertTrue(f.getBoolean("more"))
      val live = JSONObject(k.view("live")); assertEquals("Rapperswil → Zürich HB", live.getJSONObject("mine").getString("route")); assertEquals(2, live.getJSONObject("mine").getInt("late")); assertEquals(1, live.getInt("n"))
      val r = JSONObject(k.view("rang", JSONObject().put("period", 0))).getJSONArray("rows"); assertEquals(3, r.length())
      assertEquals("0|UTC", Kern.zone("UTC", 0)?.replace("Z", "UTC")?.replace("UUTCUTC", "UTC")); assertNull(Kern.zone("Mond/Krater", 0)); assertEquals("60|MEZ", Kern.zone("Europe/Zurich", 0)); assertEquals("120|MESZ", Kern.zone("Europe/Zurich", 1_785_000_000_000))
      repeat(3) { k.view("feed") }; val t = System.nanoTime(); repeat(10) { k.view("feed"); k.view("live") }; println("Feed rechnen: %.1f ms".format((System.nanoTime() - t) / 10e6))
    } finally { k.close() }
  }

  /** Bildschirm wieder an: Die Live-Seite holt sofort neue Live-Daten */
  @Test fun sofortLive() = runBlocking {
    val s = Server().live(); ctx.getSharedPreferences("speicher", 0).edit().putString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s.session.toString()).commit(); val k = Kern(ctx, s.client()); fun n() = s.log.count { "live=1" in it }
    try {
      k.until("feed") { it.getBoolean("loaded") }; k.call("lvOpen", JSONObject().put("id", 9)); delay(1500); k.hidden(true); delay(4000)
      val alt = n(); k.hidden(false); delay(1500); assertTrue("holt nicht gleich neue Live-Daten", n() > alt)
    } finally { k.close() }
  }

  /** Ohne Live-Daten heisst es «laut Fahrplan» (sched), mit Live-Daten nicht mehr */
  @Test fun lautFahrplan(): Unit = runBlocking {
    val s = Server().live(); val echt = s.echt; s.echt = JSONObject(); s.find(9)!!.put("delay_min", 0); ctx.getSharedPreferences("speicher", 0).edit().putString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s.session.toString()).commit(); val k = Kern(ctx, s.client())
    try {
      k.until("feed") { it.getBoolean("loaded") }; k.call("lvOpen", JSONObject().put("id", 9)); delay(1000)
      assertEquals(true, JSONObject(k.view("fahrtlive", JSONObject().put("id", 9))).opt("sched")); s.echt = echt; k.hidden(true); delay(4000); k.hidden(false)
      k.until("fahrtlive", """{"id":9}""") { it.opt("sched") == false }; Unit
    } finally { k.close() }
  }

  /** Start mit und ohne gemerkten Kern: gleiche Daten, schneller */
  @Test fun startMerken() = runBlocking {
    val s = Server().fill(); ctx.getSharedPreferences("speicher", 0).edit().putString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s.session.toString()).commit(); val f = java.io.File(ctx.codeCacheDir, "kern.bin"); f.delete(); val zeit = ArrayList<Long>()
    repeat(5) { n -> val t = System.nanoTime(); val k = Kern(ctx, s.client()); try { k.view("shell"); zeit += (System.nanoTime() - t) / 1_000_000; assertTrue(f.exists()); if (n > 0) { val a = System.nanoTime(); k.until("feed") { it.getBoolean("loaded") }; println("Start $n Feed: ${(System.nanoTime() - a) / 1_000_000} ms") } } finally { k.close() } }
    println("Start Kern (ms, erster ohne Merken): $zeit, ${f.length() / 1024} KB")
  }
}
