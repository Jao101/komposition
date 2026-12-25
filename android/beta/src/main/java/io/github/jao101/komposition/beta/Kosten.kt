package io.github.jao101.komposition.beta

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject


/** «Abos und Kosten» (wie js/views/costs.js) */
@Composable
fun KostenSeite(sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val all = LocalBlaetter.current; val co = rememberCoroutineScope(); val v = ansicht("kosten")
  DisposableEffect(Unit) { kern.send("costOpen"); onDispose { kern.send("costClose") } }
  val zuordnen: (Int) -> Unit = { co.launch { passFahrten(kern, all, it) } }
  Seite("Abos und Kosten", sh, band, back = true) { if (v == null) { Platzhalter(); return@Seite }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Abos(v.getJSONObject("abo"))
      if (v.getJSONArray("years").length() > 0) Jahre(v.getJSONArray("years"), v.getString("year")) { kern.send("costYear", JSONObject().put("y", it)) }
      v.optJSONObject("worth")?.let { Wert(it) }
      v.optJSONObject("passes")?.let { p -> Karte { Titel("Meine Billette und Pässe"); val l = p.liste("list"); var alt by rememberSaveable { mutableStateOf(false) }; if (l.isEmpty()) Mu(p.getString("none"))
        val zeile: @Composable (Int, JSONObject) -> Unit = { i, x -> if (i > 0) { Luft(10); Strich(); Luft(10) }; Pass(x, { co.launch { billettNeu(kern, all, "", x.getInt("id"), zuordnen) } }) { zuordnen(x.getInt("id")) } }
        l.take(3).forEachIndexed { i, x -> zeile(i, x) }
        if (l.size > 3) { Row(Modifier.heightIn(min = 44.dp).tap { alt = !alt }, verticalAlignment = Alignment.CenterVertically) { Dreieck(alt, F.link); T("${l.size - 3} ältere", size = 14, weight = 600, color = F.link) }; if (alt) l.drop(3).forEachIndexed { i, x -> zeile(i, x) } }
        p.getString("open").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(top = 13.dp, bottom = 5.dp)) }; Luft(18); Knopf("Billett hinzufügen", "s", true) { co.launch { billettNeu(kern, all, "", 0, zuordnen) } } } }
      if (v.getBoolean("none")) Karte { Leer("", "Nach deiner ersten Fahrt steht hier, was sie gekostet hätte.") }
    } }
}

@Composable
fun Abos(a: JSONObject) = Karte { val kern = LocalKern.current; val co = rememberCoroutineScope(); var open by rememberSaveable { mutableStateOf(false) }
  Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap("Meine Abos ändern") { open = !open }, Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T("Meine Abos", weight = 700); Mu(a.getString("t")) }; T("Ändern", size = 14, weight = 600, color = F.link) }
  if (!open) return@Karte
  Luft(10); Auswahl(listOf("2" to "2. Klasse", "1" to "1. Klasse"), a.getString("kl")) { kern.send("aboSet", JSONObject().put("k", "kl").put("v", it)) }; Luft(10)
  a.liste("list").forEach { x -> val on = x.getBoolean("on"); HakenMit(x.getString("t"), x.getString("sub"), on, 600) { kern.send("aboSet", JSONObject().put("k", x.getString("k")).put("v", it)) } }
  T("Strecken-Abo", Modifier.padding(top = 14.dp, bottom = 6.dp), 17, 650, ls = -.015, lh = 1.2)
  a.liste("routes").forEachIndexed { i, r -> Strich(); Row(Modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(r.getString("t")); Mu(r.getString("sub")) }; Box(Modifier.heightIn(min = 44.dp).tap("Strecke ${r.getString("t")} löschen") { kern.send("aboDel", JSONObject().put("i", i)) }.padding(10.dp), Alignment.Center) { T("Löschen", size = 14, weight = 600, color = F.mu) } } }
  var von by rememberSaveable { mutableStateOf("") }; var nach by rememberSaveable { mutableStateOf("") }; var via by rememberSaveable { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }
  Zwei({ OrtFeld("Von", von) { von = it } }, { OrtFeld("Nach", nach) { nach = it } }); OrtFeld("Über (freiwillig)", via) { via = it }; Luft(8)
  Knopf(if (busy) "Sucht …" else "Hinzufügen", "s", true, enabled = !busy) { busy = true; co.launch { val r = kern.call("aboRoute", JSONObject().put("from", von).put("to", nach).put("via", via)); busy = false; if (r.optBoolean("ok")) { von = ""; nach = ""; via = "" } else kern.toasts.emit(Toast(r.optString("msg"), "", 0)) } }
  T(a.getString("note"), Modifier.padding(start = 2.dp, end = 2.dp, top = 10.dp), 12, color = F.mu) }
/** Textfeld mit Vorschlägen für Bahnhöfe */
@Composable fun OrtFeld(label: String, value: String, hint: String = "", onChange: (String) -> Unit) { val kern = LocalKern.current; var l by remember { mutableStateOf<List<String>>(emptyList()) }; LaunchedEffect(value) { if (value.trim().length > 1 && value !in l) { delay(250); val a = kern.call("names", JSONObject().put("q", value)).optJSONArray("list") ?: JSONArray(); l = List(a.length()) { a.getString(it) } } }; FeldMit(label, value, l, onChange, hint) }
@Composable fun HakenMit(t: String, sub: String, on: Boolean, weight: Int = 400, onChange: (Boolean) -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap(role = androidx.compose.ui.semantics.Role.Checkbox) { onChange(!on) }.semanticsOn(on).padding(vertical = 3.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
  Box(Modifier.size(20.dp).clip(RoundedCornerShape(4.dp)).background(if (on) F.ac else Color.Transparent).border(if (on) 0.dp else 1.5.dp, if (on) Color.Transparent else F.mu, RoundedCornerShape(4.dp)), Alignment.Center) { if (on) Symbol("check", 16.dp, F.acTx) }; Column(Modifier.weight(1f)) { T(t, weight = weight); if (sub.isNotEmpty()) Mu(sub) } }

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Wert(w: JSONObject) = Karte { val kern = LocalKern.current; val all = LocalBlaetter.current; val co = rememberCoroutineScope(); val viele = { co.launch { vieleBillette(kern, all) }; Unit }; var info by rememberSaveable { mutableStateOf(false) }
  if (w.getBoolean("ask")) { T(w.getString("title"), weight = 700); Mu(w.getString("text"), Modifier.padding(top = 4.dp)); FlowRow(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) { Knopf("Ausrechnen", "s", true) { kern.send("costGo") }; Knopf("Billette zuordnen", "s", true, onClick = viele) }; return@Karte }
  val chf = w.getString("chf"); if (chf.isEmpty()) T("Preise deiner Fahrten", weight = 700) else { Mu(w.getString("head")); T(chf, Modifier.padding(vertical = 2.dp), 30, 800, lh = 1.2); Mu(w.getString("sub"), Modifier.padding(top = 4.dp)) }
  Mu(w.getString("count"), Modifier.padding(top = 4.dp))
  val by = w.liste("by"); if (by.isNotEmpty()) Column(Modifier.padding(top = 8.dp)) { by.forEach { Row(Modifier.padding(vertical = 4.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { T(it.getString("k"), Modifier.weight(1f), 14, lines = 1); Mu(it.getString("t")) } } }
  if (w.getBoolean("run")) Balken(w.getDouble("f"), 8.dp, F.soft, modifier = Modifier.padding(top = 10.dp, bottom = 6.dp), wachsen = true); w.getString("left").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(top = 4.dp)) }
  FlowRow(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) { if (w.getBoolean("go")) Knopf("Weiter rechnen", "s", true) { kern.send("costGo") }; Knopf("Billette zuordnen", "s", true, onClick = viele) }
  Row(Modifier.padding(top = 4.dp).heightIn(min = 40.dp).tap { info = !info }, verticalAlignment = Alignment.CenterVertically) { Dreieck(info, F.link); T("So wird gerechnet", size = 14, weight = 600, color = F.link) }; if (info) Mu(w.getString("info"), Modifier.padding(top = 4.dp)) }

@Composable
private fun Pass(x: JSONObject, edit: () -> Unit, fit: () -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(4.dp)) { val f = F
  Row(verticalAlignment = Alignment.CenterVertically) { T(x.getString("name"), Modifier.weight(1f), 14, 700, lines = 1); Box(Modifier.heightIn(min = 44.dp).tap(x.getString("name") + " ändern", onClick = edit).padding(10.dp), Alignment.Center) { T("Ändern", size = 14, weight = 600, color = F.mu) } }
  val p = x.getString("price"); Mu(x.getString("when") + if (p.isNotEmpty()) " · ${p.replace(' ', '\u00a0')}" else ""); if (!x.isNull("f")) Balken(x.getDouble("f"), 8.dp, F.soft, modifier = Modifier.padding(vertical = 4.dp), wachsen = true); T(x.getString("used"), size = 14)
  val per = x.getJSONArray("per"); if (per.length() > 0) T(buildAnnotatedString { for (i in 0 until per.length()) per.getJSONArray(i).let { if (i > 0) append(" · "); withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(it.getString(0)) }; append(it.getString(1)) } }, size = 14)
  x.getString("hint").let { if (it.isNotEmpty()) Mu(it) }; x.getString("warn").let { if (it.isNotEmpty()) T(it, size = 14, color = f.warn) }; x.getString("fit").let { if (it.isNotEmpty()) Knopf(it, "s", true, Modifier.padding(top = 4.dp), onClick = fit) } }

/** Fenster: Welche Fahrten waren mit diesem Billett? (wie assignPass und pickTrips in js/passes.js) */
suspend fun passFahrten(kern: Kern, all: Blaetter, nr: Int) {
  val d = kern.view("passfahrten", JSONObject().put("id", nr)).takeIf { it != "null" }?.let { JSONObject(it) } ?: return; val max = d.getInt("days"); val g = if (max > 0) d.liste("groups") else listOf(d); val l = g.flatMap { it.liste("list") }; if (l.isEmpty()) return
  val on = mutableStateMapOf<Int, Boolean>().apply { l.forEach { put(it.getInt("id"), it.getBoolean("on")) } }; var busy by mutableStateOf(false); var other by mutableStateOf("Einzelbillett"); var b: Blatt? = null; fun an(x: JSONObject) = on[x.getInt("id")] == true
  b = all.open(d.getString("name") + if (max > 0) ": Fahrten auswählen" else ": passende Fahrten", form = true, foot = { s -> val co = rememberCoroutineScope(); val days = g.count { t -> t.liste("list").any { an(it) } }; val n = l.count { an(it) }; val over = days - max
    if (max > 0) { if (l.any { it.getBoolean("on") && !an(it) }) Wahl("Billett für die abgewählten Fahrten", other, listOf(Gruppe("", d.liste("tickets").map { it.getString("k") to it.getString("t") }))) { other = it }
      T("$n ${if (n == 1) "Fahrt" else "Fahrten"} an $days von $max Reisetagen." + if (over > 0) " Wähle noch ${if (over == 1) "1 Tag" else "$over Tage"} ab." else "", Modifier.padding(vertical = 8.dp), 13, color = if (over > 0) F.warn else F.mu) }
    Knopf(if (busy) "Wird gespeichert …" else if (max > 0) "Speichern" else "Zuordnen", enabled = !busy && (max == 0 || over <= 0)) { busy = true; co.launch { val r = kern.call(if (max > 0) "passPick" else "passAssign", JSONObject().put("id", nr).put("ids", JSONArray(l.filter { an(it) }.map { it.getInt("id") })).put("other", other).put("days", days)); busy = false; if (r.optBoolean("ok")) s.close() else kern.toasts.emit(Toast(r.optString("msg"), "", 0)) } } }) {
    Mu(if (max > 0) d.getString("text") else "Diese Fahrten haben noch kein Billett. Mit welchen warst du mit «${d.getString("name")}» unterwegs?", Modifier.padding(top = 8.dp, bottom = 4.dp))
    g.forEach { t -> val x = t.liste("list"); if (max > 0) { Luft(12); Strich(); val full = x.all { an(it) }; Row(verticalAlignment = Alignment.CenterVertically) { T(t.getString("t"), Modifier.weight(1f), weight = 700); Box(Modifier.heightIn(min = 44.dp).tap { x.forEach { on[it.getInt("id")] = !full }; b?.dirty = true }.padding(10.dp), Alignment.Center) { T(if (full) "Tag abwählen" else "Ganzer Tag", size = 14, weight = 600, color = F.mu) } } }
      x.forEach { o -> HakenMit(o.getString("t"), o.getString("sub"), an(o)) { on[o.getInt("id")] = it; b?.dirty = true } } } }
}

/** Fenster «Billette zuordnen»: gleiches Billett für alle Fahrten eines Zeitraums (wie editManyTickets in js/ticketpick.js) */
suspend fun vieleBillette(kern: Kern, all: Blaetter) {
  val d = JSONObject(kern.view("vielbillette", JSONObject().put("only", true))); val y = d.getString("year"); var b: Blatt? = null; val f = Angaben(JSONObject().put("from", if (y.isEmpty()) "" else "$y-01-01").put("to", if (y.isEmpty()) "" else "$y-12-31").put("ticket", "GA").put("class", "*")) { b }; var only by mutableStateOf(true); var busy by mutableStateOf(false)
  b = all.open("Billette zuordnen", form = true, foot = { s -> val co = rememberCoroutineScope(); val a = JSONObject().put("from", f["from"]).put("to", f["to"]).put("only", only); val n = ansicht("vielbillette", a)?.getInt("n") ?: 0
    Knopf(if (busy) "Wird gespeichert …" else if (n > 0) "Für $n ${if (n == 1) "Fahrt" else "Fahrten"} setzen" else "Keine Fahrten in diesem Zeitraum", enabled = !busy && n > 0) { busy = true; co.launch { val r = kern.call("manySave", a.put("ticket", f["ticket"]).put("cls", f["class"])); busy = false; if (r.optBoolean("ok")) s.close() else r.optString("msg").let { if (it.isNotEmpty()) kern.toasts.emit(Toast(it, "", 0)) } } } }) {
    Mu("Gleiches Billett für alle Fahrten in einem Zeitraum.", Modifier.padding(top = 8.dp)); Zwei({ Datum("Von", f["from"]) { f["from"] = it } }, { Datum("Bis", f["to"]) { f["to"] = it } }); Billettfeld(f, d.getJSONObject("tickets"))
    Wahl("Klasse", f["class"], listOf(Gruppe("", listOf("*" to "Nicht ändern", "" to "Wie meine Abos") + KLASSEN))) { f["class"] = it }; Haken("Nur Fahrten ohne Billett", only) { only = it }; Mu("Das Billett sehen auch die anderen bei deinen öffentlichen Fahrten.", Modifier.padding(top = 6.dp)) }
}
