package io.github.jao101.komposition

import android.os.SystemClock
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlinx.coroutines.launch

/** Seitenwechsel wie auf der Website (js/motion.js): Seiten wachsen aus dem angetippten Element und kehren dorthin zurück, Tabs wechseln weich, Seiten mit Zurück-Knopf lassen sich an der Kopfzeile herunterziehen. */

/** Feder als Kurve von 0 bis 1: SP antwortet auf den Finger, SO bewegt Flächen */
class Feder(private val z: Double, private val w: Double) : Easing {
  private val d = w * sqrt(1 - z * z)
  override fun transform(fraction: Float): Float { val t = fraction.toDouble(); return if (t >= 1) 1f else if (t <= 0) 0f else (1 - exp(-z * w * t) * (cos(d * t) + z * w / d * sin(d * t))).toFloat() }
}
val SP = Feder(.72, 11.0); val SO = Feder(.95, 8.5)
private val RUNTER = CubicBezierEasing(.4f, 0f, .7f, .4f)

/** Zuletzt angetipptes Element: daraus wächst die nächste Seite */
object Herkunft {
  private var rect: Rect? = null; private var farbe: Color? = null; private var at = 0L
  fun von(c: LayoutCoordinates?, f: Color? = null) { rect = c?.takeIf { it.isAttached }?.boundsInRoot()?.takeIf { it.width > 1 && it.height > 1 }; farbe = f; at = SystemClock.uptimeMillis() }
  fun nimm(): Pair<Rect, Color?>? { val r = rect?.takeIf { SystemClock.uptimeMillis() - at < 1500 }; rect = null; return r?.let { it to farbe } }
}

private fun tab(h: String) = when { h == "#/" || h == "#/rangliste" -> 0; h.startsWith("#/karte") -> 1; h == "#/fahrzeuge" -> 2; h == "#/ich" -> 3; else -> -1 }
/** Art des Wechsels: open, close, tab, soft (gleicher Bereich) oder "" (ohne Bewegung) */
fun wechsel(from: String, to: String, back: Boolean): String { val a = tab(from); val b = tab(to)
  return if (from == to || from.startsWith("#/live/") && to.startsWith("#/live/") || a == b && a == 1) "" else if (a >= 0 && a == b) "soft" else if (a >= 0 && b >= 0) "tab" else if (back || from.startsWith("#/checkin") && b >= 0) "close" else if (b >= 0) "tab" else "open" }

class Szene(var jetzt: String) {
  var alt by mutableStateOf<String?>(null); var unter by mutableStateOf<String?>(null); var nr by mutableIntStateOf(0)
  var art = ""; var von: Rect? = null; var farbe: Color? = null; var start = 0f; var t = Animatable(DAUER); private var ende = DAUER
  /** Kopfzeile wird heruntergezogen (px) */
  val zug = Animatable(0f)
  private val quelle = HashMap<String, Pair<String, Rect>>()
  fun neu(to: String, back: Boolean, move: Boolean) {
    val from = jetzt; val o = Herkunft.nimm(); jetzt = to; art = if (move) wechsel(from, to, back) else ""; start = zug.value
    if (art == "open" && o != null) quelle[to] = from to o.first else if (!back) quelle.remove(to)
    von = if (art == "open") o?.first else if (art == "close") quelle[from]?.takeIf { it.first == to }?.second else null; farbe = o?.second
    ende = if (art == "close") 470f else if (art == "tab") 460f else DAUER; alt = if (art.isEmpty() || art == "soft") null else from; unter = null; t = Animatable(if (art.isEmpty()) DAUER else 0f); nr++
  }
  val laeuft get() = t.value < ende
  suspend fun spiel() { t.animateTo(ende, tween(ende.toInt(), easing = LinearEasing)); alt = null }
  /** Fortschritt einer Teilbewegung, 0 bis 1 */
  fun k(dauer: Int, ab: Int = 0, e: Easing = SO) = e.transform(((t.value - ab) / dauer).coerceIn(0f, 1f))
  companion object { const val DAUER = 640f }
}
/** Inhalt der neuen Seite steigt auf: 0 = noch nicht da, 1 = an seinem Platz */
val LocalAuftritt = staticCompositionLocalOf<() -> Float> { { 1f } }
/** Für die Kopfzeile: Seite daran herunterziehen */
val LocalZug = staticCompositionLocalOf<Modifier> { Modifier }

private fun mix(a: Float, b: Float, k: Float) = a + (b - a) * k
private fun mix(a: Rect, b: Rect, k: Float) = Rect(mix(a.left, b.left, k), mix(a.top, b.top, k), mix(a.right, b.right, k), mix(a.bottom, b.bottom, k))

@Composable
fun Buehne(weg: Weg, seite: @Composable (String) -> Unit) {
  val holder = rememberSaveableStateHolder(); val move = bewegt(); val s = remember { Szene(weg.top) }; val co = rememberCoroutineScope(); val dp = LocalDensity.current.density; val bg = F.bg; val card = F.card
  if (s.jetzt != weg.top) { if (!weg.zurueck) holder.removeState(weg.top); s.neu(weg.top, weg.zurueck, move) } // neue Seite beginnt oben, zurück geht es dort weiter, wo man war
  LaunchedEffect(s.nr) { s.zug.snapTo(0f); if (s.laeuft) s.spiel() }
  val ziehen = rememberDraggableState { d -> co.launch { s.zug.snapTo((s.zug.value + d).coerceAtLeast(0f)) } }
  val zug = if (!move || weg.stack.size < 2) Modifier else Modifier.draggable(ziehen, Orientation.Vertical, onDragStarted = { if (!s.laeuft) s.unter = weg.stack.getOrNull(weg.stack.size - 2) }, onDragStopped = { v ->
    if (s.zug.value > 130 * dp || s.zug.value > 30 * dp && v > 500 * dp) weg.back() else { s.zug.animateTo(0f, tween(460, easing = SP)); s.unter = null } })
  Box(Modifier.fillMaxSize()) {
    listOfNotNull(s.unter, s.alt, s.jetzt).distinct().forEach { h -> key(h) {
      val neu = h == s.jetzt; val art = s.art; val unten = !neu && h == s.unter
      val z = when { unten -> 0f; art == "open" -> if (neu) 1f else 0f; neu && s.alt != null -> 0f; else -> 1f }
      val auf = remember(s.nr) { { if (h != s.jetzt || !s.laeuft) 1f else if (s.art == "open") s.k(520, if (s.von != null) 110 else 40) else if (s.art == "soft") s.k(520) else 1f } }
      Box(Modifier.fillMaxSize().zIndex(z).graphicsLayer {
        if (unten) { val k = min(1f, s.zug.value / dp / 400); scaleX = .94f + .06f * k; scaleY = scaleX }
        else if (neu && s.zug.value > 0 && !s.laeuft) translationY = s.zug.value
        else if (!neu && !s.laeuft) alpha = 0f // Bewegung fertig: die alte Seite ist noch ein Bild lang da, darf aber nicht mehr aufblitzen
        else if (s.laeuft) when {
          art == "open" && !neu -> { scaleX = mix(1f, .94f, s.k(480)); scaleY = scaleX }
          art == "open" && s.von == null -> { val k = s.k(480); translationY = 60 * dp * (1 - k); alpha = k.coerceIn(0f, 1f) }
          art == "close" && neu -> { scaleX = mix(.95f, 1f, s.k(460)); scaleY = scaleX }
          art == "close" && s.von != null -> { translationY = mix(s.start, 0f, s.k(460)); alpha = 1 - ((s.k(460) - .35f) / .65f).coerceIn(0f, 1f) }
          art == "close" -> { val k = s.k(380, 0, RUNTER); translationY = s.start + size.height * .6f * k; alpha = 1 - k }
          art == "tab" && !neu -> alpha = 1 - s.k(170, 0, LinearEasing)
          art == "tab" -> { val a = tab(s.alt ?: ""); val k = s.k(420, 40); translationX = if (a < 0) 0f else 26 * dp * (if (tab(h) > a) 1 else -1) * (1 - k); alpha = k.coerceIn(0f, 1f) }
        }
      }.drawWithContent {
        val full = Rect(0f, 0f, size.width, size.height); val von = s.von; val zieht = neu && s.zug.value > 0 && !s.laeuft
        val form = when { zieht -> full to min(34f, s.zug.value / dp / 2); !s.laeuft -> null
          art == "open" && neu && von != null -> { val k = s.k(560); mix(von, full, k) to mix(min(24f, von.minDimension / dp / 2), 30f, k) }
          art == "close" && !neu && von != null -> { val k = s.k(460); mix(full, von, k) to mix(if (s.start > 0) 34f else 0f, min(24f, von.minDimension / dp / 2), k) }
          art == "close" && !neu -> full to 34f; else -> null }
        if (form == null) drawContent() else clipPath(Path().apply { addRoundRect(RoundRect(form.first, CornerRadius(form.second.coerceAtLeast(0f) * dp))) }) {
          drawRect(bg); this@drawWithContent.drawContent(); if (art == "open" && von != null && !zieht) { val c = 1 - s.k(260, 0, LinearEasing); if (c > 0) drawRect(s.farbe ?: card, alpha = c) } }
        val dunkel = if (unten) .2f * (1 - min(1f, s.zug.value / dp / 400)) else if (!s.laeuft) 0f else if (art == "open" && !neu) .2f * s.k(480) else if (art == "close" && neu) .15f * (1 - s.k(460)) else 0f
        if (dunkel > .002f) drawRect(Color.Black, alpha = dunkel.coerceIn(0f, 1f))
      }.background(bg)) { holder.SaveableStateProvider(h) { CompositionLocalProvider(LocalAuftritt provides auf, LocalZug provides zug) { seite(h) } } }
    } }
  }
}
