package io.github.jao101.komposition

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import org.json.JSONObject

/** Position wie navigator.geolocation: Antwort { coords, timestamp } oder { code } (1 = nicht erlaubt, 2 = kein Standort, 3 = zu lange) */
interface Ort { fun start(id: Int, watch: Boolean, timeout: Long, maxAge: Long, answer: (JSONObject) -> Unit); fun stop(id: Int) }

/** Standort des Handys ohne Google-Dienste. Das Recht wird erst beim ersten Gebrauch abgefragt (ask, danach answered). */
class Standort(private val ctx: Context) : Ort {
  /** Fragt nach dem Recht, solange die App offen ist (sonst null) */
  var ask: (() -> Unit)? = null
  private val m = ctx.getSystemService(LocationManager::class.java); private val h = Handler(Looper.getMainLooper())
  private val on = HashMap<Int, () -> Unit>(); private val wait = LinkedHashMap<Int, () -> Unit>()
  private fun may(p: String) = ctx.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
  val allowed get() = may(Manifest.permission.ACCESS_FINE_LOCATION) || may(Manifest.permission.ACCESS_COARSE_LOCATION)

  override fun start(id: Int, watch: Boolean, timeout: Long, maxAge: Long, answer: (JSONObject) -> Unit) { h.post {
    val go = { if (allowed) run(id, watch, timeout, maxAge, answer) else answer(code(1)) }; val f = ask
    if (allowed || f == null) go() else { val first = wait.isEmpty(); wait[id] = go; if (first) f() }
  } }
  override fun stop(id: Int) { h.post { wait.remove(id); on.remove(id)?.invoke() } }
  /** Person hat auf die Frage geantwortet */
  fun answered() { h.post { val l = wait.values.toList(); wait.clear(); l.forEach { it() } } }

  private fun code(c: Int) = JSONObject().put("code", c)
  private fun json(l: Location) = JSONObject().put("coords", JSONObject().put("latitude", l.latitude).put("longitude", l.longitude).put("accuracy", l.accuracy.toDouble()).put("speed", if (l.hasSpeed()) l.speed.toDouble() else JSONObject.NULL)).put("timestamp", l.time)
  private fun run(id: Int, watch: Boolean, timeout: Long, maxAge: Long, answer: (JSONObject) -> Unit) {
    val all = listOfNotNull(if (Build.VERSION.SDK_INT >= 31) LocationManager.FUSED_PROVIDER else null, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER).filter { try { m.isProviderEnabled(it) } catch (e: IllegalArgumentException) { false } }
    if (all.isEmpty()) return answer(code(2))
    if (!watch && maxAge > 0) all.mapNotNull { try { m.getLastKnownLocation(it) } catch (e: SecurityException) { null } }.maxByOrNull { it.time }?.let { if (System.currentTimeMillis() - it.time <= maxAge) return answer(json(it)) }
    val late = Runnable { on.remove(id)?.invoke(); answer(code(3)) }
    val hear = object : LocationListener {
      override fun onLocationChanged(l: Location) { if (id !in on) return; if (!watch) on.remove(id)?.invoke(); answer(json(l)) }
      override fun onProviderDisabled(provider: String) {}
      override fun onProviderEnabled(provider: String) {}
      @Deprecated("alte Handys") override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
    }
    on[id] = { m.removeUpdates(hear); h.removeCallbacks(late) }
    // laufend: nur eine Quelle, sonst springt die Position; einmal: was zuerst kommt
    val takt = if (watch) maxOf(1000L, maxAge) else 1000L // laufend nur so oft, wie es gebraucht wird
    var n = 0; for (p in all) { try { m.requestLocationUpdates(p, takt, 0f, hear, Looper.getMainLooper()); n++; if (watch) break } catch (e: SecurityException) { /* nur ungefährer Standort erlaubt */ } }
    if (n == 0) { on.remove(id)?.invoke(); return answer(code(2)) }
    if (!watch && timeout > 0) h.postDelayed(late, timeout)
  }
}
