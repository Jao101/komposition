package io.github.jao101.komposition.beta

import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.animateFloat
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.math.*
import kotlinx.coroutines.launch
import okhttp3.Cache
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject

/** Kartenbilder von OpenStreetMap: gleicher Server wie die Website, auf dem Handy zwischengespeichert, nur was man gerade sieht. */
class Kacheln(private val http: OkHttpClient) {
  constructor(base: OkHttpClient, dir: File) : this(base.newBuilder().cache(Cache(dir, 120L shl 20)).addNetworkInterceptor { c -> val r = c.proceed(c.request()); if (r.isSuccessful && r.cacheControl.maxAgeSeconds < 604800) r.newBuilder().removeHeader("Pragma").header("Cache-Control", "public, max-age=604800").build() else r }.connectTimeout(15, TimeUnit.SECONDS).build())
  private val mem = LruCache<String, ImageBitmap>(220); private val open = HashMap<String, Call>(); private val bad = HashMap<String, Long>()
  /** zählt hoch, wenn ein Bild angekommen ist */
  var version by mutableIntStateOf(0); private set
  private val main = android.os.Handler(android.os.Looper.getMainLooper())
  fun now(z: Int, x: Int, y: Int): ImageBitmap? = mem.get("$z/$x/$y")
  fun want(keys: Set<String>) {
    (open.keys - keys).toList().forEach { open.remove(it)?.cancel() }
    val t = System.currentTimeMillis()
    for (k in keys) { if (mem.get(k) != null || k in open || t - (bad[k] ?: 0) < 15_000) continue
      val c = http.newCall(Request.Builder().url("https://tile.openstreetmap.org/$k.png").header("User-Agent", Kern.AGENT).build()); open[k] = c
      c.enqueue(object : Callback {
        override fun onFailure(call: Call, e: java.io.IOException) { main.post { if (open[k] === call) open.remove(k); if (!call.isCanceled()) bad[k] = System.currentTimeMillis() } }
        override fun onResponse(call: Call, response: Response) { val b = try { response.use { r -> if (r.isSuccessful) r.body?.bytes()?.let { BitmapFactory.decodeByteArray(it, 0, it.size) } else null } } catch (e: java.io.IOException) { null }
          main.post { if (open[k] === call) open.remove(k); if (b != null) { mem.put(k, b.asImageBitmap()); version++ } else bad[k] = System.currentTimeMillis() } } }) }
  }
}
val LocalKacheln = staticCompositionLocalOf<Kacheln?> { null }

/** Ausschnitt in Weltkoordinaten 0…1 (Web-Mercator) und Zoomstufe wie bei Leaflet */
@Stable
class Ausschnitt { var x by mutableDoubleStateOf(.523); var y by mutableDoubleStateOf(.352); var z by mutableDoubleStateOf(7.0); var set by mutableStateOf(false); var size by mutableStateOf(IntSize.Zero); var d = 1f
  fun clamp() { x = x.coerceIn(0.0, 1.0); y = y.coerceIn(0.0, 1.0); z = z.coerceIn(2.0, 18.0) }
  /** Breite der ganzen Welt in Pixeln */
  val w get() = 256.0 * d * 2.0.pow(z)
  fun sx(u: Double) = ((u - x) * w + size.width / 2).toFloat()
  fun sy(v: Double) = ((v - y) * w + size.height / 2).toFloat()
  /** Punkte (x, y abwechselnd) ganz zeigen: Rand in dp, Zoom in Stufen von snap */
  fun fit(p: DoubleArray, pad: Int = 24, maxZ: Double = 18.0, snap: Double = 1.0) { if (p.size < 2 || size.width == 0) return
    var x0 = 1.0; var x1 = 0.0; var y0 = 1.0; var y1 = 0.0; for (i in p.indices step 2) { x0 = min(x0, p[i]); x1 = max(x1, p[i]); y0 = min(y0, p[i + 1]); y1 = max(y1, p[i + 1]) }
    x = (x0 + x1) / 2; y = (y0 + y1) / 2; z = (floor(min(log2(max(1f, size.width - 2 * pad * d) / (256 * d) / max(x1 - x0, 1e-9)), log2(max(1f, size.height - 2 * pad * d) / (256 * d) / max(y1 - y0, 1e-9))) / snap) * snap).coerceIn(2.0, maxZ); set = true }
  /** Um by Stufen näher; der Punkt at bleibt, wo er ist */
  fun zoom(by: Double, at: Offset = Offset(size.width / 2f, size.height / 2f)) { val ox = (at.x - size.width / 2) / w; val oy = (at.y - size.height / 2) / w; val old = z; z = (z + by).coerceIn(2.0, 18.0); val k = 1 - 2.0.pow(old - z); x += ox * k; y += oy * k; clamp() }
  suspend fun go(tx: Double, ty: Double, tz: Double = z, move: Boolean = true) { val x0 = x; val y0 = y; val z0 = z; if (!move) { x = tx; y = ty; z = tz } else Animatable(0f).animateTo(1f, tween(if (tz == z0) 250 else 400)) { z = z0 + (tz - z0) * value; val k = if (tz == z0) value.toDouble() else (1 - 2.0.pow(z0 - z)) / (1 - 2.0.pow(z0 - tz)); x = x0 + (tx - x0) * k; y = y0 + (ty - y0) * k }; clamp() } }
fun weltX(lon: Double) = (lon + 180) / 360
fun weltY(lat: Double) = sin(lat * PI / 180).coerceIn(-.9999, .9999).let { .5 - ln((1 + it) / (1 - it)) / (4 * PI) }

/** Dunkle Karte wie im CSS: invert(1) hue-rotate(180deg) brightness(.9) contrast(.9) */
private val NACHT = android.graphics.ColorMatrix(floatArrayOf(-1f, 0f, 0f, 0f, 255f, 0f, -1f, 0f, 0f, 255f, 0f, 0f, -1f, 0f, 255f, 0f, 0f, 0f, 1f, 0f)).apply {
  postConcat(android.graphics.ColorMatrix(floatArrayOf(-.574f, 1.43f, .144f, 0f, 0f, .426f, .43f, .144f, 0f, 0f, .426f, 1.43f, -.856f, 0f, 0f, 0f, 0f, 0f, 1f, 0f)))
  postConcat(android.graphics.ColorMatrix(floatArrayOf(.81f, 0f, 0f, 0f, 12.75f, 0f, .81f, 0f, 0f, 12.75f, 0f, 0f, .81f, 0f, 12.75f, 0f, 0f, 0f, 1f, 0f))) }.array

private class Strecke(m: JSONObject) {
  val color = Color(android.graphics.Color.parseColor(m.getString("color"))); val dash = m.getBoolean("dash"); val live = m.optBoolean("live")
  private fun pts(a: JSONArray) = DoubleArray(a.length() * 2) { i -> a.getJSONArray(i / 2).let { p -> if (i % 2 == 0) weltX(p.getDouble(1)) else weltY(p.getDouble(0)) } }
  val line = pts(m.getJSONArray("line")); val dots = m.getJSONArray("dots").list().map { val p = it.getJSONArray("c"); Triple(weltX(p.getDouble(1)), weltY(p.getDouble(0)), it.getString("n")) }
}

/** Punkt, der sich bewegt: Zug (mit Symbol der Art) oder Person (icon «user») */
class Nadel(val lat: Double, val lon: Double, val icon: String, val own: Boolean, val n: Int = 1, val title: String = "")
@Composable
fun NadelBild(n: Nadel, a: Ausschnitt, onTap: (() -> Unit)? = null) { val move = bewegt(); val x = weltX(n.lon); val y = weltY(n.lat); val man = n.icon == "user"
  var from by remember { mutableStateOf(x to y) }; var to by remember { mutableStateOf(x to y) }; val k = remember { Animatable(1f) }
  fun at() = (from.first + (to.first - from.first) * k.value) to (from.second + (to.second - from.second) * k.value)
  // gleitet eine Sekunde lang zum neuen Punkt, springt bei grossem Abstand
  LaunchedEffect(x, y) { val c = at(); from = if (!move || abs(c.first - x) > .05 / 360 || abs(c.second - y) > .05 / 360) x to y else c; to = x to y; k.snapTo(0f); k.animateTo(1f, tween(1000, easing = LinearEasing)) }
  val puls = if (move && !man) rememberInfiniteTransition(label = "zug").animateFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = LinearEasing)), label = "zug") else null
  val ring = if (n.own) F.ac else if (man) Color(0xFF1f7a4d) else Color(0xFF40609f)
  Box(Modifier.layout { m, c -> val p = m.measure(c.copy(minWidth = 0, minHeight = 0)); layout(0, 0) { if (a.set && a.size.width > 0) { val (u, v) = at(); p.place(a.sx(u).roundToInt() - p.width / 2, a.sy(v).roundToInt() - p.height / 2) } } }
    .size(if (man) 26.dp else 30.dp).then(if (onTap != null) Modifier.tap(onClick = onTap) else Modifier).semantics { contentDescription = n.title.ifEmpty { if (man) "Standort" else "Zug" } }) {
    Box(Modifier.fillMaxSize().drawBehind { puls?.value?.let { drawCircle(ring.copy(.45f * (1 - it)), this.size.width / 2 + 12.dp.toPx() * it) } }.schatten(4.dp, 15.dp, alpha = .35f).clip(CircleShape)
      .background(if (man) ring else F.card).border(if (man) 2.dp else 3.dp, if (man) Color.White else ring, CircleShape), Alignment.Center) { Symbol(n.icon, if (man) 15.dp else 16.dp, if (man) (if (n.own) F.acTx else Color.White) else F.tx) }
    if (n.n > 1) Box(Modifier.align(Alignment.TopEnd).offset(8.dp, (-8).dp).then(if (man) Modifier.border(1.dp, Color.White, Pill) else Modifier).height(18.dp).widthIn(min = 18.dp).clip(Pill).background(ring).padding(horizontal = 4.dp), Alignment.Center) { T(n.n.toString(), size = 11, weight = 700, color = if (n.own) F.acTx else Color.White, lh = 1.0, lines = 1) } }
}

/** Karte: Kacheln, ziehen, zoomen mit zwei Fingern, Doppeltippen oder Knöpfen. draw zeichnet darüber, content legt Elemente darauf, oben auch über die Knöpfe. */
@Composable
fun Kartenflaeche(a: Ausschnitt, modifier: Modifier, shape: RoundedCornerShape = RoundedCornerShape(24.dp), quelle: String = "© OpenStreetMap", onTap: (Offset) -> Unit = {}, draw: DrawScope.() -> Unit, oben: @Composable BoxScope.() -> Unit = {}, content: @Composable BoxScope.() -> Unit) {
  val tiles = LocalKacheln.current; a.d = LocalDensity.current.density; val co = rememberCoroutineScope(); val go = offnen(); val dark = F.bg.luminance() < .5f; val move = bewegt(); val tapped by rememberUpdatedState(onTap); val size = a.size
  fun smooth(by: Double, at: Offset = Offset(a.size.width / 2f, a.size.height / 2f)) { val to = round(a.z + by) - a.z; co.launch { if (!move) { a.zoom(to, at); return@launch }; var last = 0f; Animatable(0f).animateTo(1f, tween(250)) { a.zoom(to * (value - last), at); last = value } } }
  Box(modifier.clip(shape).background(if (dark) Color(0xFF1c1c1f) else Color(0xFFdddddd)).semantics { contentDescription = "Karte" }) {
    val tz = round(a.z).toInt().coerceIn(2, 18); val n = 1 shl tz; val keys = remember(a.x, a.y, a.z, size, a.set) { if (!a.set || size.width == 0) emptySet() else { val w = a.w; val ts = w / n; val x0 = a.x * w - size.width / 2; val y0 = a.y * w - size.height / 2
      buildSet { for (y in floor(y0 / ts).toInt()..floor((y0 + size.height) / ts).toInt()) for (x in floor(x0 / ts).toInt()..floor((x0 + size.width) / ts).toInt()) if (x in 0 until n && y in 0 until n) add("$tz/$x/$y") } } }
    LaunchedEffect(keys) { tiles?.want(keys) }; DisposableEffect(Unit) { onDispose { tiles?.want(emptySet()) } }
    val filter = remember(dark) { if (dark) ColorFilter.colorMatrix(ColorMatrix(NACHT)) else null }
    Canvas(Modifier.fillMaxSize().clipToBounds().onSizeChanged { a.size = it }
      .pointerInput(Unit) { detectTransformGestures { c, pan, z, _ -> val w = a.w; a.x -= pan.x / w; a.y -= pan.y / w; a.clamp(); if (z != 1f) a.zoom(log2(z.toDouble()), c) } }
      .pointerInput(Unit) { detectTapGestures(onDoubleTap = { smooth(1.0, it) }) { tapped(it) } }) {
      tiles?.version; if (!a.set) return@Canvas; val w = a.w; val ox = a.x * w - this.size.width / 2; val oy = a.y * w - this.size.height / 2
      fun tile(b: ImageBitmap, z: Int, x: Int, y: Int) { val t = w / (1 shl z); val l = floor(x * t - ox).toInt(); val o = floor(y * t - oy).toInt(); drawImage(b, dstOffset = IntOffset(l, o), dstSize = IntSize(floor((x + 1) * t - ox).toInt() - l, floor((y + 1) * t - oy).toInt() - o), colorFilter = filter, filterQuality = FilterQuality.Medium) }
      if (tiles != null) for (k in keys) { val (x, y) = k.split("/").drop(1).map { it.toInt() }; if (tiles.now(tz, x, y) == null) for (up in 1..4) { if (tz - up < 2) break; val b = tiles.now(tz - up, x shr up, y shr up) ?: continue; tile(b, tz - up, x shr up, y shr up); break } }
      if (tiles != null) for (k in keys) { val (x, y) = k.split("/").drop(1).map { it.toInt() }; tiles.now(tz, x, y)?.let { tile(it, tz, x, y) } }
      draw()
    }
    content()
    Column(Modifier.align(Alignment.BottomEnd).padding(end = 10.dp, bottom = 28.dp).border(2.dp, Color.Black.copy(.2f), RoundedCornerShape(4.dp)).padding(2.dp).clip(RoundedCornerShape(2.dp))) {
      listOf("+" to 1.0, "−" to -1.0).forEachIndexed { i, (t, by) -> if (i > 0) Box(Modifier.width(40.dp).height(1.dp).background(Color(0xFFcccccc))); Box(Modifier.size(40.dp).background(Color.White).tap { smooth(by) }.semantics { contentDescription = if (by > 0) "Näher" else "Weiter weg" }, Alignment.Center) { T(t, size = 22, weight = 700, color = Color.Black, lh = 1.0) } } }
    Box(Modifier.align(Alignment.BottomEnd).clip(RoundedCornerShape(topStart = 8.dp)).background(Color.White.copy(.8f)).tap { go("https://www.openstreetmap.org/copyright") }.padding(start = 6.dp, end = 16.dp, top = 1.dp, bottom = 1.dp)) { T(quelle, size = 12, color = Color(0xFF333333)) }
    oben()
  }
}
/** Kleines Namensschild über einem Punkt */
@Composable fun Schild(t: String, a: Ausschnitt, x: Double, y: Double, up: Float = 14f) = Box(Modifier.layoutAt(a.sx(x), a.sy(y) - up * a.d).schatten(3.dp, 6.dp, alpha = .4f).clip(RoundedCornerShape(6.dp)).background(F.card).padding(8.dp, 4.dp)) { T(t, size = 13, weight = 600, lines = 1) }

/** Karte einer Fahrt; Halt antippen zeigt den Namen */
@Composable
fun Landkarte(m: JSONObject, height: androidx.compose.ui.unit.Dp, shape: RoundedCornerShape = RoundedCornerShape(24.dp), zug: Nadel? = null, person: Nadel? = null) {
  val text = m.toString(); val s = remember(text) { Strecke(m) }; val a = remember { Ausschnitt() }; val d = LocalDensity.current.density; var name by remember(text) { mutableStateOf<Int?>(null) }; val move = bewegt()
  val grow = remember { Animatable(if (move && !s.live) 0f else 1f) }; LaunchedEffect(Unit) { if (move && !s.live) grow.animateTo(1f, tween(1300, 200, CubicBezierEasing(.5f, 0f, .15f, 1f))) }
  LaunchedEffect(text, a.size) { val L = if (s.line.size >= 4) s.line else s.dots.flatMap { listOf(it.first, it.second) }.toDoubleArray(); a.fit(L, maxZ = if (L.size < 4) 11.0 else 18.0) }
  if (s.line.size < 4 && s.dots.isEmpty()) { Box(Modifier.fillMaxWidth().height(height).clip(shape).background(F.card), Alignment.Center) { T("Keine Koordinaten.", color = F.mu) }; return }
  Kartenflaeche(a, Modifier.fillMaxWidth().height(height), shape, onTap = { p -> val far = { i: Int -> hypot(a.sx(s.dots[i].first) - p.x, a.sy(s.dots[i].second) - p.y) }; name = s.dots.indices.minByOrNull(far)?.takeIf { i -> far(i) < 26 * d && s.dots[i].third.isNotEmpty() && i != name } }, draw = {
    val w = a.w; val ox = a.x * w - size.width / 2; val oy = a.y * w - size.height / 2
    if (s.line.size >= 4) { val p = Path().apply { for (i in s.line.indices step 2) { val x = (s.line[i] * w - ox).toFloat(); val y = (s.line[i + 1] * w - oy).toFloat(); if (i == 0) moveTo(x, y) else lineTo(x, y) } }
      val shown = if (grow.value >= 1f || s.dash) p else Path().also { q -> val g = PathMeasure(); g.setPath(p, false); g.getSegment(0f, g.length * grow.value, q, true) }
      drawPath(shown, s.color.copy(if (s.live) .8f else .85f), style = Stroke((if (s.live) 4 else 5) * d, cap = StrokeCap.Round, join = StrokeJoin.Round, pathEffect = if (s.dash) PathEffect.dashPathEffect(floatArrayOf(6 * d, 8 * d)) else null)) }
    s.dots.forEachIndexed { i, (x, y, _) -> val c = Offset((x * w - ox).toFloat(), (y * w - oy).toFloat()); val r = if (!s.live && (i == 0 || i == s.dots.lastIndex)) 7f else 3.5f; drawCircle(if (i == 0 && !s.live) s.color else Color.White, r * d, c); drawCircle(s.color, r * d, c, style = Stroke(2 * d)) }
  }) {
    zug?.let { NadelBild(it, a) }; person?.let { NadelBild(it, a) }
    LaunchedEffect(zug?.lat, zug?.lon) { val t = zug ?: return@LaunchedEffect; if (!a.set) return@LaunchedEffect; val x = weltX(t.lon); val y = weltY(t.lat) // Karte folgt, wenn der Zug an den Rand kommt
      if (abs(x - a.x) * a.w > a.size.width * .35 || abs(y - a.y) * a.w > a.size.height * .35) a.go(x, y, move = move) }
    name?.let { i -> Schild(s.dots[i].third, a, s.dots[i].first, s.dots[i].second) }
  }
}
/** Mitte unten an den Punkt (x, y) setzen */
private fun Modifier.layoutAt(x: Float, y: Float) = layout { m, c -> val p = m.measure(c.copy(minWidth = 0, minHeight = 0)); layout(p.width, p.height) { p.place((x - p.width / 2).roundToInt().coerceIn(4, max(4, c.maxWidth - p.width - 4)), (y - p.height).roundToInt().coerceAtLeast(4)) } }
