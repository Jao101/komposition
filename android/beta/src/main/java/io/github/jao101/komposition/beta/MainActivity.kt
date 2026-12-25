package io.github.jao101.komposition.beta

import android.Manifest
import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.mutableStateOf
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch

class BetaApp : Application() {
  val http by lazy { Kern.client() }
  val ort by lazy { Standort(this) }
  /** Eigene Fahrten gehen an die Live-Mitteilung (LiveService, gleicher Code wie in der heutigen App) */
  val kern by lazy { Kern(this, http, ort).also { k -> MainScope().launch { k.fahrten.collect { if (it.isNotEmpty()) LiveService.save(this@BetaApp, it) } } } }
  val bilder by lazy { Bilder(http) }
  val kacheln by lazy { Kacheln(http, java.io.File(cacheDir, "karte")) }
}

class MainActivity : ComponentActivity() {
  private val app get() = application as BetaApp
  private val net = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) = app.kern.online(true)
    override fun onLost(network: Network) = app.kern.online(false)
  }
  private val ziel = mutableStateOf<String?>(null)
  // Android zeigt nur eine Frage aufs Mal: der Reihe nach
  private val fragen = ArrayDeque<Array<String>>()
  private val frage: ActivityResultLauncher<Array<String>> = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
    val p = fragen.removeFirstOrNull(); if (p == null || p[0] != NOTIFY) { app.ort.answered(); app.kern.place(app.ort.allowed) } else LiveService.kick(this)
    fragen.firstOrNull()?.let { weiter(it) } }
  private fun weiter(p: Array<String>) = frage.launch(p)
  private fun fragen(vararg p: String) { if (fragen.none { it[0] == p[0] }) { fragen.add(arrayOf(*p)); if (fragen.size == 1) weiter(fragen.first()) } }

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved); enableEdgeToEdge(); if (saved == null) ziel.value = seite(intent)?.let { live(it) }
    app.ort.ask = { fragen(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION) }
    val m = getSystemService(ConnectivityManager::class.java); if (m.activeNetwork == null) app.kern.online(false); m.registerDefaultNetworkCallback(net)
    // Mitteilungen erst fragen, wenn eine Fahrt da ist, und nur einmal
    val prefs = getSharedPreferences("app", MODE_PRIVATE)
    lifecycleScope.launch { repeatOnLifecycle(Lifecycle.State.RESUMED) { app.kern.fahrten.collect { l ->
      if (l.length > 2 && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(NOTIFY) != PackageManager.PERMISSION_GRANTED && !prefs.getBoolean("notify", false)) { prefs.edit().putBoolean("notify", true).apply(); fragen(NOTIFY) } } } }
    setContent { Rahmen { App(app.kern, app.bilder, app.kacheln, ziel = ziel) } }
  }
  override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); seite(intent)?.let { ziel.value = live(it) } }
  override fun onStart() { super.onStart(); app.kern.place(app.ort.allowed); app.kern.hidden(false); LiveService.kick(this) }
  override fun onStop() { app.kern.hidden(true); super.onStop() }
  override fun onDestroy() { app.ort.ask = null; getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(net); super.onDestroy() }

  /** Schnellzugriff «Live»: die laufende oder nächste Fahrt, sonst der Feed */
  private fun live(h: String): String { if (h != "#/live") return h; val r = Ride.current(Ride.list(LiveService.prefs(this).getString("list", "[]")), System.currentTimeMillis())
    if (r != null) return "#/live/" + r.id; android.widget.Toast.makeText(this, "Gerade keine Fahrt", android.widget.Toast.LENGTH_SHORT).show(); return "#/" }

  companion object {
    private const val NOTIFY = "android.permission.POST_NOTIFICATIONS"
    /** Seite aus einer Mitteilung («#/live/7/conn») */
    fun seite(i: Intent?): String? = i?.getStringExtra("hash")?.takeIf { it.startsWith("#/") && it.length < 200 }
  }
}
