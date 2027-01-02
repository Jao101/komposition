package io.github.jao101.komposition

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlin.math.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

private val BLAU = Color(0xFF40609f); private val GRUEN = Color(0xFF2f8a6f); internal val NEUGRUEN = GRUEN
private val STUFE = listOf(Color(0xFF6b7280), Color(0xFF15803d), Color(0xFFd97706), Color(0xFFb91c1c))
private fun farbe(s: String) = Color(android.graphics.Color.parseColor(s))

/** Eine Linie für grosse Karten: Punkte in Weltkoordinaten, je Zoomstufe einmal vereinfacht als fertiger Pfad */
class Linie(packed: String, val color: Color, val alpha: Float, val dash: Boolean, val k: String = "") {
  val pts: DoubleArray; private val x0: Double; private val x1: Double; private val y0: Double; private val y1: Double; private val paths = HashMap<Int, Path>()
  init { val n = packed.count { it == ',' } + 1; val p = DoubleArray(n); var i = 0; var a = 0; var v = 0; var neg = false; var la = 0; var lo = 0
    while (i <= packed.length) { val c = if (i < packed.length) packed[i] else ','; if (c == '-') neg = true else if (c == ',') { if (neg) v = -v; if (a % 2 == 0) { la += v } else { lo += v; p[a - 1] = weltX(lo / 1e5); p[a] = weltY(la / 1e5) }; a++; v = 0; neg = false } else v = v * 10 + (c - '0'); i++ }
    pts = p; var l = 1.0; var r = 0.0; var o = 1.0; var u = 0.0; for (j in p.indices step 2) { l = min(l, p[j]); r = max(r, p[j]); o = min(o, p[j + 1]); u = max(u, p[j + 1]) }; x0 = l; x1 = r; y0 = o; y1 = u }
  /** Pfad bei ganzer Zoomstufe z, vom ersten Punkt aus; Punkte, die auf dem Bildschirm zusammenfallen, fehlen */
  private fun path(z: Int, d: Float) = paths.getOrPut(z) { val w = 256.0 * d * (1L shl z); Path().apply { moveTo(0f, 0f); var px = 0f; var py = 0f; val e = pts.size - 2; for (i in 2..e step 2) { val x = ((pts[i] - pts[0]) * w).toFloat(); val y = ((pts[i + 1] - pts[1]) * w).toFloat(); if (i == e || abs(x - px) + abs(y - py) > 1.5f * d) { lineTo(x, y); px = x; py = y } } } }
  fun DrawScope.draw(a: Ausschnitt, width: Float, color: Color = this@Linie.color.copy(alpha), grow: Float = 1f) { val l = a.sx(x0); val r = a.sx(x1); val o = a.sy(y0); val u = a.sy(y1); if (r < -20 || u < -20 || l > size.width + 20 || o > size.height + 20) return
    val z = floor(a.z).toInt(); val k = 2.0.pow(a.z - z).toFloat(); var p = path(z, a.d); val d = a.d
    if (grow < 1f) p = Path().also { q -> val g = PathMeasure(); g.setPath(p, false); g.getSegment(0f, g.length * grow, q, true) }
    withTransform({ translate(a.sx(pts[0]), a.sy(pts[1])); scale(k, k, Offset.Zero) }) { drawPath(p, color, style = Stroke(width * d / k, cap = StrokeCap.Round, join = StrokeJoin.Round, pathEffect = if (dash) PathEffect.dashPathEffect(floatArrayOf(6 * d / k, 8 * d / k)) else null)) } }
  /** Abstand des Punkts p von der Linie in Pixeln */
  fun far(a: Ausschnitt, p: Offset): Float { val g = 30 * a.d; if (p.x < a.sx(x0) - g || p.x > a.sx(x1) + g || p.y < a.sy(y0) - g || p.y > a.sy(y1) + g) return Float.MAX_VALUE
    var best = Float.MAX_VALUE; var ax = a.sx(pts[0]); var ay = a.sy(pts[1]); for (i in 2 until pts.size step 2) { val bx = a.sx(pts[i]); val by = a.sy(pts[i + 1]); val dx = bx - ax; val dy = by - ay; val t = if (dx == 0f && dy == 0f) 0f else (((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy)).coerceIn(0f, 1f); best = min(best, hypot(ax + t * dx - p.x, ay + t * dy - p.y)); ax = bx; ay = by }; return best }
}
private class Bahnhof(val x: Double, val y: Double, val r: Float, val t: String)
/** Womit die Karte beim nächsten Öffnen beginnt */
private class Stand(val scope: String, val bild: Bild?, val x: Double, val y: Double, val z: Double, val above: androidx.compose.ui.unit.Dp)
private class Bild(val sig: String, val lines: List<Linie>, val stops: List<Bahnhof>)

/** Infokarte an einem Punkt der Karte: rückt beim Öffnen ganz ins Bild und geht mit der Karte mit */
@Composable
fun Infokarte(a: Ausschnitt, x: Double, y: Double, id: Any, up: Dp = 8.dp, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) { var s by remember { mutableStateOf(IntSize.Zero) }; val move = bewegt(); val dens = LocalDensity.current; val gap = with(dens) { up.toPx() }; val bg = F.card
  LaunchedEffect(id, s) { if (s.width == 0) return@LaunchedEffect; val m = 16 * a.d; val l = a.sx(x) - s.width / 2; val t = a.sy(y) - gap - s.height; val dx = if (l < m) l - m else if (l + s.width > a.size.width - m) l + s.width - a.size.width + m else 0f; val dy = if (t < m) t - m else 0f
    if (dx != 0f || dy != 0f) a.go(a.x + dx / a.w, a.y + dy / a.w, move = move) }
  Box(Modifier.layout { m, _ -> val p = m.measure(Constraints(maxWidth = 308.dp.roundToPx(), maxHeight = max(200.dp.roundToPx(), a.size.height - 24.dp.roundToPx()))); layout(0, 0) { if (a.set) p.place((a.sx(x) - p.width / 2).roundToInt(), (a.sy(y) - gap - p.height).roundToInt()) } }.onSizeChanged { s = it }
    .drawBehind { val c = Offset(size.width / 2, size.height - 7.dp.toPx()); val w = 9.dp.toPx(); drawPath(Path().apply { moveTo(c.x - w, c.y - 1); lineTo(c.x + w, c.y - 1); lineTo(c.x, c.y + 7.dp.toPx()); close() }, bg) }.padding(bottom = 7.dp).schatten(14.dp, 12.dp, 3.dp, .4f).clip(RoundedCornerShape(12.dp)).background(bg)
    .tap { }.widthIn(min = 228.dp)) {
    Column(Modifier.heightIn(max = 344.dp).verticalScroll(rememberScrollState()).padding(start = 14.dp, end = 24.dp, top = 12.dp, bottom = 12.dp), content = content)
    Box(Modifier.align(Alignment.TopEnd).size(36.dp).tap(onClick = onClose).semantics { contentDescription = "Infokarte schliessen" }, Alignment.Center) { T("×", size = 18, color = F.mu, lh = 1.0) } } }
@Composable private fun Wer(name: String, rest: String) = T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(name) }; if (rest.isNotEmpty()) append(" · $rest") }, size = 15, lh = 1.4)
@Composable private fun mitSpaet(t: String, late: String) = buildAnnotatedString { append(t); if (late.isNotEmpty()) { append(" "); withStyle(SpanStyle(F.bad, fontWeight = FontWeight(700))) { append(late) } } }

@Composable
fun KarteSeite(zuege: Boolean, sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val weg = LocalWeg.current; val co = rememberCoroutineScope(); val move = bewegt(); val alt = remember { (kern.karte as? Stand)?.takeIf { !zuege || it.scope == "zuege" } }
  val a = remember { Ausschnitt().apply { if (alt != null) { x = alt.x; y = alt.y; z = alt.z; set = true } } }; val dens = LocalDensity.current; var above by remember { mutableStateOf(alt?.above ?: 150.dp) }
  DisposableEffect(Unit) { kern.send("kaOpen", JSONObject().put("pre", if (zuege) "zuege" else "")); onDispose { kern.send("kaClose") } }
  val v = ansicht("karte"); val scope = v?.getString("scope") ?: ""; val sig = v?.getString("sig") ?: ""
  var bild by remember { mutableStateOf(alt?.bild) }; var fit by remember { mutableIntStateOf(1) }; var done by remember { mutableIntStateOf(0) }; var legende by remember { mutableStateOf(false) }; var me by remember { mutableStateOf<Offset?>(null) }; var meAt by remember { mutableStateOf<Pair<Double, Double>?>(null) }
  var tip by remember { mutableStateOf<Bahnhof?>(null) }; var sel by remember { mutableStateOf("") }; var selZug by remember { mutableIntStateOf(0) }
  LaunchedEffect(sig) { if (sig.isEmpty() || sig == bild?.sig) return@LaunchedEffect; val t = kern.view("kartelinien"); tip = null
    bild = withContext(Dispatchers.Default) { if (t == "null") Bild(sig, emptyList(), emptyList()) else JSONObject(t).let { j -> Bild(sig, j.getJSONArray("lines").list().map { Linie(it.getString("p"), farbe(it.getString("c")), it.getDouble("o").toFloat(), it.getBoolean("d")) }, j.getJSONArray("stops").list().map { Bahnhof(weltX(it.getDouble("b")), weltY(it.getDouble("a")), it.getDouble("r").toFloat(), it.getString("t")) }) } } }
  // Kern rechnet mit dem Ausschnitt, sobald die Karte kurz ruht
  var z by remember { mutableDoubleStateOf(alt?.z ?: 8.0) }; var box by remember { mutableStateOf("") }
  LaunchedEffect(a.x, a.y, a.z, a.size, a.set) { if (!a.set) return@LaunchedEffect; if (box.isNotEmpty()) delay(120); z = a.z; val w = a.size.width / a.w * .7; val h = a.size.height / a.w * .7; val lat = { y: Double -> atan(sinh(PI * (1 - 2 * y))) * 180 / PI }; box = JSONArray(listOf(lat(a.y + h), (a.x - w) * 360 - 180, lat(a.y - h), (a.x + w) * 360 - 180)).toString() }
  val pins = ansicht("kartepunkte", JSONObject().put("z", z), 2000)?.getJSONArray("pins").list(); val train = scope == "zuege"
  val tr = if (train) ansicht("zuege", JSONObject().put("z", if (a.set) z else 7.0).put("box", JSONArray(box.ifEmpty { "[45.8,5.95,47.82,10.5]" })).put("sel", selZug), 2000) else null
  // Ausschnitt: ganze Auswahl zeigen, wenn sie gewählt wird oder mit «Alles zeigen»
  val grow = remember { Animatable(1f) }
  LaunchedEffect(fit, bild, a.size, train, scope, pins.isEmpty()) { val b = bild; if (fit == done || a.size.width == 0 || (train && scope != "zuege") || (!train && b?.sig != sig) || scope.isEmpty()) return@LaunchedEffect
    val live = if (scope == "live") pins.flatMap { p -> p.getJSONArray("all").let { l -> List(l.length()) { l.getJSONArray(it) } } }.flatMap { listOf(weltX(it.getDouble(1)), weltY(it.getDouble(0))) } else emptyList()
    if (train) a.fit(doubleArrayOf(weltX(5.95), weltY(45.8), weltX(10.5), weltY(47.82)), 0) else { val P = live.ifEmpty { b!!.stops.flatMap { listOf(it.x, it.y) } }; if (P.isNotEmpty()) a.fit(P.toDoubleArray(), 30, if (scope == "live") 12.0 else 11.0) else if (!a.set) { a.x = weltX(8.2); a.y = weltY(46.85); a.z = 7.0; a.set = true } }
    if (scope == "live" && live.isEmpty() && b!!.lines.isNotEmpty()) return@LaunchedEffect // Punkte kommen gleich
    done = fit; kern.karte = Stand(scope, b, a.x, a.y, a.z, above); if (move && !train && scope != "live" && b !== alt?.bild) { grow.snapTo(0f); grow.animateTo(1f, tween(1100, 200, CubicBezierEasing(.5f, 0f, .15f, 1f))) } }
  fun set(k: String, x: String) { tip = null; sel = ""; selZug = 0; if (k != "k") fit++; kern.send("kaSet", JSONObject().put(k, x)) }
  LaunchedEffect(pins) { if (sel.isNotEmpty() && pins.none { it.getString("key") == sel }) sel = "" } // Fahrt zu Ende oder Gruppe geteilt
  LaunchedEffect(tr) { if (selZug != 0 && tr != null && tr.isNull("sel") && tr.getJSONArray("t").length() > 0) selZug = 0 }

  Seite("Karte", sh, band, eng = true) {
    val platz = LocalPlatz.current
    Column(Modifier.fillMaxWidth().onSizeChanged { above = with(dens) { it.height.toDp() } }) {
      if (v != null) { Auswahl(v.getJSONArray("tabs").list().map { it.getString("k") to it.getString("t") }, scope) { set("s", it) }; Luft(10)
        v.getJSONArray("kinds").list().let { l -> if (l.isNotEmpty()) { Reihe(8.dp) { l.forEach { k -> Chip(k.getString("t"), v.getString("kind") == k.getString("k")) { set("k", k.getString("k")) } } }; Luft(10) } }
        v.getJSONArray("years").list().let { l -> if (l.isNotEmpty()) { Reihe(8.dp) { l.forEach { k -> Chip(k.getString("t"), v.getString("year") == k.getString("k")) { set("y", k.getString("k")) } } }; Luft(10) } }
        if (v.getBoolean("net")) { Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(F.card).tap { weg.go("#/netz") }.padding(16.dp, 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { T("Schweiz freifahren", Modifier.weight(1f), 15, 700); if (v.getString("pct").isNotEmpty()) T(v.getString("pct"), size = 13, color = F.mu); T("›", size = 20, color = F.mu, lh = 1.0) }; Luft(10) }
        Row(Modifier.padding(start = 2.dp, end = 2.dp, bottom = 6.dp).heightIn(min = 40.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
          Box(Modifier.weight(1f)) { if (v.getBoolean("none")) T(buildAnnotatedString { append("Noch keine Fahrten. Nach dem ersten Check-in siehst du hier deine Strecken. "); withStyle(SpanStyle(F.link)) { append("Jetzt einchecken →") } }, Modifier.tap { weg.go("#/checkin") }, 13, color = F.mu) else T(if (train) tr?.getString("text") ?: "Züge werden geladen …" else v.getString("text"), size = 13, color = F.mu) }
          Box(Modifier.size(40.dp).clip(CircleShape).background(if (legende) F.soft else Color.Transparent).tap { legende = !legende }.semantics { contentDescription = "Legende" }, Alignment.Center) { val c = if (legende) F.tx else F.mu; Box(Modifier.size(17.dp).border(1.5.dp, c, CircleShape), Alignment.Center) { T("i", size = 13, weight = 600, color = c, lh = 1.0) } } } }
    }
    Box(Modifier.fillMaxWidth().height(max(280.dp.value, (platz - above).value).dp)) {
      val d = LocalDensity.current.density; val ctx = LocalContext.current; val font = remember { ctx.resources.getFont(R.font.onest) }; val card = F.card; val tx = F.tx
      val T = tr?.getJSONArray("t"); val n = (T?.length() ?: 0) / 6
      val zp = remember(T) { DoubleArray(n * 2) { i -> if (i % 2 == 0) weltX(T!!.getInt(i / 2 * 6 + 2) / 1e5) else weltY(T!!.getInt(i / 2 * 6 + 1) / 1e5) } }
      val zs = remember(T) { IntArray(n) { T!!.getInt(it * 6 + 3) } }; val zf = remember(T) { BooleanArray(n) { T!!.getInt(it * 6 + 4) == 1 } }; val zn = remember(T) { Array(n) { T!!.getString(it * 6 + 5) } }
      fun radius(i: Int) = ((if (a.z >= 11) 8 else if (a.z >= 9) 6 else 4) + if (zf[i]) 1 else 0) * d
      Kartenflaeche(a, Modifier.fillMaxSize(), onTap = { p -> legende = false; sel = ""
        if (train) { val i = (0 until n).minByOrNull { hypot(a.sx(zp[it * 2]) - p.x, a.sy(zp[it * 2 + 1]) - p.y) }; selZug = i?.takeIf { hypot(a.sx(zp[it * 2]) - p.x, a.sy(zp[it * 2 + 1]) - p.y) < radius(it) + 12 * d }?.let { T!!.getInt(it * 6) } ?: 0 }
        else tip = bild?.stops?.minByOrNull { hypot(a.sx(it.x) - p.x, a.sy(it.y) - p.y) }?.takeIf { hypot(a.sx(it.x) - p.x, a.sy(it.y) - p.y) < it.r * d + 14 * d && it !== tip } }, draw = {
        if (!train) { val b = bild; if (b != null) { val many = b.lines.size > 80; val g = grow.value; b.lines.forEach { l -> with(l) { if (many || dash) draw(a, 3.5f, color.copy(alpha * g)) else draw(a, 3.5f, grow = g) } }
          b.stops.forEach { s -> val c = Offset(a.sx(s.x), a.sy(s.y)); if (c.x > -20 * d && c.y > -20 * d && c.x < size.width + 20 * d && c.y < size.height + 20 * d) { drawCircle(Color.White, s.r * d, c); drawCircle(BLAU, s.r * d, c, style = Stroke(2 * d)) } } }
          pins.forEach { p -> val acc = p.getDouble("acc"); if (acc > 0) { val q = p.getJSONArray("p"); val c = Offset(a.sx(weltX(q.getDouble(1))), a.sy(weltY(q.getDouble(0)))); val r = (acc / (40_075_017 * cos(q.getDouble(0) * PI / 180)) * a.w).toFloat(); val col = if (p.getBoolean("own")) BLAU else Color(0xFF16a34a); drawCircle(col.copy(.08f), r, c); drawCircle(col, r, c, style = Stroke(1 * d)) } } }
        else { for (i in 0 until n) { val c = Offset(a.sx(zp[i * 2]), a.sy(zp[i * 2 + 1])); if (c.x < -20 * d || c.y < -20 * d || c.x > size.width + 20 * d || c.y > size.height + 20 * d) continue; val r = radius(i); drawCircle(STUFE[zs[i]].copy(.95f), r, c); drawCircle(Color.White, r, c, style = Stroke(1.5f * d)) }
          if (a.z >= 10) { val p = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { typeface = font; fontVariationSettings = "'wght' 700"; textSize = 11 * d }; drawContext.canvas.nativeCanvas.let { cv -> for (i in 0 until n) { val t = zn[i]; if (t.isEmpty()) continue; val x = a.sx(zp[i * 2]) + 8 * d; val y = a.sy(zp[i * 2 + 1]); if (x < -60 * d || y < 0 || x > size.width || y > size.height) continue; val w = p.measureText(t); p.color = card.toArgb(); cv.drawRoundRect(x, y - 9 * d, x + w + 10 * d, y + 9 * d, 6 * d, 6 * d, p); p.color = tx.toArgb(); cv.drawText(t, x + 5 * d, y + 4 * d, p) } } } }
        meAt?.let { (x, y) -> val c = Offset(a.sx(x), a.sy(y)); drawCircle(BLAU, 7 * d, c); drawCircle(Color.White, 7 * d, c, style = Stroke(2 * d)) }
      }, oben = {
        Column(Modifier.align(Alignment.TopEnd).padding(10.dp), Arrangement.spacedBy(8.dp), Alignment.End) {
          Rund("Auf mich") { co.launch { val r = kern.call("kaMe"); r.optJSONArray("p")?.let { p -> val x = weltX(p.getDouble(1)); val y = weltY(p.getDouble(0)); if (r.optBoolean("dot")) meAt = x to y; a.go(x, y, max(a.z, 12.0), move) } } }
          Rund("Alles zeigen") { fit++ } }
        pins.firstOrNull { !train && it.getString("key") == sel }?.let { p -> val q = p.getJSONArray("p"); Infokarte(a, weltX(q.getDouble(1)), weltY(q.getDouble(0)), sel, onClose = { sel = "" }) { p.getJSONArray("rows").list().forEachIndexed { i, r -> if (i > 0) { Luft(10); Strich(); Luft(10) }
          Wer(r.getString("who"), r.getString("line")); T(r.getString("way"), size = 14, lh = 1.4); T(mitSpaet(r.getString("arr"), r.getString("late")), Modifier.padding(top = 2.dp), 13, color = F.mu, lh = 1.4); if (r.getString("extra").isNotEmpty()) T(r.getString("extra"), size = 13, color = F.mu, lh = 1.4); Luft(8); Knopf("Fahrt öffnen", small = true) { weg.go("#/fahrt/" + r.getInt("id")) } } } }
        tr?.optJSONObject("sel")?.takeIf { selZug != 0 }?.let { x -> Infokarte(a, weltX(x.getDouble("b")), weltY(x.getDouble("a")), selZug, onClose = { selZug = 0 }) { Wer(x.getString("name"), x.getString("nr")); T(x.getString("way"), size = 14, lh = 1.4); Luft(2)
          T(x.getString("late"), size = 13, weight = 700, lh = 1.4, color = when (x.getString("lv")) { "ok" -> F.ok; "mid" -> F.warn; "bad" -> F.bad; else -> F.mu }); x.getJSONArray("rows").each { r -> T(mitSpaet(r.getString("k") + ": " + r.getString("t"), r.getString("late")), size = 13, color = F.mu, lh = 1.4) }; T(x.getString("op"), size = 13, color = F.mu, lh = 1.4) } }
        tr?.optString("hint").orEmpty().let { h -> if (h.isNotEmpty() && selZug == 0) Box(Modifier.align(Alignment.BottomStart).padding(start = 10.dp, bottom = 30.dp, end = 70.dp).schatten(12.dp, 99.dp, 2.dp, .2f).clip(Pill).background(F.up).padding(16.dp, 10.dp)) { T(h, size = 14, weight = 600, lh = 1.3) } }
        if (legende) Legende(Modifier.align(Alignment.TopEnd).padding(2.dp))
      }) {
        if (!train) pins.sortedBy { it.getBoolean("man") }.forEach { p -> key(p.getString("key")) { val q = p.getJSONArray("p"); NadelBild(Nadel(q.getDouble(0), q.getDouble(1), p.getString("icon"), p.getBoolean("own"), p.getInt("n"), p.getString("title")), a) { tip = null; legende = false; sel = p.getString("key") } } }
        tip?.let { Schild(it.t, a, it.x, it.y, it.r + 6) }
      }
    }
  }
}
@Composable private fun Rund(t: String, onClick: () -> Unit) = Box(Modifier.heightIn(min = 44.dp).schatten(12.dp, 99.dp, 2.dp, .2f).clip(Pill).background(F.up).tap(onClick = onClick).padding(horizontal = 16.dp), Alignment.Center) { T(t, size = 14, weight = 600) }
@Composable private fun Legende(modifier: Modifier) = Column(modifier.width(300.dp).schatten(30.dp, 18.dp, 8.dp, .2f).clip(RoundedCornerShape(18.dp)).background(F.up).tap { }.padding(16.dp, 12.dp), Arrangement.spacedBy(4.dp)) {
  Punktzeile("Zug unterwegs: Ort geschätzt aus Fahrplan und Verspätung"); Punktzeile("Person mit geteiltem GPS-Standort"); Punktzeile("○", BLAU, " Bahnhof, je grösser, desto öfter"); Punktzeile("━", BLAU, " eigene Strecke (Farbe je Verkehrsmittel), ", "━", GRUEN, " andere"); Punktzeile("Zahl am Punkt: mehrere im gleichen Zug oder am gleichen Ort")
  Punktzeile("Züge: ", "●", STUFE[1], " unter 3 Min., ", "●", STUFE[2], " 3 bis 5, ", "●", STUFE[3], " ab 6 Min. zu spät, ", "●", STUFE[0], " keine Echtzeit. Ort berechnet, kein GPS. Daten: opentransportdata.swiss, BAV, im Ausland Transitous") }
/** Zeile der Legende: Text, und nach einem Zeichen seine Farbe */
@Composable private fun Punktzeile(vararg p: Any) = Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { T("•", size = 13, color = F.mu); T(buildAnnotatedString { p.forEachIndexed { i, x -> if (x is String) { val c = p.getOrNull(i + 1); if (c is Color) withStyle(SpanStyle(c, fontWeight = FontWeight(700))) { append(x) } else append(x) } } }, size = 13, color = F.mu) }

@Composable private fun Farbstrich(c: Color) = Box(Modifier.width(18.dp).height(4.dp).clip(Pill).background(c))

@Composable private fun Legende(c: Color, t: String) = Row(verticalAlignment = Alignment.CenterVertically) { Farbstrich(c); Mu(" $t") }
private class Strichart(x: JSONObject) { val c = farbe(x.getString("c")); val o = x.getDouble("o").toFloat(); val w = x.getDouble("w").toFloat(); val i = x.getString("i").split(",").map { it.toInt() } }
/** «Schweiz freifahren»: was ist gefahren, was fehlt noch? Inhalt, Ebenen und Farben kommen aus js/netzseite.js (wie auf der Website) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NetzSeite(wer: String, sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val ctx = LocalContext.current; val weg = LocalWeg.current; val co = rememberCoroutineScope(); val uid = JSONObject().put("uid", wer).toString(); val a = remember { Ausschnitt() }
  DisposableEffect(wer) { kern.send("netOpen", JSONObject(uid)); onDispose { kern.send("netClose", JSONObject(uid)) } }
  val v = ansicht("netz", JSONObject(uid)); val x = v?.optJSONObject("scr"); val p = x?.getString("p") ?: ""; val me = v?.optBoolean("me") == true; val has = x != null
  var segs by remember { mutableStateOf<List<Linie>>(emptyList()) }; var tapped by remember { mutableStateOf<Pair<Int, JSONObject>?>(null) }; var at by remember { mutableStateOf(0.0 to 0.0) }; var info by remember { mutableStateOf(false) }; var busy by remember { mutableStateOf(false) }; var teil by remember { mutableStateOf(false) }
  /* Beim zweiten Besuch steht der letzte Stand schon da, bevor der Kern das Netz hat: dann warten */ LaunchedEffect(has) { if (has && segs.isEmpty()) { var t = kern.view("netzlinien"); while (t == "null") { delay(150); t = kern.view("netzlinien") }; if (t != "null") segs = withContext(Dispatchers.Default) { JSONObject(t).getJSONArray("segs").list().map { Linie(it.getString("p"), GRUEN, 1f, false) } } } }
  val wt = x?.getJSONArray("w")?.toString() ?: "[]"; val arten = remember(wt) { JSONArray(wt).list().map { Strichart(it) } }; val dt = x?.getJSONArray("dots")?.toString() ?: "[]"; val punkte = remember(dt) { JSONArray(dt).let { l -> (0 until l.length()).map { i -> l.getJSONArray(i).let { weltX(it.getDouble(1)) to weltY(it.getDouble(0)) } } } }
  val key = x?.getString("key") ?: ""; val fit = x?.getString("fit") ?: ""
  LaunchedEffect(segs, key, a.size) { tapped = null; if (segs.isEmpty()) { if (!a.set) { a.x = weltX(8.23); a.y = weltY(46.82); a.z = 7.0; if (a.size.width > 0) a.set = true } } else { val l = if (fit.isEmpty()) segs else fit.split(",").mapNotNull { segs.getOrNull(it.toInt()) }; var n = 0; val q = DoubleArray(l.sumOf { it.pts.size }); l.forEach { it.pts.copyInto(q, n); n += it.pts.size }; a.fit(q, if (x?.optBoolean("hi") == true) 36 else 14, snap = .25) } }
  val tief = (x?.getInt("back") ?: 0) > 0; val zurueck = { teil = false; kern.send("netBack") }; androidx.activity.compose.BackHandler(tief) { zurueck() }
  val oben: (@Composable () -> Unit)? = if (x?.optBoolean("share") == true) ({ Box(Modifier.size(44.dp).clip(CircleShape).background(F.card).tap { if (!busy) co.launch { busy = true; try { teilen(ctx, kern.call("netShare")) } finally { busy = false } } }.semantics { contentDescription = "Als Bild teilen" }, Alignment.Center) { Symbol("share", 20.dp, F.tx) } }) else null
  Seite(v?.getString("title") ?: "Schweiz freifahren", sh, band, back = true, action = oben, zurueck = if (tief) zurueck else null) {
    val rolle = LocalRolle.current; val merk = remember { mutableListOf<Int>() }; var davor by remember { mutableIntStateOf(0) }; val stufe = x?.getInt("back") ?: 0
    LaunchedEffect(stufe, key) { if (stufe > davor) { rolle?.scrollTo(0) } else if (stufe < davor) { val y = merk.removeLastOrNull() ?: 0; withFrameNanos { }; withFrameNanos { }; rolle?.scrollTo(y) }; davor = stufe }
    fun geh(o: JSONObject, sonst: suspend () -> Unit = {}) { val y = rolle?.value ?: 0; co.launch { val r = kern.call("netGo", o); if (r.optBoolean("tiefer")) merk.add(y); if (!r.optBoolean("ok")) sonst() } }
    val hoch = with(LocalDensity.current) { androidx.compose.ui.platform.LocalWindowInfo.current.containerSize.height.toDp() }
    if (p != "kantone") { Kartenflaeche(a, Modifier.fillMaxWidth().height(max(280f, hoch.value * .48f).dp), quelle = "© OpenStreetMap, Schienennetz: BAV", onTap = { o -> val i = segs.indices.minByOrNull { segs[it].far(a, o) }; tapped = null
      if (i != null && segs[i].far(a, o) < 14 * a.d) { at = a.x + (o.x - a.size.width / 2) / a.w to a.y + (o.y - a.size.height / 2) / a.w; teil = false; geh(JSONObject().put("i", i)) { val t = kern.view("netzstueck", JSONObject().put("i", i)); if (t != "null") tapped = i to JSONObject(t) } } }, draw = {
      arten.forEach { r -> if (r.o < 1f) drawContext.canvas.saveLayer(androidx.compose.ui.geometry.Rect(Offset.Zero, size), Paint().apply { alpha = r.o }) // gemeinsam durchscheinend: sonst sind die Nahtstellen dunkler
        r.i.forEach { i -> segs.getOrNull(i)?.let { l -> with(l) { draw(a, r.w, r.c) } } }; if (r.o < 1f) drawContext.canvas.restore() }
      punkte.forEach { (u, w) -> val c = Offset(a.sx(u), a.sy(w)); drawCircle(Color.White, 6.dp.toPx(), c); drawCircle(Color(0xFF2b3c60), 6.dp.toPx(), c, style = Stroke(3.dp.toPx())) } }) {
      tapped?.let { (i, t) -> Infokarte(a, at.first, at.second, i, onClose = { tapped = null }) { T(t.getString("title"), size = 14, weight = 700, lh = 1.4); T(t.getString("t"), size = 14, lh = 1.4) } } }
      FlowRow(Modifier.padding(top = 8.dp, start = 2.dp).fillMaxWidth(), Arrangement.spacedBy(16.dp)) { Legende(GRUEN, "gefahren"); if (me) Legende(FRUEHER, "früher gefahren"); Legende(FEHLT, "offen") }
      Luft(12) }
    if (v?.optBoolean("err") == true) Karte { T("Das Bahnnetz konnte nicht geladen werden.", Modifier.fillMaxWidth().padding(14.dp, 28.dp), color = F.mu, align = androidx.compose.ui.text.style.TextAlign.Center); Knopf("Nochmals versuchen", "s") { kern.send("netAgain") } }
    else if (x == null) Karte { Mu("Bahnnetz wird geladen …") }
    else when (p) {
      "kantone" -> Karte { x.liste("cantons").forEachIndexed { i, c -> if (i > 0) Strich(); Column(Modifier.fillMaxWidth().tap { geh(JSONObject().put("k", c.getString("k"))) }.padding(vertical = 11.dp)) { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { T(c.getString("name"), Modifier.weight(1f), weight = 700, lines = 1); Mu(c.getString("left")); T(c.getString("pct"), weight = 700) }; Balken(c.getDouble("part"), 8.dp, F.soft, GRUEN, Modifier.padding(top = 7.dp), true) } } }
      "kanton" -> { val c = x.getJSONObject("c"); Karte { T(c.getString("pct"), size = 22, weight = 700, ls = -.02); Balken(c.getDouble("part"), 8.dp, F.soft, GRUEN, Modifier.padding(vertical = 6.dp), true); Mu(c.getString("t")); x.getString("head").let { if (it.isNotEmpty()) { T(it, Modifier.padding(top = 18.dp, bottom = 4.dp).semantics { heading() }, 17, 650); Luecken(x.getJSONObject("list"), "kanton") { geh(it) } } } } }
      "strecke" -> Karte { T(x.getString("t"), Modifier.semantics { heading() }, 20, 700, ls = -.02, lh = 1.25); Mu(x.getString("sub"), Modifier.padding(top = 4.dp)); x.getString("note").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(top = 12.dp)) }
        x.optJSONObject("go")?.let { g -> Luft(14); Knopf("Verbindung suchen") { co.launch { kern.call("plRoute", g); weg.go("#/reise") } } }
        fun marke(on: Boolean) { if (!busy) co.launch { busy = true; try { kern.call("netMark", JSONObject().put("on", on)) } finally { busy = false } } }
        if (x.getBoolean("mark")) { Luft(10); Knopf("Schon früher gefahren", "s", enabled = !busy) { marke(true) } }
        if (x.getBoolean("unmark")) { Luft(14); Knopf("Markierung entfernen", "s", enabled = !busy) { marke(false) } }
        val s = x.getJSONArray("stops"); if (s.length() > 0) { Luft(6); Klappe("Nur ein Teil davon", teil, 15) { teil = !teil }; if (teil) { val l = (0 until s.length()).map { "$it" to s.getString(it) }; val von = x.getInt("von"); val bis = x.getInt("bis")
          fun setz(b: Int, e: Int) = co.launch { kern.call("netGo", JSONObject().put("von", b).put("bis", e)) }
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Column(Modifier.weight(1f)) { Wahl("Von", "$von", listOf(Gruppe("", l))) { setz(it.toInt(), bis) } }; Column(Modifier.weight(1f)) { Wahl("Bis", "$bis", listOf(Gruppe("", l))) { setz(von, it.toInt()) } } } } } }
      else -> { Row(Modifier.padding(horizontal = 2.dp), Arrangement.spacedBy(10.dp)) { val (z, sehen) = hoch(x.getString("pct")); T(z, sehen.alignByBaseline(), 38, 700, ls = -.026, lh = 1.1); Mu(x.getString("sum"), Modifier.alignByBaseline()) }
        x.getString("open").let { if (it.isNotEmpty()) { Luft(6); T(it, Modifier.padding(horizontal = 2.dp), 13, color = F.mu) } }; Luft(12)
        Karte(onClick = { geh(JSONObject().put("kantone", true)) }) { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { T("Kantone", Modifier.weight(1f), weight = 700); Mu(x.getString("kant")); T("›", size = 20, color = F.mu) } }
        listOf(Triple("Kleine Lücken", "small", "klein"), Triple("Weitere Strecken", "rest", "weitere")).forEach { (t, k, id) -> x.optJSONObject(k)?.let { l -> Luft(12); Karte { Row(Modifier.padding(bottom = 4.dp), Arrangement.spacedBy(10.dp)) { T(t, Modifier.weight(1f).alignByBaseline().semantics { heading() }, 17, 650); Mu(l.getString("t"), Modifier.alignByBaseline()) }; Luecken(l, id) { geh(it) } } } }
        Luft(12); Karte { Klappe("So wird gezählt", info) { info = !info }; if (info) x.getJSONArray("info").let { l -> for (i in 0 until l.length()) T(l.getString(i), Modifier.padding(top = 8.dp), 13, color = F.mu) } } }
    }
  }
}

private val FEHLT = Color(0xFFe07a1f); private val FRUEHER = Color(0xFF86cdb4) // wie TODO und EARLY in js/netzseite.js
/** Offene Strecken. Antippen zeigt sie auf der Karte. */
@Composable private fun Luecken(l: JSONObject, id: String, geh: (JSONObject) -> Unit) { l.liste("rows").forEachIndexed { i, g -> if (i > 0) Strich()
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).tap { geh(JSONObject().put("id", g.getInt("id"))) }.padding(vertical = 9.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Box(Modifier.width(4.dp).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(FEHLT)); Column(Modifier.weight(1f)) { T(g.getString("t"), weight = 700); Mu(g.getString("sub")) }; T("›", size = 20, color = F.mu) } }
  l.getString("more").let { if (it.isNotEmpty()) { Strich(); Box(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap { geh(JSONObject().put("all", id)) }, Alignment.CenterStart) { T(it, weight = 600, color = F.link) } } } }

/** Störungen im öV: meine Bahnhöfe, aktuell, geplant; mit Suche */
@Composable
fun StoerungenSeite(sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val go = offnen(); DisposableEffect(Unit) { kern.send("sxOpen"); onDispose { kern.send("sxClose") } }
  val v = ansicht("stoerungen"); var q by remember { mutableStateOf<String?>(null) }; val open = remember { mutableStateMapOf<String, Boolean>() }
  Seite("Störungen", sh, band) { if (v == null) { Platzhalter(); return@Seite }
    Auswahl(v.getJSONArray("tabs").list().map { it.getString("k") to it.getString("t") }, v.getString("tab")) { open.clear(); kern.send("sxSet", JSONObject().put("tab", it)) }; Luft(12)
    Suche(q ?: v.getString("q"), "Bahnhof, Linie oder Betreiber", lupe = false) { q = it; kern.send("sxSet", JSONObject().put("q", it)) }; Luft(12)
    val l = v.getJSONArray("list").list(); val lifts = v.getJSONArray("lifts").list()
    if (!v.getBoolean("ready")) { Platzhalter(); Luft(12); Platzhalter() }
    else if (l.isEmpty() && lifts.isEmpty()) Karte { Column(Modifier.fillMaxWidth().padding(14.dp, 28.dp), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) { val c = androidx.compose.ui.text.style.TextAlign.Center; T(v.getString("none"), color = F.mu, align = c); if (v.getString("noneAt").isNotEmpty()) T(v.getString("noneAt"), size = 13, color = F.mu, align = c) } }
    else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { l.forEach { x -> key(x.getString("id")) { Stoerung(x, open) } }; if (v.getString("more").isNotEmpty()) T(v.getString("more"), Modifier.padding(4.dp), 13, color = F.mu)
      if (lifts.isNotEmpty()) Karte { Row(Modifier.fillMaxWidth().tap { open["lifte"] = open["lifte"] != true }, verticalAlignment = Alignment.CenterVertically) { Dreieck(open["lifte"] == true, F.tx); T("Lifte ausser Betrieb", weight = 700); T(" · ${lifts.size}", Modifier.weight(1f), 13, color = F.mu) }
        if (open["lifte"] == true) Column(Modifier.padding(top = 8.dp), Arrangement.spacedBy(12.dp)) { lifts.forEach { Stoerung(it, open) } } } }
    val n = v.getJSONArray("note"); T(buildAnnotatedString { append(n.getString(0)); withStyle(SpanStyle(F.link)) { append(n.getString(1)) }; append(n.getString(2)) }, Modifier.padding(4.dp, 12.dp).tap("opentransportdata.swiss öffnen") { go("https://opentransportdata.swiss") }, 12, color = F.mu)
  }
}
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Stoerung(x: JSONObject, all: MutableMap<String, Boolean>) { val id = x.getString("id"); val on = all[id] == true; val go = offnen(); val lines = x.getJSONArray("lines"); val more = x.getJSONArray("more"); val done = x.getBoolean("done")
  Box(Modifier.graphicsLayer { alpha = if (done) .65f else 1f }) { Karte { Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Symbol(x.getString("icon"), 20.dp, if (done) F.ok else F.warn, Modifier.padding(top = 1.dp))
    Column(Modifier.weight(1f)) { T(x.getString("title"), weight = 700); if (x.getString("meta").isNotEmpty()) Mu(x.getString("meta"))
      if (lines.length() > 0) FlowRow(Modifier.padding(top = 6.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) { for (i in 0 until lines.length()) Box(Modifier.clip(Pill).background(F.soft).padding(9.dp, 3.dp)) { T(lines.getString(i), size = 13, weight = 500, lines = 1) } }
      if (x.getString("stops").isNotEmpty()) Mu(x.getString("stops"), Modifier.padding(top = 6.dp))
      if (more.length() > 0) { Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).tap { all[id] = !on }, verticalAlignment = Alignment.CenterVertically) { Dreieck(on, F.mu); T("Details", size = 13, weight = 500, color = F.mu) }; if (on) { for (i in 0 until more.length()) T(more.getString(i), Modifier.padding(top = 6.dp), 14); x.getString("link").let { u -> if (u.isNotEmpty()) T("Mehr beim Betreiber", Modifier.padding(top = 6.dp).tap { go(u) }, 14, color = F.link) } } } } } } } }
