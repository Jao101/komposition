package io.github.jao101.komposition.beta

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
}
