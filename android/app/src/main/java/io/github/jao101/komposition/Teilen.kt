package io.github.jao101.komposition

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Fahrt als Bild, 1080 × 1350, gleiche Gestaltung wie tripImage in js/views/tripshare.js */
fun fahrtBild(ctx: Context, d: JSONObject): Bitmap {
  val b = Bitmap.createBitmap(1080, 1350, Bitmap.Config.ARGB_8888); val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG); val font = ctx.resources.getFont(R.font.onest)
  fun white(a: Double) = android.graphics.Color.argb((a * 255).toInt(), 255, 255, 255)
  fun pen(size: Int, weight: Int, color: Int) { p.style = Paint.Style.FILL; p.typeface = font; p.textSize = size.toFloat(); p.fontVariationSettings = null; p.fontVariationSettings = "'wght' $weight"; p.color = color }
  fun fit(t: String, size: Int, y: Float, weight: Int, color: Int) { var z = size; var s = t; pen(z, weight, color); while (z > 34 && p.measureText(s) > 920) { z -= 4; p.textSize = z.toFloat() }; if (p.measureText(s) > 920) { while (s.length > 3 && p.measureText("$s…") > 920) s = s.dropLast(1); s += "…" }; c.drawText(s, 80f, y, p) }
  c.drawColor(0xFF2B3C60.toInt()); pen(36, 600, white(.7)); c.drawText(d.getString("head"), 80f, 120f, p); var y = 200f
  val line = d.getString("line"); if (line.isNotEmpty()) { pen(44, 800, android.graphics.Color.WHITE); val w = p.measureText(line) + 44; c.drawRoundRect(80f, y - 48, 80 + w, y + 18, 14f, 14f, p); p.color = 0xFF10213F.toInt(); c.drawText(line, 102f, y, p); y += 112 }
  fit(d.getString("from"), 84, y, 800, android.graphics.Color.WHITE); y += 80
  p.color = white(.6); p.style = Paint.Style.STROKE; p.strokeWidth = 5f; p.strokeCap = Paint.Cap.ROUND; c.drawPath(Path().apply { moveTo(106f, y - 38); lineTo(106f, y); moveTo(91f, y - 15); lineTo(106f, y); lineTo(121f, y - 15) }, p); y += 86
  fit(d.getString("to"), 84, y, 800, android.graphics.Color.WHITE)
  val pts = d.getJSONArray("pts"); val top = d.getDouble("top").toFloat()
  if (pts.length() > 1) { p.style = Paint.Style.FILL; p.color = white(.06); c.drawRoundRect(80f, top, 1000f, 930f, 28f, 28f, p)
    fun at(i: Int) = pts.getJSONArray(i).let { it.getDouble(0).toFloat() to it.getDouble(1).toFloat() }
    val path = Path().apply { for (i in 0 until pts.length()) at(i).let { (a, b) -> if (i == 0) moveTo(a, b) else lineTo(a, b) } }
    p.style = Paint.Style.STROKE; p.strokeJoin = Paint.Join.ROUND; for ((w, col) in listOf(22f to 0x40DFE7FB, 9f to 0xFFDFE7FB.toInt())) { p.strokeWidth = w; p.color = col; c.drawPath(path, p) }
    p.style = Paint.Style.FILL; for (i in listOf(0, pts.length() - 1)) at(i).let { (a, b) -> p.color = android.graphics.Color.WHITE; c.drawCircle(a, b, 16f, p); p.color = 0xFF2B3C60.toInt(); c.drawCircle(a, b, 7f, p) } }
  var x = 80f; d.getJSONArray("stats").each { s -> pen(32, 500, white(.6)); c.drawText(s.getString("k"), x, 1080f, p); pen(48, 700, android.graphics.Color.WHITE); c.drawText(s.getString("v"), x, 1138f, p); x += maxOf(260f, p.measureText(s.getString("v")) + 60) }
  d.getString("veh").let { if (it.isNotEmpty()) fit(it, 40, 1210f, 600, white(.85)) }; pen(36, 700, white(.7)); c.drawText("Komposition", 80f, 1290f, p); return b
}

/** «Schweiz freifahren» als Bild, gleiche Gestaltung wie shareNet in js/views/tripshare.js */
fun netzBild(ctx: Context, d: JSONObject): Bitmap {
  val b = Bitmap.createBitmap(1080, 1350, Bitmap.Config.ARGB_8888); val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG); val font = ctx.resources.getFont(R.font.onest); val weiss = android.graphics.Color.WHITE
  fun white(a: Double) = android.graphics.Color.argb((a * 255).toInt(), 255, 255, 255)
  fun text(t: String, x: Float, y: Float, size: Int, weight: Int, color: Int) { p.style = Paint.Style.FILL; p.typeface = font; p.fontVariationSettings = null; p.fontVariationSettings = "'wght' $weight"; p.color = color; var z = size; p.textSize = z.toFloat(); while (z > 34 && p.measureText(t) > 1000 - x) { z -= 4; p.textSize = z.toFloat() }; c.drawText(t, x, y, p) }
  c.drawColor(0xFF2B3C60.toInt()); text(d.getString("head"), 80f, 120f, 40, 600, white(.75)); text(d.getString("pct"), 80f, 290f, 170, 800, weiss); text(d.getString("text"), 80f, 360f, 48, 600, 0xFFDFE7FB.toInt())
  val open = Path(); val done = Path(); d.getJSONArray("lines").each { l -> val q = if (l.getBoolean("done")) done else open; val a = l.getJSONArray("p"); for (i in 0 until a.length()) a.getJSONArray(i).let { val x = it.getDouble(0).toFloat(); val y = it.getDouble(1).toFloat(); if (i == 0) q.moveTo(x, y) else q.lineTo(x, y) } }
  p.style = Paint.Style.STROKE; p.strokeJoin = Paint.Join.ROUND; p.strokeCap = Paint.Cap.ROUND; for ((q, w, col) in listOf(Triple(open, 2.5f, white(.32)), Triple(done, 14f, 0x33DFE7FB), Triple(done, 6f, 0xFFDFE7FB.toInt()))) { p.strokeWidth = w; p.color = col; c.drawPath(q, p) }
  val s = d.getJSONArray("stats"); for (i in 0 until s.length()) s.getJSONArray(i).let { text(it.getString(0), 80f + i * 300, 1100f, 32, 500, white(.6)); text(it.getString(1), 80f + i * 300, 1158f, 48, 700, weiss) }
  text("Komposition", 80f, 1290f, 36, 700, white(.7)); p.textAlign = Paint.Align.RIGHT; p.textSize = 24f; p.fontVariationSettings = "'wght' 400"; c.drawText(d.getString("foot"), 1000f, 1290f, p); return b
}

/** Jahresrückblick als Bild, gleiche Gestaltung wie draw in js/views/review.js */
fun rueckBild(ctx: Context, d: JSONObject): Bitmap {
  val b = Bitmap.createBitmap(1080, 1350, Bitmap.Config.ARGB_8888); val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG); val font = ctx.resources.getFont(R.font.onest); val weiss = android.graphics.Color.WHITE
  fun white(a: Double) = android.graphics.Color.argb((a * 255).toInt(), 255, 255, 255)
  fun pen(size: Int, weight: Int, color: Int) { p.typeface = font; p.fontVariationSettings = null; p.fontVariationSettings = "'wght' $weight"; p.color = color; p.textSize = size.toFloat() }
  c.drawColor(0xFF2B3C60.toInt()); pen(44, 700, weiss); c.drawText(d.getString("head"), 80f, 130f, p); pen(150, 800, weiss); c.drawText(d.getString("km"), 80f, 320f, p); pen(48, 500, white(.8)); c.drawText(d.getString("sum"), 80f, 400f, p)
  var y = 540f; val r = d.getJSONArray("rows")
  pen(50, 700, weiss); val zeilen = (0 until r.length()).map { i -> val q = r.getJSONArray(i); val l = ArrayList<String>(); var cur = ""; q.getString(1).split(" ").forEach { w -> val t = if (cur.isEmpty()) w else "$cur $w"; if (p.measureText(t) > 880 && cur.isNotEmpty()) { l += cur; cur = w } else cur = t }; if (cur.isNotEmpty()) l += cur
    q.getString(0) to if (l.size > 2) listOf(l[0], l[1] + " …") else l }
  val gap = minOf(110f, (656f - 60 * zeilen.sumOf { it.second.size }) / maxOf(1, zeilen.size - 1)) // lange Namen: enger, damit unten Platz bleibt
  zeilen.forEach { (k, l) -> pen(36, 500, white(.65)); c.drawText(k, 80f, y, p); pen(50, 700, weiss); l.forEachIndexed { i, t -> c.drawText(t, 80f, y + 64 + i * 60, p) }; y += gap + l.size * 60 }
  pen(36, 600, white(.7)); c.drawText("Komposition", 80f, 1270f, p); return b
}

/** Teilen-Menü des Handys mit Bild und Text */
suspend fun teilen(ctx: Context, d: JSONObject) {
  if (!d.has("name")) return
  val uri: Uri = withContext(Dispatchers.IO) { val dir = File(ctx.cacheDir, "teilen").apply { mkdirs(); listFiles()?.forEach { it.delete() } }; val f = File(dir, d.getString("name")); f.outputStream().use { (if (d.has("rows")) rueckBild(ctx, d) else if (d.has("lines")) netzBild(ctx, d) else fahrtBild(ctx, d)).compress(Bitmap.CompressFormat.PNG, 100, it) }; FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f) }
  val i = Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_TEXT, d.getString("share")).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = ClipData.newRawUri(null, uri) }
  ctx.startActivity(Intent.createChooser(i, null))
}
