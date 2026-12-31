package io.github.jao101.komposition

import androidx.compose.ui.semantics.heading
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.json.JSONObject

private fun id(n: Int) = JSONObject().put("id", n)

/** Fahrt-Seite (wie js/views/trip.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FahrtSeite(nr: Int, sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val weg = LocalWeg.current; val all = LocalBlaetter.current; val co = rememberCoroutineScope(); val ctx = LocalContext.current; val go = offnen(); val focus = remember { FocusRequester() }
  val x = ansicht("fahrt", id(nr), 60_000); val here = x != null && !x.optBoolean("gone"); LaunchedEffect(nr, here) { if (here) kern.call("tripOpen", id(nr)) }
  Seite("Fahrt", sh, band, back = true) {
    if (x == null) return@Seite
    if (!here) { if (x.getBoolean("loaded")) Karte { Column(Modifier.fillMaxWidth().padding(14.dp, 28.dp)) { T("Diese Fahrt gibt es nicht oder sie ist privat.", Modifier.fillMaxWidth(), color = F.mu, align = TextAlign.Center) } } else Platzhalter(); return@Seite }
    val own = x.getBoolean("own")
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Karte {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Row(Modifier.weight(1f).tap { weg.go("#/profil/" + x.getString("uid")) }, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Avatar(x.getJSONObject("av")); Column { T(x.getString("rider"), weight = 700); Mu(x.getString("sub")) } }
          x.getString("points").let { if (it.isNotEmpty()) Box(Modifier.clip(Pill).background(F.soft).padding(9.dp, 3.dp)) { T(it, size = 13, weight = 700, color = F.mu) } } }
        Row(Modifier.padding(top = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Linie(x.getJSONObject("badge")); T(x.getString("route"), Modifier.weight(1f), 20, 700, lh = 1.2) }
        if (x.getString("dep").isNotEmpty()) Row(Modifier.padding(top = 8.dp), Arrangement.spacedBy(20.dp), Alignment.CenterVertically) { T(x.getString("dep"), size = 17, weight = 700); T(x.getString("dur"), size = 13, color = F.mu)
          val real = x.getString("real"); val f = F; if (real.isEmpty()) T(x.getString("arr"), size = 17, weight = 700) else T(buildAnnotatedString { withStyle(SpanStyle(f.mu, textDecoration = TextDecoration.LineThrough)) { append(x.getString("arr")) }; append(" "); withStyle(SpanStyle(f.bad, fontWeight = FontWeight(700))) { append(real) } }, size = 17) }
        val km = x.getString("km"); val late = x.getString("late"); val f = F
        val meta = buildAnnotatedString { append(km); if (late.isNotEmpty()) { if (km.isNotEmpty()) append(" · "); withStyle(SpanStyle(f.bad, fontWeight = FontWeight(700))) { append(late) } } else if (x.getBoolean("ontime")) { if (km.isNotEmpty()) append(" · "); append("pünktlich") } }
        if (meta.isNotEmpty()) T(meta, Modifier.padding(top = 8.dp), 13, color = F.mu)
        x.getJSONArray("album").list().forEach { a -> Neu(a.getString("t"), a.getString("sub")) { weg.go("#/album/" + a.getString("key")) } }
        x.optJSONObject("net")?.let { n -> Neu(n.getString("t"), n.getString("sub")) { weg.go(n.getString("to")) } }
        if (x.getBoolean("live")) { Spacer(Modifier.height(10.dp)); Box(Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(Pill).background(F.ac).tap { weg.go("#/live/$nr") }, Alignment.Center) { Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) { Puls(F.acTx); T("Live ansehen", weight = 600, color = F.acTx) } } }
        val wait = x.getString("wait"); if (wait.isNotEmpty()) Row(Modifier.padding(top = 6.dp).fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Mu(wait, Modifier.weight(1f)); Aktion("", "Bearbeiten") { co.launch { bearbeiten(kern, all, nr) } } } else Row(Modifier.padding(top = 6.dp).fillMaxWidth().ueber(8, 8, 8), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { val liked = x.getBoolean("liked"); val c = x.getJSONArray("comments").length()
          Aktion("heart", "${x.getInt("likes")}", "Gefällt mir, ${x.getInt("likes")}", if (liked) F.ac else F.mu, liked) { kern.send("like", id(nr)) }; Aktion("chat", "$c", "Kommentare, $c") { focus.requestFocus() }; Spacer(Modifier.weight(1f))
          if (own) Aktion("", "Bearbeiten") { co.launch { bearbeiten(kern, all, nr) } }; Aktion("", "Teilen") { co.launch { teilen(ctx, kern.call("share", id(nr))) } } }
      }
      val mates = x.getJSONArray("mates").list(); if (mates.isNotEmpty()) Karte { Titel("Zusammen unterwegs"); mates.forEachIndexed { i, o -> if (i > 0) Strich(); Row(Modifier.fillMaxWidth().tap { weg.go("#/fahrt/" + o.getInt("id")) }.padding(vertical = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Avatar(o.getJSONObject("av")); Column(Modifier.weight(1f)) { T(o.getString("name"), weight = 700, lines = 1); Mu(o.getString("sub"), lines = 1) } } } }
      Landkarte(x.getJSONObject("map"), 220.dp)
      val prev = x.optJSONObject("prev"); val next = x.getJSONArray("next").list(); if (prev != null || next.isNotEmpty()) Liste((listOfNotNull(prev?.let { Triple(it, "↩\uFE0E Anschluss von", it.getString("t")) }) + next.map { Triple(it, "↪\uFE0E weiter nach", it.getString("t")) }).map { (o, a, b) -> { Row(Modifier.fillMaxWidth().tap { weg.go("#/fahrt/" + o.getInt("id")) }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp)) { T(a); T(b, Modifier.weight(1f), weight = 700) } } })
      val tags = x.getJSONArray("tags"); if (tags.length() > 0) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { for (i in 0 until tags.length()) Marke("#" + tags.getString(i)) }
      x.getString("note").let { if (it.isNotEmpty()) Karte { T(it) } }
      val rows = x.getJSONArray("rows").list(); val veh = x.optJSONObject("veh")
      if (veh != null || rows.isNotEmpty()) Liste(buildList {
        if (veh != null) add { Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(16.dp, 2.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Mu(veh.getString("k")); FlowRow(Modifier.weight(1f), Arrangement.spacedBy(14.dp, Alignment.End), itemVerticalAlignment = Alignment.CenterVertically) { veh.getJSONArray("nrs").list().forEach { v -> val t = v.getString("t"); if (v.getBoolean("link")) Box(Modifier.heightIn(min = 44.dp).tap { weg.go("#/fahrzeug/" + android.net.Uri.encode(t)) }, Alignment.Center) { T(t, size = 13, weight = 600, color = F.link) } else T(t, size = 13) } } } }
        veh?.getString("same")?.let { if (it.isNotEmpty()) add { Mu(it, Modifier.padding(16.dp, 13.dp)) } }
        rows.forEach { r -> val lk = r.getString("lk"); add { if (lk.isEmpty()) Zeile(r.getString("k"), r.getString("v")) else Row(Modifier.fillMaxWidth().tap { weg.go("#/live/$nr/fz") }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Mu(r.getString("k")); T(r.getString("v"), Modifier.weight(1f), weight = 700, align = TextAlign.End); T(lk, size = 14, weight = 600, color = F.link) } } } })
      x.optJSONObject("fare")?.let { fr -> val sug = fr.getJSONArray("sug").list(); Liste(buildList {
        add { Row(Modifier.fillMaxWidth().tap { co.launch { billett(kern, all, nr) } }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Mu("Billett"); T(fr.getString("ticket"), Modifier.weight(1f), weight = 700, align = TextAlign.End); T("Ändern", size = 14, weight = 600, color = F.link) } }
        fr.getJSONArray("rows").list().forEach { r -> add { Zeile(r.getString("k"), r.getString("v")) } }
        if (sug.isNotEmpty()) add { Column(Modifier.padding(16.dp, 12.dp), Arrangement.spacedBy(8.dp)) { Mu("Passendes Billett"); FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { sug.forEach { p -> Chip(p.getString("t") + " übernehmen") { kern.send("passUse", id(nr).put("pass", p.getInt("id"))) } } } } } }) }
      x.getString("trwl").let { u -> if (u.isNotEmpty()) Liste(listOf({ Row(Modifier.fillMaxWidth().tap { go(u) }.padding(16.dp, 13.dp)) { T("Bei Träwelling ansehen", Modifier.weight(1f), weight = 700); T("›", color = F.mu) } })) }
      val stops = x.getJSONArray("stops").list(); if (stops.isNotEmpty()) Halte(stops)
      if (x.getString("wait").isEmpty()) Karte { Titel("Kommentare"); x.getJSONArray("comments").list().forEach { c -> Column(Modifier.padding(top = 4.dp, bottom = 8.dp)) { Row(verticalAlignment = Alignment.CenterVertically) { T(c.getString("author"), weight = 700); Mu(" " + c.getString("ago")); if (c.getBoolean("own")) Box(Modifier.size(44.dp, 24.dp).tap { kern.send("commentDelete", JSONObject().put("id", c.getInt("id"))) }.semantics { contentDescription = "Kommentar löschen" }, Alignment.Center) { Symbol("x", 18.dp, F.mu) } }; T(c.getString("body")) } }
        Schreiben(nr, focus) }
      if (own) Box(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap { co.launch { if (kern.call("tripDelete", id(nr)).optBoolean("ok")) weg.go("#/") } }, Alignment.Center) { T(if (x.getString("wait").isEmpty()) "Fahrt löschen" else "Check-in verwerfen", weight = 600, color = F.mu) }
    }
  }
}
@Composable private fun Schreiben(nr: Int, focus: FocusRequester) { val kern = LocalKern.current; val co = rememberCoroutineScope(); val fm = LocalFocusManager.current; var t by rememberSaveable { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }; var sent by remember { mutableIntStateOf(0) }; LaunchedEffect(sent) { if (sent > 0) fm.clearFocus() }
  val send = { if (t.isNotBlank() && !busy) co.launch { busy = true; if (kern.call("comment", id(nr).put("body", t)).optBoolean("ok")) { t = ""; sent++ }; busy = false } }
  Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
    BasicTextField(t, { t = it.take(500) }, Modifier.weight(1f).focusRequester(focus).semantics { contentDescription = "Kommentar schreiben" }, textStyle = style(16, 400, F.tx), singleLine = true, cursorBrush = SolidColor(F.ac), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send), keyboardActions = KeyboardActions(onSend = { send() }),
      decorationBox = { Box(Modifier.clip(RoundedCornerShape(16.dp)).background(F.soft).padding(15.dp, 14.dp)) { if (t.isEmpty()) T("Kommentar schreiben …", color = F.mu, lines = 1); it() } })
    Knopf("Senden", "s", small = true, enabled = !busy) { send() } } }

@Composable fun Titel(t: String) = T(t, Modifier.padding(bottom = 10.dp).semantics { heading() }, 17, 650, ls = -.015, lh = 1.2)
@Composable fun Strich() = Box(Modifier.fillMaxWidth().height(1.dp).background(F.ln))
/** Karte mit Zeilen und Linien dazwischen (.card.list) */
@Composable fun Liste(rows: List<@Composable () -> Unit>) = Karte(pad = 0.dp) { rows.forEachIndexed { i, r -> if (i > 0) Strich(); r() } }
@Composable fun Zeile(k: String, v: String) = Row(Modifier.fillMaxWidth().padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Mu(k); T(v, Modifier.weight(1f), weight = 700, align = TextAlign.End) }
@Composable private fun Neu(t: String, sub: String, onClick: () -> Unit) { Spacer(Modifier.height(10.dp)); Strich(); Row(Modifier.fillMaxWidth().tap(onClick = onClick).padding(top = 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(t, weight = 700); if (sub.isNotEmpty()) Mu(sub) }; T("›") } }
@Composable private fun Aktion(icon: String, t: String, label: String = t, color: Color = F.mu, on: Boolean = false, onClick: () -> Unit) = Row(Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).tap(onClick = onClick).semantics(true) { contentDescription = label }.padding(10.dp, 8.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { if (icon.isNotEmpty()) Symbol(icon, 18.dp, color, fill = on); T(t, size = 14, weight = if (on) 700 else 600, color = color) }

@Composable
private fun Halte(stops: List<JSONObject>) = Karte { var open by rememberSaveable { mutableStateOf(stops.size <= 8) }; val go = offnen()
  Row(Modifier.ueber(0, 0, 10, 10).fillMaxWidth().heightIn(min = 44.dp).tap("Halte ${if (open) "einklappen" else "zeigen"}") { open = !open }, verticalAlignment = Alignment.CenterVertically) { T("Halte · ${stops.size}", Modifier.weight(1f), 17, 650, ls = -.015, lh = 1.2); Pfeil(open) }
  if (open) Column(Modifier.padding(start = 6.dp, top = 12.dp)) { val line = F.prog; val card = F.card
    stops.forEachIndexed { i, s -> val last = i == stops.lastIndex; val solid = i == 0 || last
      Row(Modifier.fillMaxWidth().heightIn(min = 34.dp).drawBehind { val u = 1.dp.toPx(); if (!last) drawRect(line, Offset(0f, 0f), Size(3 * u, size.height)); val c = Offset(4.5f * u, 11.5f * u); drawCircle(if (solid) line else card, 8.5f * u, c); if (!solid) drawCircle(line, 7 * u, c, style = Stroke(3 * u)) }.padding(start = 25.dp, bottom = if (last) 0.dp else 14.dp), Arrangement.spacedBy(10.dp)) {
        if (s.getBoolean("x")) Mu(s.getString("n"), Modifier.weight(1f)) else T(s.getString("n"), Modifier.weight(1f), weight = 700)
        Column { listOf("an", "ab").forEach { k -> val t = s.getString(k); if (t.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) { T(k, Modifier.width(mitSchrift(17)), 13, color = F.mu, lh = 1.35, lines = 1); T(t, size = 14, lh = 1.35, lines = 1) } } } } } }
  if (open && stops.any { it.getBoolean("x") }) Mu("Graue Halte: ergänzt aus dem heutigen Fahrplan (Transitous).", Modifier.padding(top = 13.dp).tap { go("https://transitous.org/sources/") }) }
@Composable fun Pfeil(open: Boolean) { val c = F.mu; Box(Modifier.padding(end = 4.dp).size(12.dp).graphicsLayer { rotationZ = if (open) 180f else 0f }.drawBehind { val u = 1.dp.toPx(); drawLine(c, Offset(1 * u, 4 * u), Offset(6 * u, 9 * u), 2 * u); drawLine(c, Offset(6 * u, 9 * u), Offset(11 * u, 4 * u), 2 * u) }) }

// ---- Bearbeiten ----
/** Eingaben eines Formulars; ändert man etwas, fragt das Fenster vor dem Schliessen */
class Angaben(o: JSONObject, private val onSet: (String, String) -> Unit = { _, _ -> }, private val b: () -> Blatt?) { val m = mutableStateMapOf<String, String>().apply { o.keys().forEach { put(it, o.getString(it)) } }; operator fun get(k: String) = m[k] ?: ""; operator fun set(k: String, v: String) { if (m[k] != v) { m[k] = v; b()?.dirty = true; onSet(k, v) } }
  fun json() = JSONObject().also { j -> m.forEach { (k, v) -> j.put(k, v) } } }

@Composable
fun Billettfeld(f: Angaben, t: JSONObject) { var other by remember { mutableStateOf(t.getBoolean("other")) }
  Wahl("Billett", if (other) "*" else f["ticket"], listOf(Gruppe("", t.getJSONArray("list").list().map { it.getString("k") to it.getString("t") } + ("*" to "Anderes …")))) { other = it == "*"; f["ticket"] = if (other) "" else it }
  if (other) Feld("Name des Billetts", f["ticket"], { f["ticket"] = it.take(60) }) }
val KLASSEN = listOf("1. Klasse" to "1. Klasse", "2. Klasse" to "2. Klasse")
fun num(x: String) = x.replace(',', '.').filter { it.isDigit() || it == '.' }

suspend fun bearbeiten(kern: Kern, all: Blaetter, nr: Int) {
  val d = kern.view("bearbeiten", id(nr)).takeIf { it != "null" }?.let { JSONObject(it) } ?: return; var b: Blatt? = null; val f = Angaben(d.getJSONObject("v")) { b }; var checked by mutableStateOf(d.getBoolean("checked")); var priv by mutableStateOf(d.getBoolean("priv")); var busy by mutableStateOf(false)
  fun strs(k: String) = d.getJSONArray(k).let { a -> List(a.length()) { a.getString(it) } }
  val typ0 = f["typ"]
  b = all.open("Fahrt bearbeiten", foot = { s -> val co = rememberCoroutineScope(); Knopf(if (busy) "Wird gespeichert …" else "Speichern", enabled = !busy) { if (f["from"].isBlank() || f["to"].isBlank()) { kern.toasts.tryEmit(Toast("Von und Nach ausfüllen.", "", 0)); return@Knopf }
    busy = true; co.launch { val r = kern.call("tripSave", id(nr).put("f", f.json().apply { if (checked) put("checked", "on"); if (priv) put("priv", "on") })); busy = false; if (r.optBoolean("ok")) s.close() else r.optString("msg").let { if (it.isNotEmpty()) kern.toasts.emit(Toast(it, "", 0)) } } } }) {
    Abschnitt("Fahrt")
    Zwei({ FeldMit("Von", f["from"], strs("stops"), { f["from"] = it }) }, { FeldMit("Nach", f["to"], strs("stops"), { f["to"] = it }) })
    Datum("Datum", f["date"]) { f["date"] = it }
    Zwei({ Zeit("Abfahrt", f["dep"]) { f["dep"] = it } }, { Zeit("Ankunft", f["arr"]) { f["arr"] = it } })
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Column(Modifier.width(96.dp)) { FeldMit("Kategorie", f["cat"], strs("cats"), { f["cat"] = it.take(8) }) }; Column(Modifier.weight(1f)) { Feld("Zug- oder Liniennummer", f["train"], { f["train"] = it.take(20) }) } }
    Feld("Linie (nur wenn anders als die Nummer, z. B. S7)", f["line"], { f["line"] = it.take(12) })
    Abschnitt("Fahrzeuge"); Flotte(kern, f, d.getString("ser")) { typ -> if (f["typ"] == typ0 || f["typ"].isEmpty()) f["typ"] = typ.ifEmpty { typ0 } }
    Feld("Oder Nummer eintippen (mit Komma)", f["nr"], { f["nr"] = it }); Feld("Fahrzeugtyp", f["typ"], { f["typ"] = it })
    FeldMit("Betreiber", f["op"], strs("ops"), { f["op"] = it.take(40) }, hint = "z. B. SBB")
    Zwei({ Feld("Verspätung (Min.)", f["delay"], { f["delay"] = it.filter(Char::isDigit).take(4) }, KeyboardType.Number) }, { Feld("Zu früh abgefahren (Min.)", f["early"], { f["early"] = it.filter(Char::isDigit).take(2) }, KeyboardType.Number) }); Feld("Notiz", f["note"], { f["note"] = it.take(300) })
    Zwei({ Feld("Wagen", f["wagon"], { f["wagon"] = it.take(20) }) }, { Wahl("Klasse", f["class"], listOf(Gruppe("", listOf("" to "–") + KLASSEN))) { f["class"] = it } })
    Billettfeld(f, d.getJSONObject("tickets")); Feld("Fährt über (ohne Halt, in Reihenfolge, mit Komma)", f["via"], { f["via"] = it.take(120) }, hint = "z. B. Thalwil")
    Haken("Ticket wurde kontrolliert", checked) { checked = it; b?.dirty = true }; Feld("Preis CHF (nur du)", f["price"], { f["price"] = num(it) }, KeyboardType.Decimal); Haken("Nur für mich sichtbar", priv) { priv = it; b?.dirty = true }
  }
}
@Composable private fun Abschnitt(t: String) = T(t, Modifier.padding(top = 14.dp), weight = 700)
@Composable fun Zwei(a: @Composable () -> Unit, b: @Composable () -> Unit) = Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Column(Modifier.weight(1f)) { a() }; Column(Modifier.weight(1f)) { b() } }

/** Baureihe wählen, Nummern antippen (wie js/views/fleetpick.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Flotte(kern: Kern, f: Angaben, start: String, onTyp: (String) -> Unit) {
  var ser by remember { mutableStateOf(start) }; var add by remember { mutableStateOf("") }; val co = rememberCoroutineScope(); val v = ansicht("flotte", JSONObject().put("op", f["op"]).put("ser", ser).put("nr", f["nr"])) ?: return
  fun pick(n: String, typed: String = "") { co.launch { val r = kern.call("fleetPick", JSONObject().put("op", f["op"]).put("ser", ser).put("nr", f["nr"]).put("n", n).put("add", typed)); if (!r.has("nr")) return@launch; f["nr"] = r.getString("nr"); onTyp(r.getString("typ")); add = "" } }
  Wahl("Aus Liste wählen", ser, listOf(Gruppe("", listOf("" to "Baureihe wählen …"))) + v.getJSONArray("groups").list().map { g -> Gruppe(g.getString("g"), g.getJSONArray("list").list().map { it.getString("k") to it.getString("t") }) }) { ser = it }
  if (v.getBoolean("typed")) Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Bottom) { Column(Modifier.weight(1f)) { Feld(v.getString("hint"), add, { add = it.filter(Char::isDigit).take(4) }, KeyboardType.Number) { if (add.isNotEmpty()) pick("", add) } }; Knopf("Hinzufügen", "s", small = true) { if (add.isNotEmpty()) pick("", add) } }
  val nrs = v.getJSONArray("nrs").list(); if (nrs.isNotEmpty()) BoxWithConstraints(Modifier.padding(top = 8.dp, bottom = 4.dp)) { val n = ((maxWidth + 5.dp) / 61.dp).toInt().coerceAtLeast(1); val w = (maxWidth - 5.dp * (n - 1)) / n - .1.dp
    FlowRow(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) { nrs.forEach { x -> val on = x.getBoolean("on"); Box(Modifier.width(w).clip(RoundedCornerShape(8.dp)).background(if (on) Color(0xFF40609F) else F.soft).tap(role = androidx.compose.ui.semantics.Role.Checkbox) { pick(x.getString("n")) }.semanticsOn(on).padding(vertical = 10.dp), Alignment.Center) { T(x.getString("t"), size = 14, weight = if (on) 600 else 400, color = if (on) Color.White else F.tx) } } } }
}

/** Fenster «Billett für diese Fahrt» (wie editTicket in js/ticketpick.js) */
suspend fun billett(kern: Kern, all: Blaetter, nr: Int) {
  val d = kern.view("billett", id(nr)).takeIf { it != "null" }?.let { JSONObject(it) } ?: return; var b: Blatt? = null; val f = Angaben(JSONObject().apply { listOf("ticket", "class", "upprice", "price").forEach { put(it, d.getString(it)) } }) { b }; var up by mutableStateOf(d.getBoolean("up")); var busy by mutableStateOf(false)
  b = all.open("Billett für diese Fahrt", foot = { s -> val co = rememberCoroutineScope(); Knopf(if (busy) "Wird gespeichert …" else "Speichern", enabled = !busy) { busy = true; co.launch { val r = kern.call("ticketSave", id(nr).put("f", f.json().apply { if (up) put("up", "on") })); busy = false; if (r.optBoolean("ok")) s.close() else kern.toasts.emit(Toast(r.optString("msg"), "", 0)) } } }) {
    Billettfeld(f, d.getJSONObject("tickets")); if (d.getBoolean("pre")) Mu("Vorschlag, weil dein Billett an diesem Tag gilt.", Modifier.padding(top = 6.dp))
    Wahl("Klasse", f["class"], listOf(Gruppe("", listOf("" to "Wie meine Abos") + KLASSEN))) { f["class"] = it }
    if (d.getBoolean("passes")) { Haken("Tages-Upgrade 1. Klasse am ${d.getString("day")}", up) { up = it; if (it) f["class"] = "1. Klasse"; b?.dirty = true }
      if (up) { Feld("Preis des Upgrades, CHF", f["upprice"], { f["upprice"] = num(it) }, KeyboardType.Decimal); Mu("Zählt einmal und gilt für alle deine Fahrten in der 1. Klasse an diesem Tag.", Modifier.padding(top = 6.dp)) } }
    Feld("Selbst bezahlt, CHF (freiwillig)", f["price"], { f["price"] = num(it) }, KeyboardType.Decimal)
    Mu("Bei Tageskarte und Sparbillett braucht es den Preis zum Rechnen. Bei einer Tageskarte reicht er bei einer Fahrt des Tages. Den Preis siehst nur du, das Billett sehen auch die anderen.", Modifier.padding(top = 6.dp))
  }
}
