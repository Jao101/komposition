package io.github.jao101.komposition

import android.content.Context
import android.content.Intent
import android.os.Build
import java.io.File
import java.io.IOException

/** Stürzt die App ab, merkt sie sich die Stelle und fragt beim nächsten Start, ob man den Bericht teilen will. Von selbst wird nichts verschickt. */
object Absturz {
  private fun datei(c: Context) = File(c.filesDir, "absturz.txt")
  fun merken(c: Context) { val vorher = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { t, e -> try { datei(c).writeText(text(c, e)) } catch (_: Throwable) { }; vorher?.uncaughtException(t, e) } }
  internal fun text(c: Context, e: Throwable): String { val s = StringBuilder("Komposition ${BuildInfo.version(c)}, Android ${Build.VERSION.RELEASE}, ${Build.MANUFACTURER} ${Build.MODEL}\n"); var x: Throwable? = e; var n = 0
    while (x != null && n++ < 4) { s.append(if (n > 1) "Ursache: " else "").append(x.javaClass.name).append(": ").append((x.message ?: "").take(120)).append('\n'); x.stackTrace.take(18).forEach { s.append("  ").append(it).append('\n') }; x = x.cause }
    return s.toString().take(6000) }
  /** Bericht vom letzten Absturz, nur einmal */
  fun holen(c: Context): String? { val f = datei(c); if (!f.exists()) return null; return try { f.readText() } catch (e: IOException) { null } finally { f.delete() } }
  fun teilen(c: Context, t: String) = c.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, "Komposition: Fehlerbericht").putExtra(Intent.EXTRA_TEXT, t), "Fehlerbericht teilen"))
}
