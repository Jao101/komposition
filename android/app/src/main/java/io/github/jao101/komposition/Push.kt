package io.github.jao101.komposition

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.graphics.ColorUtils
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.UnifiedPush
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

/** Web Push direkt über die Google-Dienste, wie Chrome (UnifiedPush, Apache-2.0): gleiche Adresse und Verschlüsselung, darum kein Firebase-Projekt. Wer was bekommt, regelt kern/mitteilungen.js. */
object Push {
  fun start(c: Context, kern: Kern, scope: CoroutineScope) = scope.launch { kern.push.collect { a -> try {
    if (a == "aus") UnifiedPush.unregister(c) else { UnifiedPush.saveDistributor(c, c.packageName); UnifiedPush.register(c, vapid = a.removePrefix("ein:")) }
  } catch (e: UnifiedPush.VapidNotValidException) { Log.e("Push", "Schlüssel vom Server", e) } } }
}

class PushDienst : PushService() {
  private val kern get() = (application as KompositionApp).kern
  override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) { val k = endpoint.pubKeySet ?: return; kern.send("pushSave", JSONObject().put("endpoint", endpoint.url).put("p256dh", k.pubKey).put("auth", k.auth)) }
  override fun onMessage(message: PushMessage, instance: String) { if (message.decrypted) try { JSONObject(message.content.decodeToString()).let { Mitteilung.zeigen(this, it); it.optJSONObject("fahrt")?.let { f -> LiveService.add(this, f) }; ReiseWidget.meldung(this, it) } } catch (e: JSONException) { Log.w("Push", "Mitteilung", e) } }
  override fun onRegistrationFailed(reason: FailedReason, instance: String) = kern.send("pushFail", JSONObject().put("google", reason == FailedReason.ACTION_REQUIRED))
  override fun onUnregistered(instance: String) {}
}

/** Zeigt, was der Server schickt: { title, body, url, tag, av, tile, acts }, Aussehen wie js/noti.js */
object Mitteilung {
  private const val NACHT = 0xFF2B3C60.toInt()
  private val TON = mapOf("warn" to 0xFF8F4A0C, "bad" to 0xFFA92638, "ok" to 0xFF1F7A4D, "s" to 0xFF2F7A69, "re" to 0xFF8A4A63, "ir" to 0xFF5C4F92, "bus" to 0xFF8F5723)
  fun zeigen(c: Context, d: JSONObject) {
    val m = NotificationManagerCompat.from(c); if (!m.areNotificationsEnabled()) return
    val av = d.optString("av").trim(); val kanal = if (av.isNotEmpty()) "kollegen" else "stoerung"; val nm = c.getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel("kollegen", "Kollegen", NotificationManager.IMPORTANCE_DEFAULT)); nm.createNotificationChannel(NotificationChannel("stoerung", "Störungen", NotificationManager.IMPORTANCE_DEFAULT))
    val text = d.optString("body"); val url = d.optString("url"); val tile = d.optJSONArray("tile")
    val b = NotificationCompat.Builder(c, kanal).setSmallIcon(R.drawable.ic_stat).setColor(NACHT).setContentTitle(d.optString("title").ifEmpty { "Komposition" }).setContentText(text.replace("\n", " · ")).setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setAutoCancel(true).setContentIntent(oeffnen(c, url))
    if (av.isNotEmpty()) b.setLargeIcon(kachel(c, "", av.take(1).uppercase(), hue(av))) else if (tile != null) b.setLargeIcon(kachel(c, tile.optString(0), tile.optString(1), TON[tile.optString(2)]?.toInt() ?: NACHT))
    val acts = d.optJSONArray("acts") ?: JSONArray(); for (i in 0 until minOf(2, acts.length())) acts.optJSONArray(i)?.let { b.addAction(0, it.optString(0), oeffnen(c, it.optString(1))) }
    nm.notify(d.optString("tag").ifEmpty { null }, 3, b.build())
  }
  private fun oeffnen(c: Context, url: String): PendingIntent { val h = if ('#' in url) "#" + url.substringAfter('#') else "#/"
    return PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java).setAction("open:$h").putExtra("hash", h).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
  /** Farbe des Mitglieds wie avatar() in js/ui.js */
  private fun hue(s: String): Int { var h = 0; s.codePoints().forEach { h = (h * 31 + it) % 360 }; return ColorUtils.HSLToColor(floatArrayOf(h.toFloat(), .28f, .42f)) }
  private fun kachel(c: Context, klein: String, gross: String, farbe: Int): Bitmap { val b = Bitmap.createBitmap(192, 192, Bitmap.Config.ARGB_8888); val g = Canvas(b); g.drawColor(farbe)
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textAlign = Paint.Align.CENTER; typeface = c.resources.getFont(R.font.onest) }
    fun t(s: String, y: Float, size: Float, w: Int) { p.fontVariationSettings = "'wght' $w"; p.textSize = size; while (p.measureText(s) > 160 && p.textSize > 24) p.textSize -= 2; g.drawText(s, 96f, y - (p.ascent() + p.descent()) / 2, p) }
    if (klein.isNotEmpty()) { t(klein, 50f, 34f, 500); t(gross, 122f, 92f, 700) } else t(gross, 96f, 108f, 700); return b }
}
