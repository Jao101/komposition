package io.github.jao101.komposition.beta

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.json.JSONObject

/** Einführung öffnen (aus den Einstellungen) */
val LocalTour = staticCompositionLocalOf<() -> Unit> { {} }

/** Einführung (wie js/tour.js). zu(Seite): fertig, übersprungen oder etwas zum Einrichten gewählt */
@Composable
fun Einfuehrung(zu: (String) -> Unit) { val v = ansicht("einfuehrung") ?: return; val s = v.liste("steps"); val co = rememberCoroutineScope(); val p = rememberPagerState { s.size }; val i = p.currentPage; val last = i == s.lastIndex; val move = bewegt(); val ctx = LocalContext.current; val hoch = LocalConfiguration.current.screenHeightDp.dp
  val go = { n: Int -> co.launch { if (move) p.animateScrollToPage(n) else p.scrollToPage(n) }; Unit }
  BackHandler { if (i > 0) go(i - 1) else zu("") }; Statusleiste(false)
  Box(Modifier.fillMaxSize().background(F.card).tap(role = androidx.compose.ui.semantics.Role.Image) {}) {
    Column(Modifier.fillMaxSize().navigationBarsPadding()) {
      HorizontalPager(p, Modifier.weight(1f).fillMaxWidth()) { n -> val x = s[n]; val end = n == s.lastIndex
        Column(Modifier.fillMaxSize()) {
          Column(Modifier.weight(1f).fillMaxWidth().background(Board).statusBarsPadding().padding(start = 20.dp, end = 20.dp, top = 54.dp, bottom = 22.dp).clearAndSetSemantics {}, Arrangement.spacedBy(12.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Bild(x.getString("pic"), v) }
          Column(Modifier.heightIn(min = 218.dp, max = maxOf(218.dp, hoch * .62f)).fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 24.dp, end = 24.dp, top = 22.dp, bottom = 4.dp)) {
            T(x.getString("t"), Modifier.padding(bottom = 8.dp).semantics { heading() }, 24, 700, ls = -.025, lh = 1.2)
            if (!end) { T(x.getString("d"), size = 17); x.getString("more").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 10.dp), 15, color = F.mu) } } else { val t = v.liste("todo").toMutableList().apply { if (!androidx.core.app.NotificationManagerCompat.from(ctx).areNotificationsEnabled()) add(indexOfFirst { it.getString("href").startsWith("#/einstellungen") }.let { if (it < 0) size else it }, JSONObject().put("t", "Mitteilungen einschalten").put("d", "Verspätung, Gleisänderung und gleich da").put("href", "#/einstellungen")) }
              T(if (t.isEmpty()) "Alles ist eingerichtet. Gute Fahrt!" else "Das kannst du gleich noch einrichten. Es geht auch später in den Einstellungen.", size = 17)
              if (t.isNotEmpty()) Column(Modifier.padding(vertical = 12.dp).fillMaxWidth().clip(RoundedCornerShape(24.dp)).border(1.dp, F.ln, RoundedCornerShape(24.dp))) { t.forEachIndexed { k, o -> if (k > 0) Strich(); Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).tap { zu(o.getString("href")) }.padding(14.dp, 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(o.getString("t"), weight = 700); Mu(o.getString("d")) }; T("›", color = F.mu) } } } } } } }
      Column(Modifier.padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 18.dp)) {
        Row(Modifier.fillMaxWidth().padding(bottom = 14.dp).semantics { contentDescription = "Schritt ${i + 1} von ${s.size}" }, Arrangement.spacedBy(7.dp, Alignment.CenterHorizontally)) { s.indices.forEach { Box(Modifier.size(if (it == i) 22.dp else 7.dp, 7.dp).clip(Pill).background(if (it == i) F.ac else F.mu.copy(.35f))) } }
        Knopf(if (last) "Los geht's" else if (i > 0) "Weiter" else "Zeig mir die App") { if (last) zu("") else go(i + 1) } } }
    Row(Modifier.fillMaxWidth().statusBarsPadding().padding(start = 8.dp, end = 8.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) { if (i > 0) Box(Modifier.size(44.dp).tap { go(i - 1) }.semantics { contentDescription = "Schritt zurück" }, Alignment.Center) { Symbol("back", 22.dp, Color.White) }; Spacer(Modifier.weight(1f)); if (!last) Box(Modifier.heightIn(min = 44.dp).tap { zu("") }.padding(horizontal = 10.dp), Alignment.Center) { T("Überspringen", weight = 600, color = Color.White) } }
  }
}

// ---- Bilder: nachgebaute Ausschnitte der App ----
private fun ln(k: String, t: String) = JSONObject().put("k", k).put("t", t)
@Composable private fun Bildkarte(pad: Dp = 14.dp, color: Color = F.card, content: @Composable ColumnScope.() -> Unit) = Column(Modifier.widthIn(max = 340.dp).fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(color).padding(pad), content = content)
@Composable
private fun ColumnScope.Bild(pic: String, v: JSONObject) { when (pic) {
  "hello" -> { Box(Modifier.size(76.dp).clip(RoundedCornerShape(22.dp)).background(Color.White), Alignment.Center) { Logo(76.dp, Board) }; Luft(14); BoxWithConstraints(Modifier.widthIn(max = 520.dp).fillMaxWidth()) { val w = minOf(maxWidth + 40.dp, 520.dp); Canvas(Modifier.requiredWidth(w).height(w * 74f / 412f)) { zug() } } }
  "checkin" -> { Bildkarte(0.dp) { listOf(listOf("17:06", "s", "S 40", "Einsiedeln", "6"), listOf("17:07", "ir", "IR 32", "St. Gallen", "5"), listOf("17:09", "s", "S 7", "Winterthur", "1")).forEachIndexed { i, r -> if (i > 0) Strich(); Row(Modifier.fillMaxWidth().background(if (i == 1) F.info.copy(.1f) else Color.Transparent).padding(14.dp, 11.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { T(r[0], size = 15, weight = 700); Linie(ln(r[1], r[2]), minWidth = 54.dp); T(r[3], Modifier.weight(1f), 15, 700); Mu("Gl. ${r[4]}") } } }
    Box(Modifier.ueber(0, 0, 0, 30).size(58.dp).clip(CircleShape).background(Board).padding(4.dp).clip(CircleShape).background(Color(0xFF40609F)), Alignment.Center) { Symbol("plus", 28.dp, Color.White) } }
  "live" -> Nacht { Bildkarte(18.dp, Color(0xFF374A73)) { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Linie(ln("ic", "IC 3")); T("nach Chur", size = 15, weight = 700) }; T("Nächster Halt", Modifier.padding(top = 16.dp), 13, color = Color.White.copy(.75f)); T("Sargans", Modifier.padding(top = 2.dp, bottom = 8.dp), 42, 700, ls = -.045, lh = 1.05)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { T("14:13", size = 15); T("in 4 Min.", size = 15, weight = 700); Box(Modifier.clip(RoundedCornerShape(8.dp)).background(Color.White).padding(9.dp, 1.dp)) { T("Gleis 4", size = 15, weight = 700, color = Board) } }
    Balken(.68, 7.dp, Color.White.copy(.2f), modifier = Modifier.padding(top = 14.dp, bottom = 12.dp)); Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(.18f))); Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(5.dp), Alignment.CenterVertically) { T("Anschluss", size = 15); Linie(ln("s", "S 4")); T("Buchs SG", size = 15); T("5 Min.", size = 15, weight = 700) } } }
  "train" -> Bildkarte { Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { listOf("A", "B", "C", "D").forEach { Mu(it, Modifier.weight(1f), align = TextAlign.Center) } }
    Row(Modifier.padding(vertical = 14.dp), Arrangement.spacedBy(4.dp)) { listOf("1", "1/2", "2", "2").forEachIndexed { i, t -> val r = RoundedCornerShape(if (i == 0) 18.dp else 6.dp, if (i == 3) 18.dp else 6.dp, 6.dp, 6.dp); val on = i == 2; Box(Modifier.weight(1f), Alignment.TopCenter) { Box(Modifier.fillMaxWidth().clip(r).background(if (on) F.tx else Color.Transparent).border(1.dp, F.ln, r).padding(vertical = 12.dp), Alignment.Center) { T(t, size = 15, weight = 700, color = if (on) F.card else F.tx) }; if (on) Box(Modifier.offset(y = (-11).dp).clip(RoundedCornerShape(8.dp)).background(Board).padding(horizontal = 8.dp)) { T("Du", size = 12, weight = 700, color = Color.White) } } } }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Symbol("check", 26.dp, F.ok); Column { T("511 020", size = 15, weight = 700); Mu("KISS · neu in deiner Sammlung") } } }
  "map" -> { val b = remember { v.getString("box").split(" ").map { it.toFloat() } }; val offen = remember { PathParser().parsePathString(v.getString("open")).toPath() }; val gefahren = remember { PathParser().parsePathString(v.getString("driven")).toPath() }
    Canvas(Modifier.widthIn(max = 440.dp).weight(1f, false).aspectRatio(b[2] / b[3])) { scale(size.width / b[2], Offset.Zero) { translate(-b[0], -b[1]) { drawPath(offen, Color(0xFF6D80AA), style = Stroke(.9f, cap = StrokeCap.Round, join = StrokeJoin.Round)); drawPath(gefahren, Color(0xFFDFE7FB), style = Stroke(2.2f, cap = StrokeCap.Round, join = StrokeJoin.Round)) } } }
    Row(horizontalArrangement = Arrangement.spacedBy(18.dp)) { listOf("gefahren" to 0xFFDFE7FB, "noch offen" to 0xFF6D80AA).forEach { (t, c) -> Row(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(18.dp, 4.dp).clip(Pill).background(Color(c))); T(t, size = 13, color = Color.White) } } } }
  "social" -> Bildkarte { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Avatar(JSONObject().put("i", "M").put("h", 300).put("u", "")); Column(Modifier.weight(1f)) { T("Mia", size = 15, weight = 700); Mu("Heute · SBB") }; Mu("14 P.") }
    Row(Modifier.padding(top = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Linie(ln("ic", "IC 1")); T("Bern → Zürich HB", size = 15, weight = 700) }; T("Oberdeck!", Modifier.padding(vertical = 8.dp), 15)
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) { Symbol("heart", 20.dp, F.mu); Mu("3"); Symbol("chat", 20.dp, F.mu); Mu("1"); Spacer(Modifier.weight(1f)); Box(Modifier.clip(Pill).background(F.info.copy(.1f)).padding(10.dp, 3.dp)) { T("Zusammen unterwegs", size = 13, weight = 600, color = F.info, lines = 1) } } }
  "more" -> Bildkarte(0.dp) { listOf(listOf("cal", "Reise planen", "Unter dem Plus"), listOf("warn", "Störungen im öV", "Oben im Feed"), listOf("ticket", "Abos und Kosten", "Unter «Ich»"), listOf("trophy", "Dein Jahr ${v.getString("year")}", "Unter «Ich»")).forEachIndexed { i, r -> if (i > 0) Strich(); Row(Modifier.padding(14.dp, 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Symbol(r[0], 20.dp); T(r[1], Modifier.weight(1f), 15, 700, lines = 1); Mu(r[2], lines = 1) } } }
  else -> Box(Modifier.size(96.dp).clip(CircleShape).background(Color(0xFF1F7047)), Alignment.Center) { Symbol("check", 52.dp, Color.White) }
} }

private fun pfad(d: String) = PathParser().parsePathString(d).toPath()
private val KASTEN = listOf(pfad("M30 0H100V46H4Q-2 46 2 34L12 12Q18 0 30 0Z"), pfad("M0 0H100V46H0Z"), pfad("M0 0H70Q82 0 88 12L98 34Q102 46 96 46H0Z"))
private val STREIFEN = listOf(pfad("M6 34H100V46H4Q0 46 2 37Z"), pfad("M0 34H100V46H0Z"), pfad("M0 34H98Q101 46 96 46H0Z"))
private val FRONT = listOf(pfad("M14 14H26V26H8Z"), null, pfad("M74 14H86L92 26H74Z"))
/** Zug mit vier Wagen auf dem Gleis (412 × 74) */
private fun DrawScope.zug() = scale(size.width / 412f, Offset.Zero) {
  drawLine(Color(0xFF5B6F96), Offset(0f, 57f), Offset(412f, 57f), 3f); drawLine(Color(0xFF3A4C70), Offset(0f, 64f), Offset(412f, 64f), 5f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(9f, 9f)))
  listOf(2f to 0, 104f to 1, 206f to 1, 308f to 2).forEach { (x, k) -> translate(x) { drawPath(KASTEN[k], Color.White); drawPath(STREIFEN[k], Color(0xFF8FA6D6)); listOf(listOf(34f, 56f, 78f), listOf(8f, 31f, 54f, 77f), listOf(6f, 28f, 50f))[k].forEach { drawRoundRect(Board, Offset(it, 10f), Size(16f, 14f), CornerRadius(3f)) }; FRONT[k]?.let { drawPath(it, Board) }; drawCircle(Color(0xFF0B1222), 5f, Offset(24f, 49f)); drawCircle(Color(0xFF0B1222), 5f, Offset(76f, 49f)) } }
}
