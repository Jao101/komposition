package io.github.jao101.komposition

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONObject

/** Reisen: Verbindung suchen, speichern, gespeicherte ansehen (wie js/views/plan.js). link: aus einer Mitteilung («einchecken/7/0», «ersatz/7/1/…»), führt gleich weiter */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReiseSeite(link: String, sh: JSONObject, band: Boolean) { val kern = LocalKern.current; val weg = LocalWeg.current
  val edit = link == "suchen"
  LaunchedEffect(link) { if (link.isNotEmpty() && !edit) { val hin = kern.call("plLink", JSONObject().put("link", link)).optString("go"); weg.statt("#/reise"); if (hin.isNotEmpty()) weg.go(hin) } }
  val co = rememberCoroutineScope(); val focus = LocalFocusManager.current; val v = ansicht("reise", JSONObject().put("edit", edit), 30_000)
  LaunchedEffect(v) { if (edit && v?.optBoolean("weg") == true) weg.back() }
  Seite(if (edit) "Reise ändern" else "Reisen", sh, band, back = true) { val rolle = LocalRolle.current; if (!edit) ReiseWahl("re"); if (v == null || (link.isNotEmpty() && !edit) || v.getBoolean("weg")) { Platzhalter(); return@Seite }
    var von by rememberSaveable { mutableStateOf(v.getString("from")) }; var nach by rememberSaveable { mutableStateOf(v.getString("to")) }; var ueber by rememberSaveable { mutableStateOf(v.getString("via")) }; var mitUeber by rememberSaveable { mutableStateOf(false) }; var bleibt by rememberSaveable { mutableStateOf(v.getInt("stay").toString()) }; var eigen by rememberSaveable { mutableStateOf(false) }; var tag by rememberSaveable { mutableStateOf(v.getString("date")) }; var zeit by rememberSaveable { mutableStateOf(v.getString("time")) }; var an by rememberSaveable { mutableStateOf(v.getBoolean("arr")) }; val busy = v.getBoolean("busy"); var sucht by remember { mutableStateOf(false) }
    val ersatz = v.optJSONObject("swap"); val geteilt = v.optJSONObject("shared"); val frei = ersatz == null && geteilt == null
    var voll by rememberSaveable { mutableStateOf(v.getInt("fill")) }; LaunchedEffect(v.getInt("fill")) { if (v.getInt("fill") != voll) { voll = v.getInt("fill"); von = v.getString("from"); nach = v.getString("to"); ueber = v.getString("via"); bleibt = v.getInt("stay").toString(); tag = v.getString("date"); zeit = v.getString("time"); an = false } } // Ersatz, geteilte Reise oder Rückreise
    LaunchedEffect(Unit) { if (von.isBlank() && frei) { val n = kern.call("plNear", JSONObject().put("auto", true)).optString("name"); if (n.isNotEmpty() && von.isBlank()) von = n } } // nur, wenn der Standort schon erlaubt ist
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      if (!v.getBoolean("ok")) Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(F.warn.copy(.14f)).padding(16.dp, 11.dp)) { T("Reisen speichern ist noch nicht eingerichtet. Suchen geht schon.", size = 14) }
      if (ersatz != null && edit) Karte { T(ersatz.getString("t"), weight = 700); Mu(if (busy) "Sucht Verbindungen …" else ersatz.getString("sub"), Modifier.padding(top = 4.dp)); Luft(10)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { if (v.getBoolean("day")) Column(Modifier.weight(1f)) { Datum("Datum", tag) { tag = it } }; Column(Modifier.weight(1f)) { Zeit("Zeit", zeit) { zeit = it } } }
        Luft(12); Knopf(if (busy) "Sucht …" else "Verbindungen suchen", enabled = !busy) { kern.send("plEditSearch", JSONObject().put("date", tag).put("time", zeit)) }; Luft(8); Knopf("Reise behalten", "s", true) { weg.back() } }
      else if (ersatz != null) Karte { T(ersatz.getString("t"), weight = 700); Mu(if (busy) "Sucht Verbindungen …" else ersatz.getString("sub"), Modifier.padding(top = 4.dp)); Luft(10); Knopf("Reise behalten", "s", true) { kern.send("plKeep") } }
      if (geteilt != null) Karte { T(geteilt.getString("t"), weight = 700); Mu(geteilt.getString("sub"), Modifier.padding(top = 4.dp)); Luft(10); Knopf("Andere Verbindung suchen", "s", true) { kern.send("plOther") } }
      if (frei) v.liste("saved").forEach { g -> Column { Abschnitt(g.getString("t"), true); Liste(g.liste("L").map { x -> { Gespeichert(x) } }) } }
      if (frei) Karte { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Bottom) { Column(Modifier.weight(1f)) { OrtFeld("Von", von, "Bahnhof") { von = it } }; Box(Modifier.size(40.dp, 46.dp).tap("Von und Nach tauschen") { val x = von; von = nach; nach = x }.semantics { contentDescription = "Von und Nach tauschen" }, Alignment.Center) { T("⇅", size = 18, weight = 600, color = F.mu) } }
        OrtFeld("Nach", nach, "Bahnhof") { nach = it }
        val offen = mitUeber || ueber.isNotEmpty(); if (offen) OrtFeld("Über", ueber, "Bahnhof (freiwillig)") { ueber = it; mitUeber = true }
        val r = v.getJSONArray("recent"); if (r.length() > 0 || von.isBlank() || !offen) FlowRow(Modifier.padding(top = 8.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) {
          if (von.isBlank()) Chip(if (sucht) "Sucht Standort …" else "Start in der Nähe") { if (!sucht) { sucht = true; co.launch { val a = kern.call("plNear"); sucht = false; val n = a.optString("name"); if (n.isNotEmpty()) { if (von.isBlank()) von = n } else a.optString("msg").let { if (it.isNotEmpty()) kern.toasts.emit(Toast(it, "", 0)) } } } }
          if (!offen) Chip("Zwischenhalt") { mitUeber = true }
          for (i in 0 until r.length()) Chip(r.getString(i)) { if (von.isBlank()) von = r.getString(i) else nach = r.getString(i) } }
        if (offen) { val wahl = listOf("0" to "Ohne", "15" to "15 Min.", "30" to "30 Min.", "60" to "1 Std."); val selbst = eigen || wahl.none { it.first == bleibt }
          Mu("Aufenthalt dort", Modifier.padding(top = 12.dp, bottom = 6.dp)); FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { wahl.forEach { (m, t) -> Chip(t, !selbst && bleibt == m) { eigen = false; bleibt = m } }; Chip("Eigene Dauer", selbst) { eigen = true } }
          if (selbst) Feld("Minuten", if (bleibt == "0") "" else bleibt, { x -> bleibt = x.filter(Char::isDigit).take(3).ifEmpty { "0" } }, KeyboardType.Number) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Bottom) { Column(Modifier.weight(1f)) { Datum("Datum", tag) { tag = it } }; Column(Modifier.weight(.85f)) { Zeit("Zeit", zeit) { zeit = it } }; Box(Modifier.width(88.dp)) { Auswahl(listOf("0" to "Ab", "1" to "An"), if (an) "1" else "0") { an = it == "1" } } }
        Luft(12); Knopf(if (busy) "Sucht …" else "Verbindungen suchen", enabled = !busy) { focus.clearFocus(); co.launch { val a = kern.call("plSearch", JSONObject().put("from", von).put("to", nach).put("via", ueber).put("stay", bleibt.toIntOrNull() ?: 0).put("date", tag).put("time", zeit).put("arr", an)); val m = a.optString("msg"); if (m.isNotEmpty()) kern.toasts.emit(Toast(m, "", 0)) else { von = a.optString("from", von); nach = a.optString("to", nach); ueber = a.optString("via", ueber) } } }
        T("Speichere deine Reise. Mit Mitteilungen erfährst du Ausfall, Verspätung und neues Gleis schon vor der Abfahrt. Danach checkst du im Feed mit einem Tipp ein.", Modifier.padding(top = 8.dp), 12, color = F.mu) }
      if (frei) Abos(v.getJSONObject("abo"))
      v.getString("err").let { if (it.isNotEmpty()) Karte { Leer("", it) } }
    }
    if (!v.isNull("res")) { Abschnitt("Verbindungen"); val mehr = v.getString("more")
      @Composable fun weitere(dir: Int, w: String, t: String, end: Boolean) = Box(Modifier.fillMaxWidth().heightIn(min = 44.dp).then(if (mehr.isEmpty() && !end) Modifier.tap { kern.send("plMore", JSONObject().put("dir", dir)) } else Modifier), Alignment.Center) { T(if (mehr == w) "Sucht …" else t, size = 14, weight = 600, color = if (end) F.mu else F.link) }
      if (v.liste("res").isNotEmpty()) weitere(-1, "vor", "Frühere", v.getBoolean("end1")); Liste(v.liste("res").map { x -> { Treffer(x, v.getBoolean("ok"), if (edit) "Diese Verbindung nehmen" else if (ersatz != null) "Reise ersetzen" else "Reise speichern") } }); if (v.liste("res").isNotEmpty()) weitere(1, "nach", "Spätere", v.getBoolean("end2"))
       T(v.getString("note"), Modifier.padding(start = 2.dp, end = 2.dp, top = 10.dp), 12, color = F.mu) }
  }
}
@Composable private fun Treffer(x: JSONObject, ok: Boolean, sichern: String) = Column { val kern = LocalKern.current; val weg = LocalWeg.current; val rolle = LocalRolle.current; val k = JSONObject().put("k", x.getInt("k")); var busy by remember { mutableStateOf(false) }; val co = rememberCoroutineScope()
  Row(Modifier.fillMaxWidth().tap { kern.send("plOpen", k) }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { val rot = F.bad; T(buildAnnotatedString { fun plus(d: Int) { if (d > 0) withStyle(SpanStyle(color = rot)) { append(" +$d") } }; append(x.getString("dep")); plus(x.getInt("d1")); append(" → ${x.getString("arr")}"); plus(x.getInt("d2")) }, weight = 700); Mu(x.getString("sub")); x.getString("warn").let { if (it.isNotEmpty()) T(it, size = 13, weight = 600, color = if (x.getBoolean("bad")) F.bad else F.warn) } }
    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) { Marken(x.liste("badges")); x.getString("neu").let { if (it.isNotEmpty()) T(it, size = 13, weight = 600, color = NEUGRUEN, lines = 1) }; val p = x.getString("price"); T(p, size = if (p == "Preis unbekannt") 13 else 14, weight = if (p == "Preis unbekannt") 400 else 600, color = if (p == "Preis unbekannt") F.mu else F.tx, lines = 1) } }
  if (x.getBoolean("open")) Column(Modifier.padding(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 12.dp)) { x.liste("legs").forEachIndexed { i, l -> if (i > 0) Strich(); l.getString("stay").let { if (it.isNotEmpty()) { T(it, Modifier.padding(vertical = 10.dp), 14, 600); Strich() } }; Abschnittszug(l) }; Luft(8); Knopf(sichern, enabled = ok && !busy) { busy = true; co.launch { val n = kern.call("plSave", k).optInt("id"); busy = false; if (n > 0) weg.reise("#/reise/$n") else if (sichern == "Reise speichern") rolle?.animateScrollTo(0) } } } }
/** Linien eines Treffers, höchstens drei nebeneinander */
@Composable private fun Marken(l: List<JSONObject>) = Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) { l.chunked(3).forEach { r -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { r.forEach { Linie(it) } } } }
@Composable private fun Abschnittszug(l: JSONObject) = Column { var open by rememberSaveable { mutableStateOf(false) }; val mu = F.mu; val b = SpanStyle(fontWeight = FontWeight(700)); val g = SpanStyle(color = mu, fontSize = 13.sp)
  @Composable fun halt(t: String, n: String, gl: String) = T(buildAnnotatedString { withStyle(b) { append(t) }; append(" $n"); if (gl.isNotEmpty()) withStyle(g) { append(" Gl. $gl") } }, lines = 1)
  Row(Modifier.padding(vertical = 8.dp), Arrangement.spacedBy(10.dp)) { Linie(l.getJSONObject("badge")); Column(Modifier.weight(1f)) { if (l.getBoolean("gone")) T("Fällt aus", size = 14, weight = 700, color = F.bad); halt(l.getString("dep"), l.getString("from"), l.getString("pl")); l.getString("neu").let { if (it.isNotEmpty()) T("Neu Gleis $it", size = 13, weight = 700, color = F.bad) }; halt(l.getString("arr"), l.getString("to"), l.getString("plArr")); Mu("Richtung ${l.getString("dir")}", lines = 1, size = 13) }; if (l.getBoolean("done")) T("✓", color = F.ok) }
  val m = l.liste("mid"); if (m.isNotEmpty()) { Row(Modifier.heightIn(min = 40.dp).tap { open = !open }, verticalAlignment = Alignment.CenterVertically) { Dreieck(open, F.link); T("${m.size} ${if (m.size == 1) "Zwischenhalt" else "Zwischenhalte"}", size = 14, color = F.link) }
    if (open) m.forEach { h -> Strich(); Row(Modifier.padding(vertical = 6.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { T(h.getString("n"), Modifier.weight(1f), 14); Column { listOf("an", "ab").forEach { k -> val t = h.getString(k); if (t.isNotEmpty()) Row { Mu(k, Modifier.width(mitSchrift(22)), lines = 1); T(t, size = 14, lh = 1.35) } } } } }; if (open) Luft(8) } }
/** Gespeicherte Reise in der Liste: tippen öffnet sie */
@OptIn(ExperimentalLayoutApi::class)
@Composable private fun Gespeichert(p: JSONObject) = Column { val weg = LocalWeg.current; val kern = LocalKern.current
  Column(Modifier.fillMaxWidth().tap { weg.go("#/reise/" + p.getInt("id")) }.padding(16.dp, 13.dp)) { T(p.getString("t"), weight = 700); Mu(p.getString("sub"))
    FlowRow(Modifier.padding(top = 8.dp), Arrangement.spacedBy(12.dp), Arrangement.spacedBy(6.dp)) { FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { p.liste("badges").forEach { Linie(it) } }; Stand(p.getJSONObject("sum")) } }
  if (p.getInt("go") >= 0) Box(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 14.dp)) { Knopf("Einchecken") { kern.send("planGo", JSONObject().put("id", p.getInt("id")).put("i", p.getInt("go"))) } } }
@Composable private fun ton(k: String) = when (k) { "ok" -> F.ok; "warn" -> F.warn; "bad" -> F.bad; else -> F.mu }
/** Eine Zeile, wie es um die Reise steht (wie sumLine) */
@Composable private fun Stand(s: JSONObject) { val t = s.getString("t"); if (t.isNotEmpty()) T(t, size = 14, weight = 600, color = ton(s.getString("k"))) }

/** Eine gespeicherte Reise: Ablauf mit Live-Stand, Umsteigen und Wagenreihung (wie js/views/reise.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReisePlanSeite(id: Int, sh: JSONObject, band: Boolean) { val kern = LocalKern.current; val weg = LocalWeg.current; val co = rememberCoroutineScope(); val ctx = androidx.compose.ui.platform.LocalContext.current; val arg = JSONObject().put("id", id); val v = ansicht("reiseplan", arg, 30_000)
  LaunchedEffect(v) { if (v?.optBoolean("weg") == true && weg.top == "#/reise/$id") { if (!v.optBoolean("still")) kern.toasts.emit(Toast("Diese Reise gibt es nicht mehr.", "", 0)); weg.statt("#/reise") } }
  Seite("Reise", sh, band, back = true) { if (v == null || v.getBoolean("weg")) { Platzhalter(); return@Seite }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Karte { T(v.getString("t"), Modifier.semantics { heading() }, 22, 700, ls = -.02, lh = 1.25); Mu(v.getString("sub")); Stand(v.getJSONObject("sum"))
        v.getString("swap").let { if (it.isNotEmpty()) { Luft(12); Knopf("Andere Verbindung suchen") { weg.go("#/reise/$it") } } }
        if (v.getBoolean("edit")) { Luft(12); Knopf("Reise ändern", "s", true) { co.launch { if (kern.call("plEdit", arg).optBoolean("ok")) weg.go("#/reise/suchen") } }; Luft(12)
          val a = v.getJSONObject("auto"); Schalter(a.getString("t"), a.getString("sub"), a.getBoolean("on")) { kern.send("plAuto", JSONObject().put("id", id).put("on", it)) } } }
      Karte { v.liste("legs").forEach { l -> key(l.getInt("i")) { Zugteil(l, id) }; val c = l.getJSONObject("change"); c.getString("t").let { if (it.isNotEmpty()) T(it, Modifier.padding(start = mitSchrift(52) + 26.dp, top = 12.dp, bottom = 12.dp), 14, if (c.getString("k") in listOf("warn", "bad")) 600 else 400, if (c.getString("k") == "ok") F.mu else ton(c.getString("k"))) } } }
      @Composable fun tat(t: String, label: String, f: () -> Unit) = Box(Modifier.heightIn(min = 44.dp).tap(label) { f() }.padding(vertical = 10.dp), Alignment.Center) { T(t, size = 14, weight = 600, color = F.mu) }
      Karte(pad = 0.dp) { FlowRow(Modifier.fillMaxWidth().padding(18.dp, 6.dp), Arrangement.SpaceBetween) {
        tat("Rückreise", "Rückreise suchen") { co.launch { kern.call("plBack", arg); weg.go("#/reise") } }
        tat("Teilen", "Reise teilen") { co.launch { val t = kern.call("plShare", arg).optString("text"); if (t.isNotEmpty()) ctx.startActivity(android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT, t), null)) } }
        tat("Kalender", "In den Kalender") { co.launch { val e = kern.call("plCal", arg); if (e.has("dep")) kalender(ctx, e) { m -> co.launch { kern.toasts.emit(Toast(m, "", 0)) } } } }
        tat("Löschen", "Reise löschen") { kern.send("plDelete", arg) } } } } } }
/** Ein Zug der Reise: Abfahrt, Linie dazwischen, Ankunft */
@Composable private fun Zugteil(l: JSONObject, id: Int) { val kern = LocalKern.current; val st = l.getString("st"); val weg = l.getBoolean("gone"); val f = F; val breit = mitSchrift(52); val alt = if (st == "done") .6f else 1f
  val strich = if (weg) f.bad else when (st) { "done" -> f.ln; "open" -> f.ac.copy(.45f).compositeOver(f.card); else -> f.ac }
  @Composable fun halt(t: String, d: Int, n: String, pl: String, neu: String) = Row(Modifier.graphicsLayer { alpha = alt }) { Column(Modifier.width(breit)) { T(t, weight = 700, lh = 1.4, lines = 1); if (d > 0) T("+$d", size = 14, weight = 700, color = f.bad, lh = 1.2, lines = 1) }; Spacer(Modifier.width(26.dp))
    T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(n) }; if (neu.isNotEmpty()) withStyle(SpanStyle(color = f.bad, fontWeight = FontWeight(700))) { append(" neu Gleis\u00a0$neu") } else if (pl.isNotEmpty()) withStyle(SpanStyle(color = f.mu, fontSize = 14.sp)) { append(" Gleis\u00a0$pl") } }, Modifier.weight(1f), lh = 1.4) }
  var oben by remember { mutableStateOf(0) }
  Column(Modifier.fillMaxWidth().drawBehind { val x = (breit + 11.dp).toPx(); val r = 5.5.dp.toPx(); val a = 11.dp.toPx(); val b = oben + a; drawLine(strich, Offset(x, a), Offset(x, b), 4.dp.toPx()); for (y in listOf(a, b)) { drawCircle(f.card, r, Offset(x, y)); drawCircle(strich, r, Offset(x, y), style = Stroke(3.dp.toPx())) } }) {
    Column(Modifier.onSizeChanged { oben = it.height }) { halt(l.getString("dep"), l.getInt("d"), l.getString("from"), l.getString("pl"), l.getString("neu"))
      Column(Modifier.fillMaxWidth().padding(start = breit + 26.dp, top = 8.dp, bottom = 14.dp), Arrangement.spacedBy(8.dp)) {
        Row(Modifier.graphicsLayer { alpha = alt }, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Linie(l.getJSONObject("badge")); Mu(l.getString("sub"), Modifier.weight(1f)) }
        if (weg) T("Fällt aus", size = 14, weight = 600, color = f.bad) else if (!l.isNull("trip")) T("Eingecheckt", size = 14, weight = 600, color = f.ok) else if (st == "now") Mu("Unterwegs, nicht eingecheckt")
        if (l.getBoolean("go")) Knopf("Einchecken") { kern.send("planGo", JSONObject().put("id", id).put("i", l.getInt("i"))) }
        l.optJSONObject("cars")?.let { c -> var zeigen by rememberSaveable { mutableStateOf<Boolean?>(null) }; val offen = zeigen ?: (st == "next")
          Row(Modifier.heightIn(min = 44.dp).tap("Wagenreihung ${if (offen) "zuklappen" else "zeigen"}") { zeigen = !offen }, verticalAlignment = Alignment.CenterVertically) { Dreieck(offen, f.link); T("Wagenreihung", size = 14, weight = 600, color = f.link) }
          if (offen) Column { c.getString("warn").let { if (it.isNotEmpty()) T(it, size = 13, weight = 600, color = f.warn) }; Wagenreihung(c.getJSONObject("strip"), legend = false); Sektoren(c.getJSONArray("sum").let { a -> (0 until a.length()).map(a::getString) }) } } } }
    halt(l.getString("arr"), l.getInt("da"), l.getString("to"), l.getString("plArr"), "") } }
/** Kalender-App mit ausgefülltem Eintrag öffnen; gespeichert wird erst dort (braucht keine Berechtigung) */
private fun kalender(ctx: android.content.Context, e: JSONObject, sagen: (String) -> Unit) { val c = android.provider.CalendarContract.Events.CONTENT_URI
  val i = android.content.Intent(android.content.Intent.ACTION_INSERT, c).putExtra(android.provider.CalendarContract.EXTRA_EVENT_BEGIN_TIME, e.getLong("dep")).putExtra(android.provider.CalendarContract.EXTRA_EVENT_END_TIME, e.getLong("arr"))
    .putExtra(android.provider.CalendarContract.Events.TITLE, e.getString("title")).putExtra(android.provider.CalendarContract.Events.EVENT_LOCATION, e.getString("place")).putExtra(android.provider.CalendarContract.Events.DESCRIPTION, e.getString("text"))
  try { ctx.startActivity(i) } catch (x: android.content.ActivityNotFoundException) { sagen("Auf diesem Handy ist keine Kalender-App.") } }
