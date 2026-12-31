package io.github.jao101.komposition

import androidx.compose.animation.core.Animatable
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.LayoutCoordinates
import android.graphics.BitmapFactory
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

/** Farben wie in css/app.css (:root), gleiche Namen. */
@Immutable
data class Farben(
  val bg: Color, val card: Color, val soft: Color, val up: Color, val pill: Color, val tx: Color, val mu: Color, val ln: Color, val ac: Color, val acTx: Color,
  val ok: Color, val warn: Color, val bad: Color, val info: Color, val link: Color, val prog: Color,
  val lTx: Color, val lIc: Color, val lS: Color, val lRe: Color, val lIr: Color, val lBus: Color, val lX: Color, val cls1: Color = c(0x8a5a00), val wr: Color = c(0xa8441a), val night: Boolean = false,
) {
  fun line(k: String) = when (k) { "ic" -> lIc; "s" -> lS; "re" -> lRe; "ir" -> lIr; "bus" -> lBus; else -> lX }
  /** Auf der Nacht-Fläche: weisse Schrift */
  fun nacht() = copy(tx = Color.White, mu = Color.White.copy(.78f), soft = Color.White.copy(.15f), ln = Color.White.copy(.22f), prog = Color.White, ac = Color.White, acTx = Board, link = Color.White, info = Color.White, ok = c(0xa5e3bf), bad = c(0xffb9bf), warn = c(0xf5cf98), night = true)
}
private fun c(x: Long) = Color(0xFF000000 or x)
val Board = c(0x2b3c60)
val Hell = Farben(c(0xffffff), c(0xf4f4f6), c(0xe8e8ed), c(0xffffff), c(0xf4f4f6), c(0x111114), c(0x5f5f69), c(0xe0e0e6), c(0x2b3c60), c(0xffffff), c(0x1f7047), c(0x8f4a0c), c(0xa92638), c(0x34548f), c(0x34548f), c(0x2b3c60),
  c(0xffffff), c(0x2b3c60), c(0x2f7a69), c(0x8a4a63), c(0x5c4f92), c(0x8f5723), c(0x5b5f6e))
val Dunkel = Farben(c(0x0b0b0e), c(0x17171c), c(0x25252d), c(0x3a3a45), c(0x22222a), c(0xf5f5f7), c(0xa5a5b0), c(0x2b2b33), c(0xaebcdc), c(0x0b0b0e), c(0x83d3a5), c(0xedbb7c), c(0xf7a3ac), c(0xaebcdc), c(0xaebcdc), c(0xaebcdc),
  c(0x0b0b0e), c(0xaebcdc), c(0x83cbb8), c(0xdfa3b8), c(0xb9aeea), c(0xe3b27f), c(0xb4b7c4), c(0xf0cc5a), c(0xf3a878))
val LocalFarben = staticCompositionLocalOf { Hell }
val F: Farben @Composable @ReadOnlyComposable get() = LocalFarben.current
@Composable fun Nacht(content: @Composable () -> Unit) = CompositionLocalProvider(LocalFarben provides F.nacht(), content = content)

@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
val Onest = FontFamily(listOf(400, 500, 600, 650, 700, 800).map { Font(R.font.onest, FontWeight(it), variationSettings = FontVariation.Settings(FontVariation.weight(it))) })

/** Text wie im CSS: px = sp, Zeilenhöhe mittig, Ziffern gleich breit. ls = letter-spacing in em. */
@Composable
fun T(text: String, modifier: Modifier = Modifier, size: Number = 16, weight: Int = 400, color: Color = F.tx, ls: Double = 0.0, lh: Double = 1.45, lines: Int = Int.MAX_VALUE, align: TextAlign = TextAlign.Start) = T(AnnotatedString(text), modifier, size, weight, color, ls, lh, lines, align)
@Composable
fun T(text: AnnotatedString, modifier: Modifier = Modifier, size: Number = 16, weight: Int = 400, color: Color = F.tx, ls: Double = 0.0, lh: Double = 1.45, lines: Int = Int.MAX_VALUE, align: TextAlign = TextAlign.Start) =
  BasicText(text, modifier.knapp(size.toFloat(), lh), style(size, weight, color, ls, lh, align), maxLines = lines, softWrap = lines != 1, overflow = if (lines == Int.MAX_VALUE) TextOverflow.Clip else TextOverflow.Ellipsis)
/** Compose kürzt die erste und letzte Zeile nicht unter die Höhe der Schrift (1.275), CSS schon: den Rest hier wegnehmen */
private fun Modifier.knapp(size: Float, lh: Double) = if (lh >= 1.275) this else layout { m, c -> val p = m.measure(c); val d = ((1.275 - lh) * size / 2).sp.roundToPx(); layout(p.width, p.height - 2 * d) { p.place(0, -d) } }
fun style(size: Number, weight: Int, color: Color, ls: Double = 0.0, lh: Double = 1.45, align: TextAlign = TextAlign.Start) = TextStyle(color = color, fontSize = size.toDouble().sp, fontWeight = FontWeight(weight), fontFamily = Onest, letterSpacing = ls.em, lineHeight = lh.em, textAlign = align,
  fontFeatureSettings = "tnum", platformStyle = PlatformTextStyle(includeFontPadding = false), lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)) 
@Composable fun Mu(text: String, modifier: Modifier = Modifier, lines: Int = Int.MAX_VALUE, size: Number = 13, align: TextAlign = TextAlign.Start) = T(text, modifier, size, color = F.mu, lines = lines, align = align)

/** Textstücke aus dem Kern: b = fett, m = grau, bad, ok */
@Composable
fun rich(a: JSONArray): AnnotatedString { val f = F; return buildAnnotatedString { a.each { p -> withStyle(when (p.optString("s")) { "b" -> SpanStyle(fontWeight = FontWeight(700)); "m" -> SpanStyle(color = f.mu, fontSize = 13.sp); "bad" -> SpanStyle(color = f.bad, fontWeight = FontWeight(700)); "ok" -> SpanStyle(color = f.ok, fontWeight = FontWeight(700)); else -> SpanStyle() }) { append(p.getString("t")) } } } }

inline fun JSONArray.each(f: (JSONObject) -> Unit) { for (i in 0 until length()) f(getJSONObject(i)) }
fun JSONArray?.list(): List<JSONObject> = if (this == null) emptyList() else List(length()) { getJSONObject(it) }

// ---- Symbole (aus js/ui.js, siehe kern/bauen.mjs) ----
object Symbole {
  private var all: Map<String, List<Path>>? = null
  fun get(ctx: android.content.Context, name: String): List<Path> {
    val m = all ?: JSONObject(ctx.assets.open("icons.json").use { it.readBytes().decodeToString() }).let { j -> j.keys().asSequence().associateWith { parse(j.getString(it)) } }.also { all = it }
    return m[name] ?: emptyList()
  }
  private val TAG = Regex("<(path|circle|rect)([^>]*)>"); private val ATT = Regex("([a-z]+)=\"([^\"]*)\"")
  fun parse(svg: String) = TAG.findAll(svg).map { m ->
    val a = ATT.findAll(m.groupValues[2]).associate { it.groupValues[1] to it.groupValues[2] }; fun n(k: String) = a[k]?.toFloat() ?: 0f
    when (m.groupValues[1]) {
      "path" -> PathParser().parsePathString(a.getValue("d")).toPath()
      "circle" -> Path().apply { addOval(Rect(Offset(n("cx"), n("cy")), n("r"))) }
      else -> Path().apply { addRoundRect(RoundRect(n("x"), n("y"), n("x") + n("width"), n("y") + n("height"), CornerRadius(n("rx")))) }
    }
  }.toList()
  private fun CornerRadius(r: Float) = androidx.compose.ui.geometry.CornerRadius(r, r)
}
@Composable
fun Symbol(name: String, size: Dp, color: Color = F.tx, modifier: Modifier = Modifier, fill: Boolean = false) {
  val ctx = LocalContext.current; val p = remember(name) { Symbole.get(ctx, name) }
  Canvas(modifier.size(size)) { scale(this.size.width / 24f, Offset.Zero) { p.forEach { if (fill) drawPath(it, color); drawPath(it, color, style = Stroke(2f, cap = StrokeCap.Round, join = StrokeJoin.Round)) } } }
}
@Composable
fun Logo(size: Dp, color: Color) = Canvas(Modifier.size(size)) {
  scale(this.size.width / 100f, Offset.Zero) {
    drawLine(color, Offset(36f, 34f), Offset(36f, 66f), 9f)
    drawPath(Path().apply { moveTo(70f, 27f); lineTo(45f, 50f); lineTo(70f, 73f) }, color, style = Stroke(9f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    drawCircle(color, 7.5f, Offset(36f, 27f), style = Stroke(6f)); drawCircle(color, 10.5f, Offset(36f, 73f))
  }
}

// ---- Bausteine ----
val Pill = RoundedCornerShape(99.dp)
/** Antippen ohne Welle; merkt sich, wo (daraus wächst die nächste Seite, farbe: Farbe der Fläche) */
@Composable fun Modifier.tap(label: String? = null, role: Role = Role.Button, farbe: Color? = null, onClick: () -> Unit): Modifier { val wo = remember { arrayOfNulls<LayoutCoordinates>(1) }
  return onPlaced { wo[0] = it }.clickable(remember { MutableInteractionSource() }, null, onClickLabel = label, role = role) { Herkunft.von(wo[0], farbe); onClick() } }
@Composable
fun Karte(modifier: Modifier = Modifier, pad: Dp = 16.dp, color: Color = F.card, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) =
  Column(modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(color).then(if (onClick != null) Modifier.tap(onClick = onClick) else Modifier).padding(pad), content = content)
/** Knopf: "" = Hauptknopf, s = ruhig, g = nur Text, x = gefährlich (roter Rand) */
@Composable
fun Knopf(text: String, kind: String = "", small: Boolean = false, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) {
  val wo = remember { arrayOfNulls<LayoutCoordinates>(1) }; val src = remember { MutableInteractionSource() }; val down by src.collectIsPressedAsState()
  val bg = when (kind) { "s" -> F.soft; "g", "x" -> Color.Transparent; else -> F.ac }; val fg = when (kind) { "s" -> F.tx; "g" -> F.link; "x" -> if (enabled) F.bad else F.mu; else -> F.acTx }
  Box((if (small) modifier.heightIn(min = 44.dp) else modifier.fillMaxWidth().heightIn(min = if (kind == "g") 44.dp else 52.dp)).graphicsLayer { val k = if (down) .97f else 1f; scaleX = k; scaleY = k; alpha = if (enabled) 1f else .5f }.clip(Pill).background(bg).then(if (kind == "x") Modifier.border(1.dp, fg, Pill) else Modifier)
    .onPlaced { wo[0] = it }.clickable(src, null, enabled, role = Role.Button) { Herkunft.von(wo[0], bg.takeIf { it.alpha > 0 }); onClick() }.padding(horizontal = if (small) 14.dp else 18.dp, vertical = if (small) 8.dp else if (kind == "g") 10.dp else 14.dp), Alignment.Center) { T(text, size = if (small) 14 else 16, weight = 600, color = fg, align = TextAlign.Center) }
}
@Composable
fun Linie(b: JSONObject, size: Number = 14, minWidth: Dp = 46.dp, pad: Dp = 8.dp, vpad: Dp = 3.dp, r: Dp = 9.dp) = Box(Modifier.widthIn(min = minWidth).clip(RoundedCornerShape(r)).background(if (F.night) Color.White else F.line(b.getString("k"))).padding(pad, vpad), Alignment.Center) { T(b.getString("t"), size = size, weight = 700, color = if (F.night) Board else F.lTx, lines = 1) }
@Composable
fun Marke(text: String, color: Color = F.tx, onClick: (() -> Unit)? = null) = if (onClick != null) Box(Modifier.heightIn(min = 44.dp).clip(Pill).background(F.soft).tap(onClick = onClick).padding(12.dp, 4.dp), Alignment.Center) { T(text, size = 13, weight = 600, color = F.link, lines = 1) }
  else Box(Modifier.clip(Pill).background(F.soft).padding(9.dp, 3.dp)) { T(text, size = 13, color = color, lines = 1) }
@Composable
fun Frueh(min: Int) = Box(Modifier.clip(Pill).background(F.warn.copy(.12f)).padding(8.dp, 1.dp).semantics { contentDescription = "$min Min. zu früh abgefahren" }) { T("−$min'", size = 12, weight = 700, color = F.warn, lines = 1) }
@Composable
fun Spaet(min: Int) = Box(Modifier.clip(Pill).background(F.bad.copy(.12f)).padding(8.dp, 1.dp)) { T("+$min'", size = 12, weight = 700, color = F.bad, lines = 1) }
/** Breite, die mit der Schrift wächst (für feste Spalten wie «an», «ab») */
@Composable fun mitSchrift(dp: Int) = (dp * androidx.compose.ui.platform.LocalDensity.current.fontScale.coerceAtLeast(1f)).dp
/** Schrift wächst mit der Einstellung des Handys mit, aber höchstens so weit, wie Platz ist */
@Composable fun Schrift(max: Float, content: @Composable () -> Unit) { val d = androidx.compose.ui.platform.LocalDensity.current; CompositionLocalProvider(androidx.compose.ui.platform.LocalDensity provides androidx.compose.ui.unit.Density(d.density, minOf(d.fontScale, max)), content = content) }
@Composable
fun Auswahl(items: List<Pair<String, String>>, on: String, onPick: (String) -> Unit) = Schrift(1.1f) { val i = items.indexOfFirst { it.first == on }; val x by animateFloatAsState(i.coerceAtLeast(0).toFloat(), if (bewegt()) tween(520, easing = SP) else snap(), label = "wahl"); val up = F.up
  Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).clip(RoundedCornerShape(32.dp)).background(F.soft).padding(4.dp).then(if (i < 0) Modifier else Modifier.drawBehind { val g = 2.dp.toPx(); val w = (size.width - g * (items.size - 1)) / items.size; val r = size.height / 2; val l = x * (w + g)
    drawIntoCanvas { cv -> val p = Paint(); p.asFrameworkPaint().apply { color = up.toArgb(); setShadowLayer(5.dp.toPx(), 0f, 1.dp.toPx(), android.graphics.Color.argb(31, 10, 10, 30)) }; cv.drawRoundRect(l, 0f, l + w, size.height, r, r, p) } }), Arrangement.spacedBy(2.dp)) {
  items.forEach { (k, l) -> val a = k == on
    Box(Modifier.weight(1f).fillMaxHeight().heightIn(min = 44.dp).clip(Pill).tap(role = Role.Tab) { onPick(k) }.semanticsOn(a), Alignment.Center) { T(l, Modifier.padding(vertical = if (" (" in l) 6.dp else 0.dp), size = 14, weight = 600, color = if (a) F.tx else F.mu, lines = 2, align = TextAlign.Center) } }
  } }
fun Modifier.semanticsOn(on: Boolean) = semantics { selected = on }
/** Ränder überstehen lassen wie negative margin (links, rechts, unten, oben in dp) */
fun Modifier.ueber(l: Int, r: Int, b: Int, t: Int = 0) = layout { m, c -> val L = l.dp.roundToPx(); val R = r.dp.roundToPx(); val p = m.measure(if (L + R == 0) c else c.copy(minWidth = c.maxWidth + L + R, maxWidth = c.maxWidth + L + R)); layout(p.width - L - R, p.height - (b + t).dp.roundToPx()) { p.place(-L, -t.dp.roundToPx()) } }
/** Weicher Schatten wie box-shadow 0 y blur rgba(10,10,30,alpha) */
fun Modifier.schatten(blur: Dp, r: Dp, y: Dp = 1.dp, alpha: Float = .12f) = drawBehind {
  drawIntoCanvas { cv -> val p = Paint(); p.asFrameworkPaint().apply { color = android.graphics.Color.TRANSPARENT; setShadowLayer(blur.toPx(), 0f, y.toPx(), android.graphics.Color.argb((alpha * 255).toInt(), 10, 10, 30)) }
    val q = minOf(r.toPx(), size.minDimension / 2); cv.drawRoundRect(0f, 0f, size.width, size.height, q, q, p) }
}
/** wachsen: der Balken füllt sich, sobald man ihn sieht (nicht bei laufenden Fahrten) */
@Composable
fun Balken(f: Double, h: Dp, bg: Color = F.ln, color: Color = F.prog, modifier: Modifier = Modifier, wachsen: Boolean = false) { val (da, sehen) = gesehen(wachsen); val k = remember { Animatable(if (da.value) 1f else 0f) }; LaunchedEffect(da.value) { if (da.value && k.value < 1f) k.animateTo(1f, tween(800, 100, SO)) }
  Box(modifier.then(sehen).fillMaxWidth().height(h).clip(RoundedCornerShape(h / 2)).background(bg)) { Box(Modifier.fillMaxHeight().fillMaxWidth(f.toFloat().coerceIn(0f, 1f)).graphicsLayer { scaleX = k.value; transformOrigin = TransformOrigin(0f, .5f) }.clip(RoundedCornerShape(h / 2)).background(color)) } }
/** Wird wahr, sobald das Element auf dem Bildschirm ist (ohne Bewegung sofort) */
@Composable
private fun gesehen(an: Boolean): Pair<State<Boolean>, Modifier> { val move = bewegt(); val da = remember { mutableStateOf(!an || !move) }; return da to if (da.value) Modifier else Modifier.onGloballyPositioned { if (!da.value && it.boundsInRoot().height > 0) da.value = true } }
/** 0 bis 1, sobald man das Element sieht (Ring, Säulen) */
@Composable
fun waechst(): Pair<State<Float>, Modifier> { val (da, sehen) = gesehen(true); val k = remember { Animatable(if (da.value) 1f else 0f) }; LaunchedEffect(da.value) { if (da.value && k.value < 1f) k.animateTo(1f, tween(1100, 120, SO)) }; return k.asState() to sehen }
private val ZAHL = Regex("^\\d[\\d'’]*(?:\\.(\\d+))?")
/** Zahl zählt hoch, sobald man sie sieht (einmal pro Öffnen der Seite) */
@Composable
fun hoch(t: String): Pair<String, Modifier> { val m = remember(t) { ZAHL.find(t) }; val v = m?.value?.replace(Regex("['’]"), "")?.toDoubleOrNull() ?: 0.0; val (da, sehen) = gesehen(v >= 5); val k = remember { Animatable(if (da.value) 1f else 0f) }; LaunchedEffect(da.value) { if (da.value && k.value < 1f) k.animateTo(1f, tween(900, easing = LinearEasing)) }
  if (m == null || k.value >= 1f) return t to sehen; val x = 1 - k.value.toDouble(); val n = java.math.BigDecimal(v * (1 - x * x * x * x)).setScale(m.groupValues[1].length, java.math.RoundingMode.HALF_UP).toPlainString(); val sep = m.value.firstOrNull { it == '\'' || it == '’' }
  val ganz = n.substringBefore('.'); return ((if (sep != null) ganz.reversed().chunked(3).joinToString("$sep").reversed() else ganz) + n.drop(ganz.length) + t.substring(m.range.last + 1)) to sehen }

/** Bewegung nur, wenn sie im Handy nicht ausgeschaltet ist */
@Composable fun bewegt(): Boolean { val ctx = LocalContext.current; return remember { android.provider.Settings.Global.getFloat(ctx.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f } }
@Composable
fun Puls(color: Color = F.ac, grow: Dp = 10.dp) {
  val k = if (bewegt()) rememberInfiniteTransition(label = "puls").animateFloat(0f, 1f, infiniteRepeatable(tween(1600, easing = LinearEasing)), label = "puls").value else 0f
  Box(Modifier.size(9.dp).drawBehind { drawCircle(color.copy(.6f * (1 - k)), size.width / 2 + grow.toPx() * k); drawCircle(color) })
}
@Composable
fun Platzhalter() {
  var da by remember { mutableStateOf(false) }; LaunchedEffect(Unit) { kotlinx.coroutines.delay(250); da = true } // nur wenn es wirklich dauert, sonst blitzt er auf
  if (!da) { Spacer(Modifier.height(92.dp)); return }
  val k = if (bewegt()) rememberInfiniteTransition(label = "laden").animateFloat(0f, 1f, infiniteRepeatable(tween(1200, easing = LinearEasing), RepeatMode.Reverse), label = "laden").value else 0f
  Box(Modifier.fillMaxWidth().height(92.dp).clip(RoundedCornerShape(24.dp)).background(androidx.compose.ui.graphics.lerp(F.card, F.soft, k)))
}

// ---- Profilbild: Anfangsbuchstabe, darüber das Bild, sobald es da ist ----
class Bilder(private val http: okhttp3.Call.Factory) {
  private val mem = object : android.util.LruCache<String, ImageBitmap>(40) {}
  fun now(key: String): ImageBitmap? = mem.get(key)
  suspend fun load(key: String, url: String): ImageBitmap? = mem.get(key) ?: withContext(Dispatchers.IO) { try { hol(key, Request.Builder().url(url).build()) } catch (e: java.io.IOException) { try { hol(key, Request.Builder().url(url).cacheControl(okhttp3.CacheControl.FORCE_CACHE).build()) } catch (e: java.io.IOException) { null } } }
  /** Ohne Netz nochmals aus dem Speicher des Handys */
  private fun hol(key: String, q: Request) = http.newCall(q).execute().use { r -> if (r.isSuccessful) r.body?.bytes()?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }?.asImageBitmap()?.also { mem.put(key, it) } else null }
}
val LocalBilder = staticCompositionLocalOf<Bilder?> { null }
val LocalProfile = compositionLocalOf { JSONObject() }
@Composable
fun Avatar(a: JSONObject, size: Dp = 38.dp, modifier: Modifier = Modifier) {
  val p = LocalProfile.current.optJSONObject(a.optString("u")); val store = LocalBilder.current; val key = p?.getString("key") ?: ""
  val img by produceState(store?.now(key), key) { value = if (p != null) store?.load(key, p.getString("url")) else null }
  Box(modifier.size(size).clip(CircleShape).background(Color.hsl(a.getInt("h").toFloat(), .28f, .42f)), Alignment.Center) {
    val b = img; if (b != null) Image(b, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else T(a.getString("i"), size = size.value * .42, weight = 700, color = Color.White)
  }
}
@Composable
fun Avatare(l: List<JSONObject>) = Row(horizontalArrangement = Arrangement.spacedBy((-12).dp)) { l.forEach { Box(Modifier.clip(CircleShape).background(F.card).padding(if (l.size > 1) 2.dp else 0.dp)) { Avatar(it) } } }
