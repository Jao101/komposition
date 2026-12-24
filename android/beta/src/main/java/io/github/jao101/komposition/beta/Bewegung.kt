package io.github.jao101.komposition.beta

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.Looper

/** Beschleunigung mit Schwerkraft für die Laufruhe, etwa 60-mal pro Sekunde, gesammelt alle 250 ms: [[x, y, z, ms], …] */
class Bewegung(ctx: Context, private val send: (String) -> Unit) : SensorEventListener {
  private val m = ctx.getSystemService(SensorManager::class.java); private val h = Handler(Looper.getMainLooper()); private val b = StringBuilder(); private var first = 0L
  fun on(on: Boolean) { h.post { m.unregisterListener(this); b.clear(); if (on) m.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { m.registerListener(this, it, 16_667, h) } } }
  override fun onSensorChanged(e: SensorEvent) {
    val t = e.timestamp / 1_000_000; if (b.isEmpty()) first = t
    b.append(if (b.isEmpty()) "[" else ",").append("[${e.values[0]},${e.values[1]},${e.values[2]},${e.timestamp / 1e6}]")
    if (t - first >= 250) { send(b.append("]").toString()); b.clear() }
  }
  override fun onAccuracyChanged(s: Sensor?, a: Int) {}
}
