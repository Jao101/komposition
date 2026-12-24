package io.github.jao101.komposition.beta

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge

class BetaApp : Application() {
  val http by lazy { Kern.client() }
  val kern by lazy { Kern(this, http) }
  val bilder by lazy { Bilder(http) }
  val kacheln by lazy { Kacheln(http, java.io.File(cacheDir, "karte")) }
}

class MainActivity : ComponentActivity() {
  private val app get() = application as BetaApp
  private val net = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) = app.kern.online(true)
    override fun onLost(network: Network) = app.kern.online(false)
  }
  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved); enableEdgeToEdge()
    val m = getSystemService(ConnectivityManager::class.java); if (m.activeNetwork == null) app.kern.online(false); m.registerDefaultNetworkCallback(net)
    setContent { Rahmen { App(app.kern, app.bilder, app.kacheln) } }
  }
  override fun onStart() { super.onStart(); app.kern.hidden(false) }
  override fun onStop() { app.kern.hidden(true); super.onStop() }
  override fun onDestroy() { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(net); super.onDestroy() }
}
