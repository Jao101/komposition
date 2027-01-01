package io.github.jao101.komposition

import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.graphics.graphicsLayer
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable
private fun Oben(on: String) { val weg = LocalWeg.current; Auswahl(listOf("feed" to "Feed", "rang" to "Rangliste"), on) { weg.go(if (it == "feed") "#/" else "#/rangliste") }; Spacer(Modifier.height(12.dp)) }

/** Knopf oben rechts: alles neu laden, dreht sich so lange */
@Composable
private fun Aktualisieren() { val kern = LocalKern.current; val co = rememberCoroutineScope(); var busy by remember { mutableStateOf(false) }
  Box(Modifier.size(44.dp).clip(CircleShape).background(F.card).tap { if (!busy) co.launch { busy = true; kern.send("tick"); try { kern.call("refresh") } finally { busy = false } } }.semantics { contentDescription = "Aktualisieren" }, Alignment.Center) { if (busy) Kreisel() else Symbol("sync", 20.dp) } }

@Composable
fun FeedSeite(sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val weg = LocalWeg.current
  var scope by rememberSaveable { mutableStateOf("alle") }; var shown by rememberSaveable { mutableIntStateOf(20) }
  val d = ansicht("feed", JSONObject().put("scope", scope).put("shown", shown), 60_000); val l = ansicht("live", tick = 2000); val o = ansicht("oben", tick = 60_000)
  val life = LocalLifecycleOwner.current; LaunchedEffect(Unit) { life.repeatOnLifecycle(Lifecycle.State.RESUMED) { while (true) { kern.send("tick"); delay(10_000) } } }
  Seite("Feed", sh, band, action = { Aktualisieren() }) {
    Oben("feed")
    if (o?.optBoolean("trwl") == true) { Karte { T("Träwelling im Konto speichern", weight = 700); Mu("Deine Verbindung gilt nur auf diesem Gerät und geht beim Abmelden verloren. Im Konto gespeichert, bleibt sie auf allen deinen Geräten."); Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp)) { Knopf("Speichern", small = true) { kern.send("trwlSave") }; Knopf("Später", "s", true) { kern.send("trwlLater") } } }; Spacer(Modifier.height(12.dp)) }
    val mine = l?.optJSONObject("mine"); val da = l?.optJSONObject("da"); val others = l?.optJSONArray("others").list()
    val ex = o?.optJSONObject("exit"); val plan = o?.optJSONObject("plan")
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { ex?.let { AusstiegKarte(it) }; mine?.let { LiveKarte(it) }; da?.let { a -> Karte(onClick = { weg.go("#/live/" + a.getInt("id")) }) { Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(a.getString("t"), weight = 700); Mu("Deine Fahrt auf einen Blick") }; T("›", color = F.mu) } } }; plan?.let { p -> ReiseKarte(p) { kern.send("planGo", JSONObject().put("id", p.getInt("id")).put("i", p.getInt("i"))) } }; if (others.isNotEmpty()) Unterwegs(others, l!!.getInt("n")) }
    if (mine != null || da != null || others.isNotEmpty() || ex != null || plan != null) Spacer(Modifier.height(12.dp))
    @Composable fun zeile(icon: String, t: String, side: String, color: Color, weight: Int, hin: String) = Row(Modifier.fillMaxWidth().tap { weg.go(hin) }.heightIn(min = 44.dp).padding(horizontal = 14.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Symbol(icon, 17.dp, color); T(t, Modifier.weight(1f), size = 14, weight = weight, lines = 1); Mu(side, lines = 1) }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(F.card)) { zeile("cal", "Reise planen", "›", F.mu, 400, "#/reise")
      l?.optJSONObject("sx")?.let { x -> val me = x.getBoolean("mine"); Strich(); zeile("warn", x.getString("text"), x.getString("side"), if (me) F.warn else F.mu, if (me) 700 else 400, "#/stoerungen") } }; Spacer(Modifier.height(8.dp))
    Row(Modifier.padding(start = 2.dp, bottom = 4.dp), Arrangement.spacedBy(18.dp)) { (listOf("alle" to "Alle", "meine" to "Nur meine") + if (d?.optBoolean("follows") == true) listOf("folge" to "Folge ich") else emptyList()).forEach { (k, t) -> val a = k == scope; val line = F.ac
      Box(Modifier.heightIn(min = 44.dp).widthIn(min = 44.dp).tap { scope = k; shown = 20 }.semanticsOn(a).drawBehind { if (a) drawRect(line, Offset(0f, size.height - 2.dp.toPx()), Size(size.width, 2.dp.toPx())) }, Alignment.Center) { T(t, size = 14, weight = if (a) 700 else 400, color = if (a) F.tx else F.mu, lines = 1) } } }
    if (d == null || !d.getBoolean("loaded")) Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { Platzhalter(); Platzhalter() } else {
      if (d.getBoolean("followNone")) { Karte { Leer("Du folgst noch niemandem", "Tippe in der Rangliste auf eine Person und dann auf «Folgen». Ihre Fahrten stehen danach hier.") { Knopf("Zur Rangliste", small = true) { weg.go("#/rangliste") } } }; Spacer(Modifier.height(12.dp)) }
      val cards = d.getJSONArray("cards").list()
      if (cards.isEmpty()) Karte { Leer("Noch keine Fahrten", "Checke beim nächsten Zug ein. Hier stehen danach deine Fahrten und die deiner Kollegen.") { Knopf("Erste Fahrt einchecken", small = true) { weg.go("#/checkin") }; Einladen(); T(buildAnnotatedString { withStyle(SpanStyle(textDecoration = TextDecoration.Underline)) { append("Fahrten von Träwelling oder Viaduct übernehmen") } }, Modifier.tap { weg.go("#/umzug") }.padding(vertical = 13.dp), 13, color = F.mu, align = TextAlign.Center) } }
      else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { cards.forEach { key(it.getInt("id")) { FahrtKarte(it) } } }
      if (d.getBoolean("more")) { Spacer(Modifier.height(12.dp)); Knopf("Mehr laden", "s") { shown += 20 } }
    }
  }
}

@Composable
fun Leer(title: String, text: String, more: @Composable () -> Unit = {}) = Column(Modifier.fillMaxWidth().padding(14.dp, 28.dp), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) {
  if (title.isNotEmpty()) T(title, size = 17, weight = 700); T(text, color = F.mu, align = TextAlign.Center); Spacer(Modifier.height(4.dp)); more() }
@Composable
fun Einladen(t: String = "Kollegen einladen", modifier: Modifier = Modifier, small: Boolean = true) { val kern = LocalKern.current; val ctx = LocalContext.current; val scope = rememberCoroutineScope()
  Knopf(t, "s", small = small, modifier = modifier) { scope.launch { val r = kern.call("makeInvite"); val u = r.optString("url"); if (u.isEmpty()) kern.toasts.emit(Toast(r.optString("msg"), "", 0)) else ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Komm zu Komposition: Zugfahrten einchecken und sammeln. $u"), null)) } } }

@Composable
private fun LiveKarte(m: JSONObject) { val weg = LocalWeg.current; Nacht { Karte(color = Board, onClick = { weg.go("#/live/" + m.getInt("id")) }) {
  Row(verticalAlignment = Alignment.CenterVertically) { Puls(); Spacer(Modifier.width(6.dp)); Mu("Deine Fahrt läuft", Modifier.weight(1f)); Marke(m.getString("src")) }
  Row(Modifier.padding(top = 6.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Linie(m.getJSONObject("badge")); T(m.getString("route"), Modifier.weight(1f), weight = 700, lines = 1) }
  Balken(m.getDouble("f"), 6.dp, modifier = Modifier.padding(top = 10.dp, bottom = 6.dp)); T(rich(m.getJSONArray("state")))
  m.getString("alert").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 4.dp), weight = 600, color = F.bad) }
  val late = m.getInt("late"); val f = F
  Row(Modifier.padding(top = 4.dp)) { T(buildAnnotatedString { append("Ankunft ${m.getString("arr")} "); if (m.optBoolean("plan")) append("laut Fahrplan") else withStyle(SpanStyle(if (late > 0) f.bad else f.ok, fontWeight = FontWeight(700))) { append(if (late > 0) "+$late'" else "pünktlich") } }, Modifier.weight(1f), 13, color = F.mu); Mu("Live-Anzeige ›") }
  m.getString("mates").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(top = 6.dp)) }
} } }

@Composable
private fun Unterwegs(l: List<JSONObject>, n: Int) { val weg = LocalWeg.current; Karte { T("Gerade unterwegs · $n", Modifier.padding(bottom = 10.dp), size = 17, weight = 650, ls = -.015, lh = 1.2)
  l.forEachIndexed { i, o -> if (i > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(F.ln))
    Row(verticalAlignment = Alignment.CenterVertically) { Row(Modifier.weight(1f).tap { weg.go("#/fahrt/" + o.getInt("id")) }.padding(vertical = 10.dp), Arrangement.spacedBy(12.dp)) { Avatare(o.getJSONArray("av").list()); Column(Modifier.weight(1f)) {
      Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) { T(o.getString("names"), Modifier.weight(1f), weight = 700, lines = 1); if (o.getBoolean("gps")) Symbol("pin", 16.dp, modifier = Modifier.semantics { contentDescription = "GPS-Standort" }); o.getInt("late").let { if (it > 0) T("+$it'", weight = 700, color = F.bad) } }
      Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) { Linie(o.getJSONObject("badge")); Mu(o.getString("route"), Modifier.weight(1f), lines = 1) }
      Balken(o.getDouble("f"), 4.dp, modifier = Modifier.padding(top = 6.dp, bottom = 4.dp)); T(rich(o.getJSONArray("state")), size = 14, color = F.mu, lines = 1) } }; o.optJSONObject("herz")?.let { Box(Modifier.offset(x = 10.dp)) { Herz(it) } } } } } }

/** «Gefällt mir» einer Fahrt: { id, name, n, liked } (herz in js/views/cards.js) */
@Composable
fun Herz(h: JSONObject) { val kern = LocalKern.current; val n = h.getInt("n"); val on = h.getBoolean("liked"); Zahl("heart", n, if (on) F.ac else F.mu, "Gefällt mir, Fahrt von ${h.getString("name")}, $n", on) { kern.send("like", JSONObject().put("id", h.getInt("id"))) } }

/** Strecke: Punkt, Linie, Punkt in der Farbe der Linie */
@Composable
private fun Strecke(t: JSONObject) { val c = F.line(t.getJSONObject("badge").getString("k")); val card = F.card
  Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    Box(Modifier.width(14.dp).height(52.dp).drawBehind { val u = 1.dp.toPx(); val top = 7 * u; val h = size.height - 14 * u
      drawRoundRect(c, Offset(5 * u, top + 4 * u), Size(4 * u, h - 8 * u), CornerRadius(4 * u)); val a = Offset(7 * u, top + 5 * u); val b = Offset(7 * u, top + h - 5 * u); drawCircle(card, 7 * u, a); drawCircle(c, 5 * u, a, style = Stroke(4 * u)); drawCircle(c, 7 * u, b) })
    Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
      Halt(t.getString("from"), t.getString("dep"), -t.getInt("early")); Halt(t.getString("to"), t.getString("arr"), if (t.getString("arr").isEmpty()) 0 else t.getInt("late")) } } }
@Composable
private fun Halt(n: String, z: String, late: Int) = Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) { T(n, Modifier.weight(1f), 19, 600, ls = -.02, lh = 1.3, lines = 1); Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) { if (late > 0) Spaet(late) else if (late < 0) Frueh(-late); if (z.isNotEmpty()) T(z, size = 16, weight = 500, color = F.mu, lh = 1.3, lines = 1) } }

/** Eine Fahrt als Karte (wie tripCard in js/views/cards.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FahrtKarte(t: JSONObject) { val weg = LocalWeg.current; val kern = LocalKern.current; val id = t.getInt("id"); val wo = remember { arrayOfNulls<androidx.compose.ui.layout.LayoutCoordinates>(1) }
  Karte(Modifier.onPlaced { wo[0] = it }) {
    Column(Modifier.tap { Herkunft.von(wo[0]); weg.go("#/fahrt/$id") }) {
      Row(Modifier.padding(bottom = 14.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { t.getJSONArray("av").list().let { if (it.isNotEmpty()) Avatare(it) }
        Column(Modifier.weight(1f)) { T(t.getString("title"), weight = 700, lines = 1); Mu(t.getString("grey"), lines = 1) }; Linie(t.getJSONObject("badge")) }
      Strecke(t) }
    t.getString("note").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 8.dp), 15) }
    t.getString("mates").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(top = 8.dp)) }
    t.optJSONObject("with")?.let { w -> FlowRow(Modifier.padding(top = 8.dp)) { Mu("mit "); val l = w.getJSONArray("list").list(); l.forEachIndexed { i, o -> T(buildAnnotatedString { withStyle(SpanStyle(textDecoration = TextDecoration.Underline)) { append(o.getString("t")) } }, Modifier.tap { weg.go("#/fahrt/" + o.getInt("id")) }, 13, color = F.mu); if (i < l.lastIndex) Mu(", ") }; Mu(w.getString("end")) } }
    Row(Modifier.padding(top = 4.dp).ueber(0, 0, 8), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
      FlowRow(Modifier.weight(1f), Arrangement.spacedBy(9.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        t.getJSONArray("tags").list().forEach { g -> val v = g.optString("v"); Etikett(g.getString("t"), if (v.isEmpty()) null else ({ weg.go("#/fahrzeug/" + android.net.Uri.encode(v)) })); g.optString("more").let { if (it.isNotEmpty()) Etikett(it) } }
        if (t.getString("arr").isEmpty() && t.getInt("late") > 0) Spaet(t.getInt("late")) }
      if (t.getBoolean("wait")) Mu("wird noch gesendet") else Row(Modifier.offset(x = 10.dp)) { val liked = t.getBoolean("liked")
        Zahl("heart", t.getInt("likes"), if (liked) F.ac else F.mu, "Gefällt mir, ${t.getInt("likes")}", liked) { kern.send("like", JSONObject().put("id", id)) }
        Zahl("chat", t.getInt("comments"), F.mu, "Kommentare, ${t.getInt("comments")}", false) { weg.go("#/fahrt/$id") } } }
  } }
@Composable
private fun Etikett(t: String, onClick: (() -> Unit)? = null) = Box(if (onClick != null) Modifier.heightIn(min = 44.dp).tap(onClick = onClick) else Modifier, Alignment.Center) { T(t, size = 13, weight = 500, color = F.mu, lines = 1) }
@Composable
private fun Zahl(icon: String, n: Int, color: Color, label: String, on: Boolean, onClick: () -> Unit) = Row(Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).tap(onClick = onClick).semantics(true) { contentDescription = label }.padding(10.dp, 8.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Symbol(icon, 18.dp, color, fill = on); T("$n", size = 14, weight = if (on) 700 else 400, color = color) }

@Composable
fun RangSeite(sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val weg = LocalWeg.current; var period by rememberSaveable { mutableStateOf("30") }; val net = period == "netz"
  var asked by remember { mutableIntStateOf(0) }; LaunchedEffect(period) { if (net) { kern.call("net"); asked++ } }
  val d = ansicht("rang", JSONObject().put("period", if (net) "netz" else period.toInt()).put("n", asked))
  Seite("Rangliste", sh, band, action = { Aktualisieren() }) {
    Oben("rang"); Auswahl(listOf("7" to "7 Tage", "30" to "30 Tage", "0" to "Ewig", "netz" to "Schweiz"), period) { period = it }; Spacer(Modifier.height(12.dp))
    if (d == null) { Platzhalter(); return@Seite }; val net = d.getString("period") == "netz" // bis die neue Liste da ist, bleibt die alte stehen
    val rows = d.optJSONArray(if (net) "net" else "rows"); val l = rows.list()
    Karte(pad = 0.dp) {
      when { net && rows == null -> Leer("", "Das Bahnnetz konnte nicht geladen werden."); net && d.optBoolean("busy") -> Mu("Wird berechnet …", Modifier.padding(16.dp, 13.dp)); l.isEmpty() -> Leer("", if (net) "Noch keine öffentlichen Zugfahrten in der Schweiz." else "Noch keine Fahrten in diesem Zeitraum.") }
      l.forEachIndexed { i, x -> if (i > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(F.ln))
        Column(Modifier.fillMaxWidth().tap { weg.go((if (net) "#/netz/" else "#/profil/") + x.getString("id")) }.padding(16.dp, 13.dp)) { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { T("${i + 1}.", Modifier.width(28.dp), weight = 700, color = F.mu); Avatar(x.getJSONObject("av")); Column(Modifier.weight(1f)) { T(x.getString("name"), weight = 700, lines = 1); Mu(x.getString("sub"), lines = 1) }; T(x.getString("val"), weight = 700) }
          Balken(x.getDouble("f"), 6.dp, F.soft, if (net) Color(0xFF0F9D8A) else F.prog, Modifier.padding(top = 4.dp), true) } } }
    Mu(if (net) "Wer hat am meisten vom Schweizer Bahnnetz gefahren? Hier zählen nur öffentliche Fahrten." else "Punkte wie bei Träwelling: voll von 20 Min. vor Abfahrt bis 10 Min. nach Ankunft, ein Viertel bis eine Stunde davor oder danach, nachträglich 1 Punkt.", Modifier.padding(vertical = 13.dp))
  }
}
