package io.github.jao101.komposition.beta

import android.Manifest
import android.app.Application
import android.location.Location
import android.location.LocationManager
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/** Standort: Recht, letzte Position, Zeitlimit, laufend und Ende */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class StandortTest {
  private val app = ApplicationProvider.getApplicationContext<Application>(); private val lm = app.getSystemService(LocationManager::class.java); private val sh = shadowOf(lm)
  private val ort = Standort(app); private val got = ArrayList<JSONObject>()
  private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
  private fun start(id: Int = 1, watch: Boolean = false, maxAge: Long = 0) { ort.start(id, watch, 10_000, maxAge) { got.add(it) }; idle() }
  private fun may() = shadowOf(app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
  private fun only(p: String?) = listOf(LocationManager.FUSED_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER).forEach { sh.setProviderEnabled(it, it == p) }
  private fun at(la: Double, old: Long = 0) = Location(LocationManager.GPS_PROVIDER).apply { latitude = la; longitude = 8.8; accuracy = 5f; time = System.currentTimeMillis() - old; elapsedRealtimeNanos = android.os.SystemClock.elapsedRealtimeNanos() }

  @Test fun abgelehnt() { var n = 0; ort.ask = { n++ }; only(LocationManager.GPS_PROVIDER); start(1); start(2); assertEquals(1, n); assertTrue(got.isEmpty()); ort.answered(); idle(); assertEquals(listOf(1, 1), got.map { it.getInt("code") }) }
  @Test fun erlaubt() { ort.ask = { may() }; only(LocationManager.GPS_PROVIDER); start(); ort.answered(); idle(); sh.simulateLocation(at(47.2)); idle(); assertEquals(47.2, got.single().getJSONObject("coords").getDouble("latitude"), 1e-9); sh.simulateLocation(at(47.3)); idle(20_000); assertEquals(1, got.size) }
  @Test fun ausgeschaltet() { may(); only(null); start(); assertEquals(2, got.single().getInt("code")) }
  @Test fun zuLange() { may(); only(LocationManager.GPS_PROVIDER); start(); idle(9_000); assertTrue(got.isEmpty()); idle(2_000); assertEquals(3, got.single().getInt("code")) }
  @Test fun letztePosition() { may(); only(LocationManager.GPS_PROVIDER); sh.setLastKnownLocation(LocationManager.GPS_PROVIDER, at(47.5, 30_000)); start(maxAge = 10_000); assertTrue(got.isEmpty()); start(2, maxAge = 60_000); assertEquals(1, got.size) }
  @Test fun laufend() { may(); only(LocationManager.GPS_PROVIDER); start(watch = true); sh.simulateLocation(at(47.1)); idle(1_100); sh.simulateLocation(at(47.2)); idle(); val n = got.size; assertTrue(n >= 1); ort.stop(1); idle(); sh.simulateLocation(at(47.3)); idle(20_000); assertEquals(n, got.size) }
}
