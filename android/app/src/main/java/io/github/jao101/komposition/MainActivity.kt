package io.github.jao101.komposition

import android.Manifest
import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.core.app.NotificationManagerCompat
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class KompositionApp : Application() {
  val http by lazy { Kern.client() }
  val ort by lazy { Standort(this) }
  /** Eigene Fahrten gehen an die Live-Mitteilung */
  val kern by lazy { Kern(this, http, ort) { Uebernahme.wennNoetig(this) }.also { k -> MainScope().launch { k.fahrten.collect { if (it.isNotEmpty()) { LiveService.save(this@KompositionApp, it); ReiseWidget.kick(this@KompositionApp) } } }; MainScope().launch { k.reisen.collect { if (it.isNotEmpty()) ReiseWidget.save(this@KompositionApp, it) } }; Push.start(this, k, MainScope()) } }
  override fun onCreate() { super.onCreate(); Absturz.merken(this); kotlin.concurrent.thread { Updater.clean(this) } }
  val neu by lazy { Neu(this, http) }
  val bilder by lazy { Bilder(http.newBuilder().cache(okhttp3.Cache(java.io.File(cacheDir, "bilder"), 40L shl 20)).build()) }
  val kacheln by lazy { Kacheln(http, java.io.File(cacheDir, "karte")) }
}

class MainActivity : ComponentActivity() {
  private val app get() = application as KompositionApp
  private val net = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) = app.kern.online(true)
    override fun onLost(network: Network) = app.kern.online(false)
  }
  private val ziel = mutableStateOf<String?>(null)
  // Android zeigt nur eine Frage aufs Mal: der Reihe nach
  private val fragen = ArrayDeque<Array<String>>()
  private val frage: ActivityResultLauncher<Array<String>> = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
    val p = fragen.removeFirstOrNull(); if (p == null || p[0] != NOTIFY) { app.ort.answered(); app.kern.place(app.ort.allowed) } else beantwortet()
    fragen.firstOrNull()?.let { weiter(it) } }
  // Mitteilungen: Wann gefragt wird, regelt kern/mitteilungen.js
  private val merk get() = getSharedPreferences("app", MODE_PRIVATE)
  private var nochmals = false; private var begruenden = false
  private fun darf() = NotificationManagerCompat.from(this).areNotificationsEnabled()
  private fun stand() = org.json.JSONObject().put("ok", darf()).put("asked", Build.VERSION.SDK_INT < 33 || merk.getBoolean("notify", false))
  private fun erlauben(noch: Boolean) { nochmals = noch; if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(NOTIFY) == PackageManager.PERMISSION_GRANTED) { if (noch) einstellungen(); return }
    begruenden = shouldShowRequestPermissionRationale(NOTIFY); merk.edit().putBoolean("notify", true).apply(); fragen(NOTIFY) }
  /** Fragt Android nicht mehr selbst (zweimal abgelehnt), geht es nur noch in den Handy-Einstellungen */
  private fun beantwortet() { LiveService.kick(this); app.kern.send("notePerm", stand()); if (nochmals && !darf() && !begruenden && !shouldShowRequestPermissionRationale(NOTIFY)) einstellungen(); nochmals = false }
  private fun einstellungen() = startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName))
  private fun weiter(p: Array<String>) = frage.launch(p)
  private fun fragen(vararg p: String) { if (fragen.none { it[0] == p[0] }) { fragen.add(arrayOf(*p)); if (fragen.size == 1) weiter(fragen.first()) } }

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved); enableEdgeToEdge(); if (saved == null) oeffnen(intent)
    app.ort.ask = { fragen(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION) }
    val m = getSystemService(ConnectivityManager::class.java); if (m.activeNetwork == null) app.kern.online(false); m.registerDefaultNetworkCallback(net)
    lifecycleScope.launch { repeatOnLifecycle(Lifecycle.State.RESUMED) { app.kern.erlaubnis.collect { erlauben(it == "nochmals") } } }
    setContent { Rahmen { CompositionLocalProvider(LocalNeu provides app.neu) { App(app.kern, app.bilder, app.kacheln, ziel = ziel) } } }
    lifecycleScope.launch { repeatOnLifecycle(Lifecycle.State.RESUMED) { delay(1500); app.neu.pruefen { app.kern.toasts.tryEmit(it) } } }
    lifecycleScope.launch { repeatOnLifecycle(Lifecycle.State.RESUMED) { app.kern.send("notePerm", stand()) } }
  }
  override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); oeffnen(intent) }
  override fun onStart() { super.onStart(); app.kern.place(app.ort.allowed); app.kern.hidden(false); LiveService.kick(this) }
  override fun onResume() { super.onResume(); Updater.resume(this) }
  override fun onPause() { super.onPause(); Updater.pause() }
  override fun onStop() { app.kern.hidden(true); super.onStop() }
  override fun onDestroy() { app.ort.ask = null; getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(net); super.onDestroy() }

  /** Schnellzugriff, Mitteilung oder Link zur Website */
  private fun oeffnen(i: Intent) {
    // Rückkehr von der Träwelling-Anmeldung im Browser: gehört der Website, nicht der App
    i.data?.let { if (zurueck(it)) { try { startActivity(imBrowser(it)) } catch (e: android.content.ActivityNotFoundException) { } ; return } }
    seite(i)?.let { ziel.value = live(it) }; i.data?.toString()?.takeIf { it.startsWith(WEB) }?.let { app.kern.send("link", org.json.JSONObject().put("url", it)) } }
  /** Schnellzugriff «Live»: die laufende oder nächste Fahrt, sonst der Feed */
  private fun live(h: String): String { if (h != "#/live") return h; val r = Ride.current(Ride.list(LiveService.prefs(this).getString("list", "[]")), System.currentTimeMillis())
    if (r != null) return "#/live/" + r.id; android.widget.Toast.makeText(this, "Gerade keine Fahrt", android.widget.Toast.LENGTH_SHORT).show(); return "#/" }

  companion object {
    private const val NOTIFY = "android.permission.POST_NOTIFICATIONS"
    /** Seite aus einer Mitteilung oder einem Link («#/live/7/conn») */
    fun seite(i: Intent?): String? = (i?.getStringExtra("hash") ?: i?.data?.toString()?.takeIf { it.startsWith(WEB) }?.substringAfter("#", "")?.let { "#$it" })?.takeIf { it.startsWith("#/") && it.length < 400 }
  }
}
