package io.github.jao101.komposition

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.GenericShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalDensity
import kotlinx.coroutines.flow.first
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private fun Kern.ck(k: String, v: Any? = null, a: Any? = null, b: Any? = null) = send("ckDo", JSONObject().put("k", k).put("v", v).put("a", a).put("b", b))
private fun JSONArray.strs() = List(length()) { getString(it) }
private const val QUELLEN = "https://transitous.org/sources/"

/** Einchecken in Schritten (wie js/views/checkin.js): Start, Abfahrt, Ausstieg, Bestätigen. st: Bahnhof aus der Adresse, tafel: als Abfahrtstafel geöffnet */
@Composable
fun EincheckenSeite(st: String, tafel: Boolean, sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; var ready by remember { mutableStateOf(false) }; val v = ansicht("checkin", tick = 15_000); val focus = LocalFocusManager.current; var find by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { kern.call("ckOpen", JSONObject().put("st", st).put("board", tafel)); ready = true }
  DisposableEffect(Unit) { onDispose { kern.send("ckClose") } }
  val step = v?.getString("step") ?: "start"; val layer = ready && v?.optBoolean("layer") == true
  BackHandler(layer) { focus.clearFocus(); kern.ck("back") }
  val ord = listOf("start", "board", "exit", "confirm"); var was by remember { mutableStateOf(step) }; val move = bewegt(); val x = remember { Animatable(0f) }
  LaunchedEffect(step) { val d = ord.indexOf(step).compareTo(ord.indexOf(was)); was = step; focus.clearFocus(); if (d != 0 && move) { x.snapTo(d.toFloat()); x.animateTo(0f, tween(440, easing = CubicBezierEasing(.2f, .9f, .25f, 1f))) } }
  key(step) {
    val f = if (v != null && ready && step == "confirm") remember(v.getInt("rev")) { Angaben(v.getJSONObject("f"), { k, t -> kern.send("ckSet", JSONObject().put("k", k).put("v", t)) }) { null } } else null
    Seite(if (tafel) "Abfahrten" else "Einchecken", sh, band, kopf = step == "start" || step == "board" || v?.optBoolean("manual") == true, foot = if (f != null) ({ Senden(v!!) }) else null) {
      if (v == null || !ready) return@Seite
      Column(Modifier.fillMaxWidth().graphicsLayer { translationX = x.value * 32.dp.toPx(); alpha = 1f - kotlin.math.abs(x.value) }) {
        when (step) { "start" -> Start(v, find) { find = false }; "board" -> Tafel(v) { find = true }; "exit" -> Ausstieg(v); else -> if (v.getBoolean("manual")) VonHand(v, f!!) else Bestaetigen(v, f!!) }
      }
    }
  }
}

// ---------- Teile ----------
@Composable fun Luft(h: Int) = Spacer(Modifier.height(h.dp))
@Composable private fun Abschnittstitel(t: String, top: Int = 26) = T(t, Modifier.padding(start = 4.dp, end = 4.dp, top = top.dp, bottom = 10.dp).semantics { heading() }, 17, 650, ls = -.015, lh = 1.2)
@Composable fun Kreisel() { val c = F.ln; val a = F.info; val r = if (bewegt()) rememberInfiniteTransition(label = "k").animateFloat(0f, 360f, infiniteRepeatable(tween(700, easing = LinearEasing), RepeatMode.Restart), label = "k").value else 0f
  Canvas(Modifier.size(16.dp)) { val w = 2.dp.toPx(); val o = Offset(w / 2, w / 2); val s = Size(size.width - w, size.height - w); drawArc(c, 0f, 360f, false, o, s, style = Stroke(w)); drawArc(a, -135f + r, 90f, false, o, s, style = Stroke(w)) } }
@Composable fun Laden(t: String, modifier: Modifier = Modifier) = Row(modifier, Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Kreisel(); Mu(t) }
@Composable private fun Leise(t: String, label: String = t, onClick: () -> Unit) = Box(Modifier.heightIn(min = 44.dp).clip(Pill).tap(onClick = onClick).semantics(true) { contentDescription = label }.padding(10.dp), Alignment.Center) { if (t == "x") Symbol("x", 18.dp, F.mu) else T(t, size = 14, weight = 600, color = F.mu) }
/** Zeile, die man seitlich schieben kann, bis an den Rand */
@Composable fun Reihe(gap: Dp, modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) = Row(modifier.ueber(16, 16, 0).horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), Arrangement.spacedBy(gap), Alignment.CenterVertically, content)
@Composable private fun Reiter(t: String, on: Boolean, extra: String = "", onClick: () -> Unit) { val c = F.ac; Row(Modifier.height(44.dp).drawBehind { if (on) drawRect(c, Offset(0f, size.height - 2.dp.toPx()), Size(size.width, 2.dp.toPx())) }.tap(role = Role.Tab, onClick = onClick).semanticsOn(on), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { T(t, size = 14, weight = if (on) 700 else 500, color = if (on) F.tx else F.mu, lines = 1); if (extra.isNotEmpty()) Mu(extra, lines = 1) } }
@Composable private fun Rahmenkarte(onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) = Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(F.card).border(2.dp, F.info, RoundedCornerShape(24.dp)).then(if (onClick != null) Modifier.tap(onClick = onClick) else Modifier).padding(18.dp), content = content)
@Composable private fun Weiter() = T("›", color = F.mu)
@Composable private fun Fremd(vor: String, nach: String, modifier: Modifier = Modifier) { val go = offnen(); val l = F.link; T(buildAnnotatedString { append(vor); withStyle(SpanStyle(l)) { append("Transitous") }; append(" ("); withStyle(SpanStyle(l)) { append("Datenquellen") }; append(")$nach") }, modifier.tap("Datenquellen öffnen") { go(QUELLEN) }, 12, color = F.mu) }
@Composable fun Suche(value: String, hint: String, focus: FocusRequester = remember { FocusRequester() }, modifier: Modifier = Modifier, done: () -> Unit = {}, lupe: Boolean = true, onChange: (String) -> Unit) { val src = remember { MutableInteractionSource() }; val on by src.collectIsFocusedAsState(); BasicTextField(value, onChange, modifier.focusRequester(focus).semantics { contentDescription = hint }, textStyle = style(16, 400, F.tx), singleLine = true, interactionSource = src, cursorBrush = SolidColor(F.ac),
  keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search, autoCorrectEnabled = false), keyboardActions = KeyboardActions(onSearch = { done() }), decorationBox = { Row(Modifier.fillMaxWidth().clip(Pill).background(F.card).border(2.dp, if (on) F.ac else Color.Transparent, Pill).padding(start = if (lupe) 15.dp else 18.dp, end = 15.dp, top = 14.dp, bottom = 14.dp), Arrangement.spacedBy(9.dp), Alignment.CenterVertically) { if (lupe) Symbol("search", 18.dp, F.mu); Box(Modifier.weight(1f)) { if (value.isEmpty()) T(hint, color = F.mu, lines = 1); it() } } }) }

@Composable private fun Fehler(e: JSONObject) { val kern = LocalKern.current; val ctx = LocalContext.current; val b = e.getJSONArray("btn").strs()
  Karte(Modifier.semantics { }) { T(e.getString("t"), weight = 700); T(e.getString("sub"), Modifier.padding(top = 2.dp), 14, color = F.mu)
    @OptIn(ExperimentalLayoutApi::class) FlowRow(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) {
      b.forEach { k -> when (k) { "gps" -> Knopf("Nochmals", if (e.getBoolean("soft")) "s" else "", true) { kern.ck("gps") }; "retry" -> Knopf("Nochmals", "", true) { kern.ck("retry") }; "hand" -> Knopf("Von Hand erfassen", "s", true) { kern.ck("manual") }; else -> Knopf("Bahnhof suchen", if (b[0] == "find") "" else "s", true) { kern.ck("search") } } }
      if (e.getBoolean("denied")) Knopf("Einstellungen", "s", true) { ctx.startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", ctx.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } } } }
@Composable private fun Umsteigen(t: JSONObject) { val kern = LocalKern.current; val w = t.optJSONObject("walk")
  @Composable fun karte(a: String, b: String, name: String?) = Rahmenkarte({ kern.ck("goOn", t.getInt("id"), name) }) { Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Mu(a); T(b, weight = 700) }; Weiter() } }
  karte("Umsteigen", "Weiter ab ${t.getString("to")}", null); if (w != null) { Luft(12); karte("${w.getInt("min")} Min. zu Fuss", "Weiter mit dem Zug ab ${w.getString("name")}", w.getString("name")) } }
/** Kopf beim Ausstieg und beim Bestätigen (statt des Seitentitels): Zurück und die gewählte Abfahrt */
@Composable private fun Kopfzeile(content: @Composable RowScope.() -> Unit) { val kern = LocalKern.current; Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Box(Modifier.size(44.dp).clip(Pill).tap { kern.ck("back") }.semantics { contentDescription = "Zurück" }, Alignment.Center) { Symbol("back", 22.dp) }; content() } }
/** Zeile mit Pfeil, die etwas darunter aufklappt */
@Composable private fun Ausklapp(t: String, sub: String, open: Boolean, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).tap(onClick = onClick).padding(16.dp, 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(t, weight = 700); Mu(sub) }; Symbol("back", 18.dp, F.mu, Modifier.graphicsLayer { rotationZ = if (open) 90f else -90f }) }
@Composable private fun Ausfall() = Box(Modifier.padding(bottom = 12.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFFA92638)).padding(14.dp, 10.dp)) { T("Dieser Zug fällt aus.", size = 14, weight = 700, color = Color.White) }
@Composable private fun Leer(t: String) = T(t, Modifier.fillMaxWidth().padding(14.dp, 28.dp), color = F.mu, align = TextAlign.Center)

/** Umschalter oben beim Einchecken und bei den Reisen */
@Composable fun ReiseWahl(on: String) { val weg = LocalWeg.current; Auswahl(listOf("ck" to "Einchecken", "re" to "Reise planen"), on) { weg.statt(if (it == "re") "#/reise" else "#/checkin") }; Luft(12) }

// ---------- Start ----------
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Start(v: JSONObject, find: Boolean, found: () -> Unit) {
  val kern = LocalKern.current; var q by rememberSaveable { mutableStateOf("") }; val fr = remember { FocusRequester() }; LaunchedEffect(find) { if (find) { fr.requestFocus(); found() } }
  ReiseWahl("ck")
  v.optJSONObject("err")?.let { Fehler(it); Luft(12) }
  v.optJSONObject("plan")?.let { p -> ReiseKarte(p) { kern.ck("plan", p.getInt("id"), p.getInt("i")) }; Luft(12) }
  v.optJSONObject("transfer")?.let { Umsteigen(it); Luft(12) }
  Karte {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Suche(q, "Bahnhof suchen", fr, Modifier.weight(1f), { kern.send("ckHit", JSONObject().put("i", 0).put("q", q)) }) { q = it; kern.send("ckSearch", JSONObject().put("q", it)) }; Knopf("In der Nähe", "s", true, Modifier.heightIn(min = 46.dp)) { kern.ck("gps") } }
    val hits = v.getJSONArray("hits").list(); if (q.isNotBlank() && hits.isNotEmpty()) Column(Modifier.padding(top = 8.dp).fillMaxWidth()) { hits.forEachIndexed { i, h -> if (i > 0) Strich(); Row(Modifier.fillMaxWidth().tap { kern.send("ckHit", JSONObject().put("i", i)) }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T(h.getString("n"), Modifier.weight(1f), weight = 700); h.getString("code").let { if (it.isNotEmpty()) Marke(it) }; h.getString("land").let { if (it.isNotEmpty()) Marke(it) } } } }
    Box(Modifier.padding(top = 8.dp).heightIn(min = 44.dp).tap { kern.ck("find") }, Alignment.CenterStart) { T("Schon unterwegs? Fahrt erkennen", size = 14, weight = 600, color = F.link) }
    val recent = v.getJSONArray("recent").strs(); if (recent.isNotEmpty()) FlowRow(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) { recent.forEach { n -> Box(Modifier.widthIn(max = 182.dp)) { Chip(n) { kern.send("ckPick", JSONObject().put("st", n)) } } } } }
  val routes = v.getJSONArray("routes").list(); if (routes.isNotEmpty()) { Abschnittstitel("Meine Strecken"); Liste(routes.map { r -> { Row(Modifier.fillMaxWidth().tap { kern.send("ckPick", JSONObject().put("st", r.getString("a")).put("hint", r.getString("b"))) }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(r.getString("a")) }; append(" → " + r.getString("b")) }, Modifier.weight(1f), lines = 1); Weiter() } } }) }
  Luft(12); Karte { var open by rememberSaveable { mutableStateOf(v.getBoolean("late")) }; LaunchedEffect(v.getBoolean("late")) { if (v.getBoolean("late")) open = true }; var d by rememberSaveable { mutableStateOf(v.getString("date")) }; var t by rememberSaveable { mutableStateOf(v.getString("time")) }; var to by rememberSaveable { mutableStateOf(v.getString("to")) }; val at = { kern.ck("lateAt", null, d, t) }
    Klappe("Andere Fahrt erfassen", open) { open = !open }
    if (open) { T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append("Nachtragen:") }; append(" Datum, Zeit und Ziel wählen, dann oben den Bahnhof. Züge, die im Ziel halten, stehen zuoberst. Nachträglich gibt es nur 1 Punkt.") }, Modifier.padding(top = 8.dp), 13, color = F.mu)
      Zwei({ Datum("Datum (leer = heute)", d) { d = it; at() } }, { Zeit("Zeit", t) { t = it; at() } }); Feld("Nach (optional)", to, { to = it.take(60); kern.ck("lateTo", to) }, hint = "z. B. Zürich HB")
      Mu("Der Fahrplan reicht etwa 7 Tage zurück. Ältere Fahrten oder Fahrten ohne Fahrplan:", Modifier.padding(top = 12.dp, bottom = 8.dp)); Knopf("Fahrt von Hand erfassen", "s") { kern.ck("manual") } } }
}
@Composable fun Klappe(t: String, open: Boolean, size: Int = 16, color: Color = F.tx, onClick: () -> Unit) = Row(Modifier.ueber(0, 0, if (size == 16) 10 else 0, if (size == 16) 10 else 0).fillMaxWidth().heightIn(min = 44.dp).tap(onClick = onClick), verticalAlignment = Alignment.CenterVertically) { if (size == 16) Dreieck(open, color); T(t, Modifier.weight(1f), size, 600, color) }
@Composable fun Dreieck(open: Boolean, c: Color) = Canvas(Modifier.padding(end = 7.dp).size(10.dp)) { val w = size.width; drawPath(androidx.compose.ui.graphics.Path().apply { if (open) { moveTo(0f, w * .1f); lineTo(w, w * .1f); lineTo(w / 2, w * .95f) } else { moveTo(w * .1f, 0f); lineTo(w * .95f, w / 2); lineTo(w * .1f, w) }; close() }, c) }

// ---------- Abfahrtstafel ----------
/** «Fahrt erkennen»: sucht, zur Wahl, Einstieg */
@Composable private fun Erkannt(r: JSONObject) { val kern = LocalKern.current; val b = r.optJSONObject("badge")
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { if (r.optBoolean("spin")) Kreisel(); if (b != null) Linie(b); Column(Modifier.weight(1f)) { T(r.getString("t"), weight = 700); r.optString("sub").let { if (it.isNotEmpty()) Mu(it) } }; Leise("x", "Schliessen") { kern.ck("noRide") } }
    r.optJSONArray("cands").list().forEachIndexed { i, c -> if (i > 0) Strich() else Luft(6); Row(Modifier.fillMaxWidth().tap { kern.ck("ride", i) }.padding(vertical = 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Linie(c.getJSONObject("badge")); Column(Modifier.weight(1f)) { T(c.getString("t"), weight = 700, lines = 1); Mu(c.getString("sub")) }; Weiter() } }
    r.optJSONArray("stops").list().forEachIndexed { i, s -> if (i > 0) Strich() else Luft(6); Row(Modifier.fillMaxWidth().tap { kern.ck("rideAt", i) }.padding(vertical = 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Row(Modifier.weight(1f), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { T(s.getString("n"), Modifier.weight(1f, false), weight = 700, lines = 1); if (s.getBoolean("tip")) Marke("Vorschlag") }; Mu(s.getString("t")) } }
    if (r.optBoolean("src")) Fremd("Erkannt aus GPS und Fahrplan von ", "", Modifier.padding(top = 6.dp))  }
@Composable
private fun Tafel(v: JSONObject, search: () -> Unit) {
  val kern = LocalKern.current; val weg = LocalWeg.current; val has = v.getBoolean("has"); val change = { search(); kern.ck("search") }
  ReiseWahl("ck")
  Row(Modifier.fillMaxWidth().clip(Pill).background(F.card).padding(5.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
    Row(Modifier.weight(1f).heightIn(min = 44.dp).clip(Pill).tap(onClick = change).padding(start = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Symbol("search", 18.dp, F.mu); T("Bahnhof suchen", color = F.mu, lines = 1) }
    if (has) Row(Modifier.heightIn(min = 44.dp).clip(Pill).background(F.up).tap { kern.ck("when") }.padding(horizontal = 15.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Symbol("clock", 16.dp); T(v.getString("when"), size = 14, weight = 600, lines = 1) } }
  if (has && v.getBoolean("whenOpen")) { Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp)) { Chip("−30 Min.") { kern.ck("shift", -30) }; Chip("Jetzt", !v.getBoolean("whenSet")) { kern.ck("now") }; Chip("+30 Min.") { kern.ck("shift", 30) } }
    val d = v.getString("date"); val t = v.getString("time"); Zwei({ Datum("Datum", d) { kern.ck("at", null, it, t) } }, { Zeit("Zeit", t) { kern.ck("at", null, d, it) } }); Luft(8) }
  Luft(12); v.optJSONObject("ride")?.let { r -> Rahmenkarte { Erkannt(r) }; Luft(12) }
  v.optJSONObject("transfer")?.let { Umsteigen(it); Luft(12) }
  val quick = v.getJSONArray("quick").list(); if (quick.isNotEmpty()) { Karte(pad = 0.dp) { T("Deine Strecke", Modifier.padding(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 4.dp), 17, 650, ls = -.015, lh = 1.2)
    quick.forEachIndexed { i, x -> if (i > 0) Strich(); Row(Modifier.fillMaxWidth().padding(16.dp, 13.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Row(Modifier.weight(1f).heightIn(min = 44.dp).tap { kern.ck("train", x.getInt("j")) }, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Linie(x.getJSONObject("badge")); Column(Modifier.weight(1f)) { T("→ " + x.getString("to"), weight = 700, lines = 1); Mu(x.getString("sub"), lines = 1) } }; Knopf("Einchecken", "", true) { kern.ck("quick", x.getInt("j"), x.getString("to")) } } } }; Luft(14) }
  if (v.getBoolean("back")) Row(Modifier.heightIn(min = 44.dp).tap { kern.ck("near", -1) }, Arrangement.spacedBy(4.dp), Alignment.CenterVertically) { Symbol("back", 18.dp, F.link); T("Alle in der Nähe", size = 14, weight = 600, color = F.link) }
  listOf("modes" to "mode", "filters" to "filter").forEach { (k, a) -> v.getJSONArray(k).list().let { l -> if (l.isNotEmpty()) Reihe(8.dp, Modifier.padding(bottom = 10.dp)) { l.forEach { n -> Chip(n.getString("t"), n.getBoolean("on")) { kern.ck(a, n.getString("k")) } } } }
    if (a == "mode") { v.optJSONObject("sx")?.let { x -> Row(Modifier.padding(bottom = 10.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(F.warn.copy(.14f)).border(1.dp, F.warn.copy(.4f), RoundedCornerShape(12.dp)).tap { weg.go("#/stoerungen") }.padding(12.dp, 10.dp), Arrangement.spacedBy(10.dp)) { Symbol("warn", 16.dp, F.warn, Modifier.padding(top = 2.dp)); Column(Modifier.weight(1f)) { x.getJSONArray("L").list().forEach { s -> val m = F.mu; T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(s.getString("t")) }; if (s.getString("d").isNotEmpty()) withStyle(SpanStyle(m, 13.sp)) { append(" · " + s.getString("d")) } }, size = 14) }; x.getString("lifts").let { if (it.isNotEmpty()) Mu(it) } }; Mu("›") } }
      if (v.getBoolean("fallback")) Mu("Ersatz-Fahrplan von search.ch (der übliche Dienst ist gerade nicht erreichbar).", Modifier.padding(bottom = 10.dp))
      if (v.getBoolean("old7")) { Karte { T("Der Fahrplan-Dienst liefert nur etwa die letzten 7 Tage. Für ältere Fahrten:"); Box(Modifier.heightIn(min = 44.dp).tap { kern.ck("manual") }, Alignment.CenterStart) { T("Fahrt von Hand erfassen", size = 14, weight = 600, color = F.link) } }; Luft(10) } } }
  v.getString("title").let { t -> if (t.isNotEmpty()) Row(Modifier.padding(start = 4.dp, top = 6.dp, bottom = 8.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { if (v.getBoolean("spin")) Kreisel(); T(t, Modifier.semantics { heading() }, 17, 700, ls = -.015, lh = 1.2) } }
  val err = v.optJSONObject("err")
  if (err != null) Fehler(err) else if (v.getBoolean("busy")) { Platzhalter(); Luft(12); Platzhalter() } else if (v.getBoolean("empty")) Karte { Leer("Keine Abfahrten mit diesem Filter.") } else {
    if (v.getBoolean("still")) Mu("Im Moment fährt nichts mehr.", Modifier.padding(start = 4.dp, top = 6.dp))
    v.getJSONArray("groups").each { g -> Row(Modifier.padding(start = 4.dp, end = 4.dp, top = 6.dp, bottom = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T(g.getString("n"), Modifier.weight(1f).semantics { heading() }, 17, 700, ls = -.015, lh = 1.2); Mu(g.getString("d"), lines = 1) }
      Karte(pad = 0.dp) { g.getJSONArray("rows").list().forEachIndexed { i, r -> if (i > 0) Strich(); Abfahrt(r) { kern.ck("train", r.getInt("j")) } }
        g.getString("all").let { if (it.isNotEmpty()) { Strich(); Box(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap { kern.ck("near", g.getInt("i")) }.semantics(true) { contentDescription = "$it ab ${g.getString("n")}" }.padding(16.dp, 10.dp), Alignment.CenterStart) { T(it, size = 14, weight = 600, color = F.link) } } } }; Luft(12) } }
  if (v.getBoolean("extra")) { Luft(4); Karte(pad = 0.dp) { if (!v.getBoolean("whenSet")) { val open = v.getBoolean("goneOpen")
    Ausklapp("Schon im Zug?", "Fahrt erkennen oder eben abgefahrene zeigen", open) { kern.ck("gone") }
    if (open) { val gone = v.getJSONArray("gone").list(); Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 12.dp)) { v.optJSONObject("low")?.let { Erkannt(it) }; if (v.getBoolean("rideFind")) Knopf("Fahrt erkennen", "s") { kern.ck("find") }; Mu(if (gone.isEmpty()) "In den letzten 15 Minuten ist hier nichts abgefahren." else "In den letzten 15 Minuten abgefahren:", Modifier.padding(top = 12.dp)) }
      gone.forEach { r -> Strich(); Abfahrt(r) { kern.ck("train", r.getInt("j")) } } }; Strich() }
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).tap { search(); kern.ck("late") }.padding(16.dp, 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T("Frühere Fahrt nachtragen", Modifier.weight(1f), weight = 700); Weiter() } } }
  v.getJSONArray("other").list().let { l -> if (l.isNotEmpty()) { Abschnittstitel("Weitere Haltestellen"); Liste(l.map { x -> { Row(Modifier.fillMaxWidth().tap { kern.ck("near", x.getInt("i")) }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T(x.getString("n"), Modifier.weight(1f), weight = 700, lines = 1); Mu(x.getString("d"), lines = 1); Weiter() } } }) } }
  v.getString("stand").let { if (it.isNotEmpty()) Mu(it, Modifier.fillMaxWidth().padding(top = 8.dp), align = TextAlign.Center) }
  if (v.getBoolean("tr")) Fremd("Fahrplan im Ausland: ", " · © OpenStreetMap", Modifier.padding(2.dp, 10.dp))
}
@Composable
private fun Abfahrt(r: JSONObject, onClick: () -> Unit) { val f = F; val gone = r.getBoolean("gone"); val col = if (r.getBoolean("past")) f.mu else f.tx; val cut = if (gone) TextDecoration.LineThrough else null; val dim = if (gone) col.copy(.6f) else col
  @Composable fun klein(s: JSONArray) { if (s.length() > 0) T(buildAnnotatedString { s.each { p -> withStyle(when (p.optString("s")) { "at" -> SpanStyle(f.tx, fontWeight = FontWeight(600)); "bad" -> SpanStyle(f.bad); else -> SpanStyle() }) { append(p.getString("t")) } } }, size = 13, color = f.mu) }
  Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).tap(onClick = onClick).padding(16.dp, 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { val a = r.getString("a"); val b = r.getString("b")
    Column(Modifier.widthIn(min = mitSchrift(40)), horizontalAlignment = Alignment.CenterHorizontally) { T(buildAnnotatedString { withStyle(SpanStyle(textDecoration = cut)) { append(a) } }, size = if (b.isNotEmpty() && a.length < 3) 21 else 15, weight = 700, color = dim, ls = -.02, lh = 1.1, lines = 1); if (b.isNotEmpty()) Mu(b, size = 12, lines = 1) }
    Linie(r.getJSONObject("badge"))
    Column(Modifier.weight(1f)) { T(buildAnnotatedString { withStyle(SpanStyle(textDecoration = cut)) { append(r.getString("to")) } }, weight = 700, color = dim, lh = 1.25); klein(r.getJSONArray("sub")); klein(r.getJSONArray("more")) }
    val pl = r.getString("pl"); val old = r.getString("old"); if (pl.isNotEmpty()) Column(Modifier.semantics(true) { contentDescription = "Gleis $pl" + if (old.isNotEmpty()) ", statt $old" else "" }, horizontalAlignment = Alignment.CenterHorizontally) { Mu("Gleis", size = 12, lines = 1); T(buildAnnotatedString { append(pl); if (old.isNotEmpty()) { append(" "); withStyle(SpanStyle(f.mu, 13.sp, FontWeight(500), textDecoration = TextDecoration.LineThrough)) { append(old) } } }, size = 18, weight = 700, color = if (old.isNotEmpty()) f.bad else col, lh = 1.15, lines = 1) } } }

// ---------- Ausstieg ----------
@Composable
private fun Ausstieg(v: JSONObject) {
  val kern = LocalKern.current; var q by remember { mutableStateOf(v.getString("q")) }; val b = v.getJSONObject("badge"); val track = v.getBoolean("track"); val fill = v.optJSONObject("fill")
  val go = v.optJSONObject("go")
  Kopfzeile { Linie(b); Column(Modifier.weight(1f)) { T(v.getString("to"), weight = 700, lines = 1); Mu(v.getString("sub"), lines = 2) } }; if (v.getBoolean("out")) Ausfall()
  T("Wo steigst du aus?", Modifier.padding(start = 2.dp, top = 8.dp, bottom = 12.dp).semantics { heading() }, 25, 700, ls = -.025, lh = 1.2)
  val fav = v.getJSONArray("fav").list(); val stops = v.getJSONArray("stops").list(); val parts = v.getJSONArray("parts").list()
  if (fav.isNotEmpty()) Row(Modifier.padding(bottom = 12.dp).height(IntrinsicSize.Min), Arrangement.spacedBy(10.dp)) { fav.forEach { s -> Column(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(20.dp)).background(Board).tap { kern.ck("exit", s.getInt("i"), s.getInt("w")) }.padding(16.dp, 13.dp)) { T(s.getString("n"), weight = 700, color = Color.White, lh = 1.25); if (trifft(go, s)) Gesendet(go!!, Color.White) else s.getString("an").let { if (it.isNotEmpty()) T("an $it" + s.getString("late").let { d -> if (d.isEmpty()) "" else " $d" }, size = 13, color = Color.White.copy(.8f)) } } } }
  if (v.getBoolean("many")) { Suche(q, "Halt suchen") { q = it; kern.ck("exitQ", it) }; Luft(12) }
  v.getString("head").let { if (it.isNotEmpty()) Abschnittstitel(it, 14) }
  if (stops.isNotEmpty()) Haltliste(stops, if (track) b else null, fill, go) else if (v.getBoolean("loading")) Karte { Laden("Halte werden geladen …") } else if (v.getBoolean("none")) Karte { Leer("Keine Halte. Bitte von Hand erfassen.") }
  if (v.getBoolean("more")) Laden("Weitere Halte werden geladen …", Modifier.padding(2.dp, 10.dp))
  parts.forEach { p -> Abschnittstitel(p.getString("t")); p.getString("at").let { if (it.isNotEmpty()) T(it, Modifier.padding(start = 4.dp, bottom = 10.dp).ueber(0, 0, 0, 8), 13, 500, F.mu) }; Haltliste(p.getJSONArray("stops").list(), if (track) b else null, fill, go) }
  v.getString("short").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(2.dp, 10.dp)) }
  val fz = v.getJSONObject("fz"); val load = fz.getBoolean("load"); val all = LocalBlaetter.current
  LaunchedEffect(v.optJSONObject("sure") != null) { v.optJSONObject("sure")?.let { nachfragen(kern, all, it) } }
  if (load || fz.has("strip")) { Luft(14); Karte(pad = 0.dp) {
    if (load) Laden("Wagenreihung wird geladen …", Modifier.heightIn(min = 56.dp).padding(16.dp, 18.dp)) else if (fz.has("strip")) { val open = fz.getBoolean("open"); Ausklapp("Wagenreihung", fz.getString("short"), open) { kern.ck("fz") }
      if (open) Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 14.dp)) { fz.getString("track").let { if (it.isNotEmpty()) Mu(it) }; fz.optJSONObject("occ")?.let { Auslastung(it) }; Sektoren(fz.getJSONArray("sum").strs()); val p = fz.getJSONArray("parts").list(); if (p.isNotEmpty()) Kasten { p.forEach { T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(it.getString("s")) }; append(" → " + it.getString("to")) }) } }; Wagenreihung(fz.getJSONObject("strip"), acc = fz.optJSONObject("acc")); T("laut Plan, kann abweichen", Modifier.padding(top = 4.dp), 12, color = F.mu) } } } }
  if (v.getBoolean("tr")) Fremd("Fahrplan im Ausland: ", " · © OpenStreetMap", Modifier.padding(2.dp, 10.dp))
}
private fun trifft(go: JSONObject?, s: JSONObject) = go != null && go.getInt("i") == s.getInt("i") && go.getInt("w") == s.getInt("w")
/** Kurze Rückfrage nach dem Ausstieg (wie sure in js/views/checkin.js); schliessen = anderer Halt */
private fun nachfragen(kern: Kern, all: Blaetter, q: JSONObject) { var a = ""; fun ende(b: Blatt, k: String) { if (a.isEmpty()) { a = k; b.close() } }
  all.open(q.getString("title"), onClose = { kern.ck("sure", a) }) { b -> val l = q.getJSONObject("badge"); val track = q.getString("track"); val late = q.getString("late")
    Column(Modifier.padding(vertical = 14.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(F.soft).padding(16.dp)) {
      Row(Modifier.padding(bottom = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Linie(l); T(q.getString("towards"), Modifier.weight(1f), weight = 700, lines = 1); Mu(q.getString("min"), lines = 1) }
      VonNach(q, F.line(l.getString("k")), F.soft)
      if (track.isNotEmpty() || late.isNotEmpty()) Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(10.dp)) { if (track.isNotEmpty()) T(track, size = 14, weight = 600); if (late.isNotEmpty()) T(late, size = 14, weight = 600, color = F.bad) } }
    Knopf("Einchecken") { ende(b, "go") }; Luft(4); Box(Modifier.fillMaxWidth().heightIn(min = 48.dp).tap { ende(b, "fill") }, Alignment.Center) { T("Zuerst Angaben ausfüllen", weight = 600, color = F.mu) } } }
/** Halt, mit dem gerade eingecheckt wird: dreht, danach der Haken */
@Composable private fun Gesendet(go: JSONObject, color: Color) = Box(Modifier.size(20.dp).semantics { contentDescription = if (go.getBoolean("done")) "Eingecheckt" else "Wird gesendet" }, Alignment.Center) { if (go.getBoolean("done")) Symbol("check", 20.dp, color) else Kreisel() }
/** Halte zum Antippen; mit Linie links, die sich bis zum gewählten Halt füllt */
@Composable
private fun Haltliste(stops: List<JSONObject>, badge: JSONObject?, fill: JSONObject?, go: JSONObject? = null) { val kern = LocalKern.current; val card = F.card; val c = if (badge != null) F.line(badge.getString("k")) else F.mu
  val to = if (fill == null) -1 else stops.indexOfFirst { it.getInt("i") == fill.getInt("i") && it.getInt("w") == fill.getInt("w") }; val p = remember { Animatable(0f) }; val move = bewegt(); LaunchedEffect(to) { p.snapTo(0f); if (to >= 0) if (move) p.animateTo(1f, tween(280)) else p.snapTo(1f) }
  Karte(pad = 0.dp) { stops.forEachIndexed { k, s -> if (k > 0 && badge == null) Strich()
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).tap { kern.ck("exit", s.getInt("i"), s.getInt("w")) }.then(if (badge == null) Modifier else Modifier.drawBehind { val u = 1.dp.toPx(); val mid = size.height / 2; drawRect(lerp(card, c, .28f), Offset(24 * u, 0f), Size(4 * u, if (k == stops.lastIndex) mid else size.height))
      val full = if (to >= 0) (p.value * (to + .5f) - k).coerceIn(0f, if (k == to) .5f else 1f) else 0f; if (full > 0) drawRect(c, Offset(24 * u, 0f), Size(4 * u, size.height * full)); val end = k == to && p.value > .9f; val o = Offset(26 * u, mid); val r = if (end) 14 * u else 11 * u; drawCircle(if (end) c else card, r, o); if (!end) drawCircle(lerp(card, c, .45f), 9 * u, o, style = Stroke(4 * u)) })
      .padding(start = if (badge == null) 16.dp else 50.dp, end = 16.dp, top = 13.dp, bottom = 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T(s.getString("n"), Modifier.weight(1f), weight = 700); if (trifft(go, s)) Gesendet(go!!, F.tx) else Zeiten(s) } } } }
@Composable private fun Zeiten(s: JSONObject) = Column(horizontalAlignment = Alignment.End) { val an = s.getString("an"); val ab = s.getString("ab"); val late = s.getString("late"); if (an.isNotEmpty()) T(buildAnnotatedString { append(an); if (late.isNotEmpty()) withStyle(SpanStyle(F.bad)) { append(" $late") } }, weight = 600, lh = 1.25, lines = 1); if (ab.isNotEmpty()) Mu("ab $ab", lines = 1) }

/** Gespeicherte Reise: nächster Zug (wie planCard in js/views/plan.js) */
@Composable fun ReiseKarte(p: JSONObject, onGo: () -> Unit) = Karte(Modifier.border(1.dp, F.info.copy(.35f), RoundedCornerShape(24.dp))) { val weg = LocalWeg.current; Row(Modifier.tap("Reise ansehen") { weg.go("#/reise/" + p.getInt("id")) }) { T(buildAnnotatedString { append("Deine Reise nach "); withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(p.getString("to")) }; append(" ›") }, Modifier.weight(1f), 13, color = F.mu); Mu(p.getString("nr")) }
    Row(Modifier.padding(top = 6.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Linie(p.getJSONObject("badge")); Column(Modifier.weight(1f)) { Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) { T(p.getString("t"), Modifier.weight(1f, false), weight = 700, lines = 1); Mu(p.getString("pl"), lines = 1) }; Mu(p.getString("sub"), lines = 1) } }
    if (p.getBoolean("soon")) { Luft(10); Knopf("Einchecken") { onGo() } } else Mu(p.getString("wait"), Modifier.padding(top = 8.dp)) }

// ---------- Wagenreihung ----------
@Composable private fun Titel2(t: String, modifier: Modifier = Modifier) = T(t, modifier.semantics { heading() }, 17, 650, ls = -.015, lh = 1.2)
@Composable fun Kasten(content: @Composable ColumnScope.() -> Unit) = Column(Modifier.padding(top = 4.dp, bottom = 8.dp).fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(F.soft).padding(10.dp, 8.dp), Arrangement.spacedBy(2.dp), content = content)
@OptIn(ExperimentalLayoutApi::class)
@Composable fun Sektoren(l: List<String>) { if (l.isNotEmpty()) FlowRow(Modifier.padding(top = 6.dp, bottom = 2.dp), Arrangement.spacedBy(12.dp), Arrangement.spacedBy(2.dp)) { l.forEach { T(it, size = 14, weight = 600) } } }
@Composable private fun Fz(k: String, size: Dp, color: Color) { val ctx = LocalContext.current; val p = remember(k) { Symbole.get(ctx, "fz-$k") }; Canvas(Modifier.size(size)) { val s = this.size.width / 16; drawContext.transform.scale(s, s, Offset.Zero); p.forEach { drawPath(it, color, style = Stroke(1.6f, cap = StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round)) } } }
/** Auslastung laut Prognose: pro Klasse drei Balken und Text (wie occHtml) */
@Composable fun Auslastung(o: JSONObject) = Column(Modifier.padding(top = 8.dp, bottom = 8.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(F.tx.copy(.05f)).padding(12.dp, 10.dp)) { val mu = F.mu
  T(buildAnnotatedString { append(o.getString("t")); withStyle(SpanStyle(mu)) { append(" · Prognose: opentransportdata.swiss") } }, size = 13)
  o.getJSONArray("rows").list().forEach { r -> val n = r.getInt("l"); val on = when (n) { 1 -> F.ok; 2 -> F.warn; else -> F.bad }; val off = F.ln
    Row(Modifier.padding(top = 4.dp).semantics(true) {}, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { T(r.getString("c"), Modifier.widthIn(min = 72.dp), 15)
      Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) { for (i in 1..3) Box(Modifier.size(16.dp, 8.dp).clip(RoundedCornerShape(3.dp)).background(if (i <= n) on else off)) }; T(r.getString("t"), size = 15, weight = 600) } }
  o.getString("peak").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 6.dp), 14, 600) } }
/** Leiste wie trainStrip in js/views/formation.js. onCar: Wagen antippen */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Wagenreihung(s: JSONObject, legend: Boolean = true, acc: JSONObject? = null, onCar: ((Int) -> Unit)? = null) { val dir = s.getString("dir"); val f = F; val scroll = rememberScrollState(); val dens = LocalDensity.current
  // eigener Wagen in die Mitte
  LaunchedEffect(Unit) { val l = s.getJSONArray("cars").list(); val k = l.indexOfFirst { it.getBoolean("me") }; if (k >= 0) { val room = snapshotFlow { scroll.viewportSize to scroll.maxValue }.first { it.first > 0 && it.second < Int.MAX_VALUE }.first; val x = s.getInt("left") + l.take(k).sumOf { it.getInt("w") + 2 + if (it.getBoolean("gap")) 6 else 0 } + l[k].getInt("w") / 2; scroll.scrollTo((x * dens.density - room / 2).toInt().coerceAtLeast(0)) } }
  if (dir.isNotEmpty()) T(if (dir == "left") "‹‹ Fahrtrichtung" else "Fahrtrichtung ››", Modifier.fillMaxWidth().padding(top = 8.dp), 12, 700, f.info, align = if (dir == "left") TextAlign.Start else TextAlign.End)
  Column(Modifier.padding(top = 4.dp).fillMaxWidth().horizontalScroll(scroll).padding(bottom = 6.dp)) {
    s.getJSONArray("to").list().let { l -> if (l.isNotEmpty()) Row(Modifier.padding(start = s.getInt("left").dp, bottom = 4.dp)) { l.forEach { x -> val t = x.getString("t"); Box(Modifier.width(x.getInt("w").dp).drawBehind { if (t.isNotEmpty()) drawRect(f.ac, Offset(2.dp.toPx(), size.height - 2.dp.toPx()), Size(size.width - 6.dp.toPx(), 2.dp.toPx())) }.padding(start = 4.dp, end = 4.dp, bottom = 3.dp)) { T(t, size = 12.5, weight = 600, lines = 1) } } } }
    Row(Modifier.padding(start = s.getInt("left").dp, top = 12.dp), Arrangement.spacedBy(2.dp)) { s.getJSONArray("cars").list().forEach { c -> Wagen(c, dir, onCar) } }
    // Perron: Sektoren und ihre Zugänge
    Row(Modifier.padding(top = 5.dp).height(s.getInt("h").dp).clip(RoundedCornerShape(6.dp)).background(f.soft)) { s.getJSONArray("band").list().forEachIndexed { i, b -> val k = b.getJSONArray("k").strs()
      Column(Modifier.width(b.getInt("w").dp).fillMaxHeight().background(if (b.getBoolean("me")) f.info.copy(.16f) else Color.Transparent).drawBehind { if (i > 0) drawRect(f.ln, Offset.Zero, Size(1.dp.toPx(), size.height)) }.padding(top = 3.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.height(18.dp), Alignment.Center) { T(b.getString("t"), size = 14, weight = 700, color = if (b.getBoolean("out")) f.mu else f.tx, lh = 1.0, lines = 1) }
        k.chunked(((b.getInt("w") - 4) / 17).coerceAtLeast(1)).forEach { r -> Row(Modifier.height(18.dp), Arrangement.spacedBy(2.dp), Alignment.CenterVertically) { r.forEach { Fz(it, 15.dp, if (b.getBoolean("out")) f.mu else f.tx) } } } } } } }
  acc?.let { a -> val go = offnen(); a.getString("near").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 4.dp), 15, 600) }
    FlowRow(Modifier.padding(top = 4.dp), Arrangement.spacedBy(12.dp), Arrangement.spacedBy(4.dp)) { a.getJSONArray("rows").list().forEach { r -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) { Fz(r.getString("k"), 14.dp, f.tx); T(r.getString("t"), size = 14) } } }
    Mu("Zugänge: © OpenStreetMap, Sektoren: SBB · kann unvollständig sein", Modifier.padding(top = 4.dp).tap { go("https://www.openstreetmap.org/copyright") }, size = 12) }
  s.getJSONArray("legend").list().let { l -> if (legend && l.isNotEmpty()) FlowRow(Modifier.padding(top = 8.dp), Arrangement.spacedBy(12.dp), Arrangement.spacedBy(4.dp)) { l.forEach { x -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) { val k = x.getString("k"); if (k == "me") Box(Modifier.size(14.dp, 12.dp).clip(RoundedCornerShape(3.dp)).background(f.tx)) else if (k == "cls1") Box(Modifier.size(14.dp, 12.dp).clip(RoundedCornerShape(3.dp)).background(f.card).border(1.5.dp, f.ln, RoundedCornerShape(3.dp)).drawBehind { drawRect(f.cls1, Offset.Zero, Size(size.width, 3.dp.toPx())) }) else Fz(k, 13.dp, f.mu); T(x.getString("t"), size = 13, color = f.mu) } } } }
}
@Composable
private fun Wagen(c: JSONObject, dir: String, onCar: ((Int) -> Unit)?) { val f = F; val me = c.getBoolean("me"); val lok = c.getBoolean("lok"); val closed = c.getBoolean("closed"); val fg = if (me) f.card else if (lok || closed) f.mu else f.tx; val bg = if (me) f.tx else if (lok || closed) f.soft else f.card
  val shape = remember(dir, c.getBoolean("front")) { val fr = c.getBoolean("front"); GenericShape { s, _ -> val d = 4f / 58 * s.height; val a = CornerRadius(d, d); val big = CornerRadius(20f / 58 * s.height, s.height / 2); val l = if (fr && dir == "left") big else a; val r = if (fr && dir == "right") big else a; addRoundRect(RoundRect(Rect(Offset.Zero, s), l, r, r, l)) } }
  val top = if (me) null else if (c.getBoolean("first")) f.cls1 else if (c.getBoolean("wr")) f.wr else null
  Box(Modifier.padding(start = if (c.getBoolean("gap")) 6.dp else 0.dp).drawBehind { if (c.getBoolean("sel")) { val u = 1.dp.toPx(); drawRoundRect(f.info, Offset(-3 * u, -3 * u), Size(size.width + 6 * u, size.height + 6 * u), CornerRadius(7 * u, 7 * u), style = Stroke(2 * u)) } }, Alignment.TopCenter) { Column(Modifier.size(c.getInt("w").dp, 58.dp).graphicsLayer { alpha = if (c.getBoolean("short")) .45f else 1f }.clip(shape).background(bg).drawBehind { if (top != null) drawRect(top, Offset.Zero, Size(size.width, 4.dp.toPx())) }.border(1.dp, if (me) f.tx else f.ln, shape)
    .then(if (onCar != null) Modifier.tap { onCar(c.getInt("pos")) } else Modifier).semantics(true) { contentDescription = c.getString("label") }.padding(2.dp, 4.dp), Arrangement.spacedBy(1.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
    if (c.getBoolean("wr")) Fz("dining", 18.dp, fg) else T(c.getString("t"), size = if (lok) 11 else 16, weight = if (lok) 600 else 700, color = fg, lh = 1.1, lines = 1)
    c.getString("small").let { if (it.isNotEmpty()) T(it, size = 10, color = if (me) fg.copy(.8f) else f.mu, lh = 1.0, lines = 1) }; val ic = c.getJSONArray("icons").strs(); if (ic.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) { ic.forEach { Fz(it, 13.dp, if (me) fg.copy(.8f) else f.mu) } } }
    if (me) Box(Modifier.offset(y = (-10).dp).clip(RoundedCornerShape(6.dp)).background(f.tx).padding(6.dp, 2.dp)) { T("Du", size = 10, weight = 700, color = f.card, lh = 1.275) } } }

// ---------- Bestätigen ----------
/** Einstieg und Ausstieg mit Zeiten, verbunden in der Farbe der Linie */
@Composable private fun VonNach(v: JSONObject, c: Color, card: Color) {
    Column(Modifier.fillMaxWidth().drawBehind { val u = 1.dp.toPx(); val x = 7 * u; val a = size.height * .25f; val z = size.height * .75f; drawLine(c, Offset(x, a), Offset(x, z), 4 * u); drawCircle(card, 7 * u, Offset(x, a)); drawCircle(c, 5 * u, Offset(x, a), style = Stroke(4 * u)); drawCircle(c, 7 * u, Offset(x, z)) }.padding(start = 26.dp), Arrangement.spacedBy(2.dp)) {
      listOf("from" to "dep", "to" to "arr").forEach { (n, t) -> Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) { T(v.getString(n), Modifier.weight(1f), 22, 600, ls = -.03, lh = 1.3, lines = 1); T(v.getString(t), size = 18, weight = 600, lh = 1.3) } } }
}
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Bestaetigen(v: JSONObject, f: Angaben) { val kern = LocalKern.current; val all = LocalBlaetter.current; val co = rememberCoroutineScope()
  Kopfzeile { T("Bestätigen", Modifier.semantics { heading() }, 25, 700, ls = -.025, lh = 1.2) }; if (v.getBoolean("out")) Ausfall()
  Karte { val b = v.getJSONObject("badge"); val c = F.line(b.getString("k")); val card = F.card
    Row(Modifier.padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) { Linie(b); Mu(v.getString("meta"), Modifier.weight(1f), align = TextAlign.End) }
    VonNach(v, c, card)
    Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(6.dp)) { Box(Modifier.clip(Pill).background(F.soft).padding(9.dp, 3.dp)) { T(v.getString("pts"), size = 13, weight = 700, color = F.mu) }; v.getString("track").let { if (it.isNotEmpty()) Marke(it) }; v.getString("late").let { if (it.isNotEmpty()) Marke(it, if (v.getBoolean("bad")) F.bad else F.warn) } } }
  v.optJSONObject("tk")?.let { t -> val l = t.getJSONArray("list").list(); Luft(10); Karte { Titel("Billett"); if (l.isNotEmpty()) FlowRow(Modifier.padding(bottom = 4.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) { l.forEach { x -> Chip(x.getString("t"), x.getBoolean("on")) { kern.ck("ticket", x.getString("k"), x.getString("c")) } } }
    val neu = { co.launch { billettNeu(kern, all, v.getString("day")) }; Unit }; if (l.isEmpty()) Knopf("Billett gekauft? Hier erfassen", "s", true, onClick = neu) else Leise("Neues Billett erfassen", onClick = neu) } }
  Luft(10); Karte {
    v.optJSONObject("seat")?.let { s -> Titel("In welchem Wagen sitzt du?"); Mu("Antippen füllt Wagen, Klasse und Fahrzeug aus."); s.optJSONObject("part")?.let { p -> Kasten { T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(p.getString("t")) }; append(" " + p.getString("at")) }) } }
      Wagenreihung(s.getJSONObject("strip"), false) { kern.ck("car", it) }; s.getString("wrong").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 8.dp), weight = 600, color = F.bad) }
      s.getString("sel").let { if (it.isNotEmpty()) Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) { T(it, Modifier.weight(1f), weight = 600); Leise("Wechseln") { kern.ck("noCar") } } }; Box(Modifier.padding(vertical = 14.dp)) { Strich() } }
    Titel("Fahrzeug"); if (v.getBoolean("busy")) Laden("Suche Fahrzeuge …"); val u = v.getJSONArray("units").list()
    if (u.isNotEmpty()) { Mu(v.getString("unitText"), Modifier.padding(bottom = 8.dp)); FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { u.forEach { n -> Chip(n.getString("t"), n.getBoolean("on")) { kern.ck("unit", n.getString("t")) } }; Chip("Weiss nicht", v.getBoolean("dunno")) { kern.ck("unit", "") } }; v.getString("typ").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(top = 8.dp)) } }
    v.getString("none").let { if (it.isNotEmpty()) Mu(it) }
    val open = v.getBoolean("fixOpen"); var o by remember(open) { mutableStateOf(open) }; Luft(6); Klappe(v.getString("fix"), o, 14, F.link) { o = !o; kern.ck("open", o) }; if (o) Nummern(v, f) }
  Luft(10); Karte { var o by rememberSaveable { mutableStateOf(v.getBoolean("more")) }; Klappe("Mehr Angaben (optional)", o) { o = !o }; if (o) Mehr(v, f) }
}
@Composable private fun Nummern(v: JSONObject, f: Angaben) { val kern = LocalKern.current; key(f["op"].takeIf { v.getBoolean("manual") }) { Flotte(kern, f, v.getString("ser")) {} }; Feld("Oder Nummer eintippen (mit Komma)", f["nr"], { f["nr"] = it }, hint = "z. B. 502 015, 502 004") }
@Composable private fun Mehr(v: JSONObject, f: Angaben) { val kern = LocalKern.current; Feld("Notiz", f["note"], { f["note"] = it.take(300) }, hint = "Erlebnis, Sitzplatz …")
  Zwei({ Feld("Wagen", f["wagon"], { f["wagon"] = it.take(20) }) }, { Wahl("Klasse", f["class"], listOf(Gruppe("", listOf("" to "–") + KLASSEN))) { f["class"] = it } })
  Zwei({ Billettfeld(f, v.getJSONObject("tickets")) }, { Feld("Preis CHF (nur du)", f["price"], { f["price"] = num(it) }, KeyboardType.Decimal) })
  Haken("Ticket wurde kontrolliert", v.getBoolean("checked")) { kern.send("ckSet", JSONObject().put("k", "checked").put("v", it)) } }
@Composable
private fun VonHand(v: JSONObject, f: Angaben) { val kern = LocalKern.current
  Karte { Titel("Fahrt von Hand"); Feld("Von", f["from"], { f["from"] = it }); Feld("Nach", f["to"], { f["to"] = it }); Datum("Datum", f["date"]) { f["date"] = it }
    Wahl("Verkehrsmittel", f["mode"], listOf(Gruppe("", v.getJSONArray("modes").list().map { it.getString("k") to it.getString("t") }))) { f["mode"] = it }
    Feld("Zug- oder Liniennummer", f["zug"], { f["zug"] = it }); FeldMit("Betreiber", f["op"], v.getJSONArray("ops").strs(), { f["op"] = it.take(40) }, hint = "z. B. SBB"); Mu("Von Hand erfasste Fahrten geben keine Punkte.", Modifier.padding(vertical = 13.dp)) }
  Luft(10); Karte { Titel("Fahrzeug"); Nummern(v, f) }
  Luft(10); Karte { Mehr(v, f) }
  Box(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap { kern.ck("back") }, Alignment.Center) { T("Abbrechen", weight = 600, color = F.link) }
}
/** Unten angeheftet: Sichtbarkeit und Senden */
@Composable
private fun Senden(v: JSONObject) { val kern = LocalKern.current; val busy = v.getBoolean("sending"); val done = v.getBoolean("done")
  Column(Modifier.fillMaxWidth().schatten(30.dp, 24.dp, 8.dp, .14f).clip(RoundedCornerShape(24.dp)).background(F.up).padding(start = 10.dp, end = 10.dp, top = 6.dp, bottom = 10.dp)) {
    fun set(k: String, on: Boolean) = kern.send("ckSet", JSONObject().put("k", k).put("v", on))
    Schalter("Nur für mich sichtbar", "Nicht im Feed der anderen", v.getBoolean("priv")) { set("priv", it) }
    v.optJSONObject("trwl")?.let { t -> Schalter("Auch bei Träwelling", "Gleicher Zug, gleiche Sichtbarkeit", t.getBoolean("on")) { set("trwl", it) } }
    if (done) Box(Modifier.fillMaxWidth().height(52.dp).clip(Pill).background(F.ac).semantics { contentDescription = "Eingecheckt" }, Alignment.Center) { Symbol("check", 24.dp, F.acTx) } else Knopf(if (busy) "Wird gesendet …" else if (v.getBoolean("manual")) "Speichern" else "Einchecken", enabled = !busy) { kern.ck("send") } } }
@Composable
fun Schalter(t: String, sub: String, on: Boolean, onChange: (Boolean) -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).tap(role = Role.Switch) { onChange(!on) }.semantics(true) { toggleableState = if (on) ToggleableState.On else ToggleableState.Off }.padding(start = 4.dp, end = 4.dp, bottom = 6.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
  Column(Modifier.weight(1f)) { T(t, size = 15, weight = 700); Mu(sub) }; val x by animateDpAsState(if (on) 23.dp else 3.dp, tween(if (bewegt()) 300 else 0), label = "sw")
  Box(Modifier.size(48.dp, 28.dp).clip(Pill).background(if (on) F.ac else lerp(F.soft, F.mu, .45f))) { Box(Modifier.offset(x, 3.dp).size(22.dp).schatten(3.dp, 11.dp, alpha = .3f).clip(CircleShape).background(Color.White)) } }

/** Fenster «Billett hinzufügen» (wie editPass in js/passes.js) */
@OptIn(ExperimentalLayoutApi::class)
suspend fun billettNeu(kern: Kern, all: Blaetter, day: String, nr: Int = 0, danach: ((Int) -> Unit)? = null) {
  val d = JSONObject(kern.view("pass", JSONObject().put("day", day).put("id", nr))); var b: Blatt? = null; val f = Angaben(d.getJSONObject("f")) { b }; var busy by mutableStateOf(false); var span by mutableStateOf(f["from"] == f["to"])
  b = all.open(if (nr > 0) "Billett ändern" else "Billett hinzufügen", foot = { s -> val co = rememberCoroutineScope(); Knopf(if (busy) "Wird gespeichert …" else "Speichern", enabled = !busy) { busy = true; co.launch { val r = kern.call("passSave", JSONObject().put("f", f.json()).put("id", nr).put("assign", danach != null)); busy = false; if (r.optBoolean("ok")) { s.close(); if (r.optInt("assign") > 0) danach?.invoke(r.getInt("assign")) } else kern.toasts.emit(Toast(r.optString("msg"), "", 0)) } } }) { val co = rememberCoroutineScope()
    fun end(m: String) { co.launch { val r = kern.call("passEnd", JSONObject().put("from", f["from"]).put("months", m)); f["from"] = r.getString("from"); f["to"] = r.getString("to") } }
    FeldMit("Name", f["name"], List(d.getJSONArray("names").length()) { d.getJSONArray("names").getString(it) }, { n -> f["name"] = n.take(60); if (nr == 0) co.launch { val r = kern.call("passFill", JSONObject().put("name", n)); if (r.has("area")) { f["area"] = r.getString("area"); f["currency"] = r.getString("currency"); when (r.getString("span")) { "day" -> f["to"] = f["from"]; "month" -> end("month") } } } }, hint = "z. B. Baden-Württemberg-Ticket")
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Column(Modifier.weight(1f)) { Feld("Preis", f["price"], { f["price"] = num(it) }, KeyboardType.Decimal) }; Column(Modifier.width(110.dp)) { Wahl("Währung", f["currency"], listOf(Gruppe("", listOf("CHF", "EUR", "GBP").map { it to it }))) { f["currency"] = it } } }
    Zwei({ Datum("Gültig von", f["from"]) { f["from"] = it; if (span || f["to"] < it) f["to"] = it } }, { Datum("Gültig bis", f["to"]) { f["to"] = it; span = false } })
    FlowRow(Modifier.padding(top = 8.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) { listOf("0" to "1 Tag", "1" to "1 Monat", "2" to "2 Monate", "3" to "3 Monate").forEach { (n, l) -> Chip(l) { span = n == "0"; end(n) } } }
    Wahl("Gilt", f["area"], listOf(Gruppe("", d.getJSONArray("areas").list().map { it.getString("k") to it.getString("t") }))) { f["area"] = it }
    Zwei({ Wahl("Klasse", f["class"], listOf(Gruppe("", listOf("" to "–") + KLASSEN))) { f["class"] = it } }, { Feld("Anzahl Reisetage", f["days"], { f["days"] = it.filter(Char::isDigit).take(3) }, KeyboardType.Number, hint = "alle") })
    Mu("Reisetage nur bei Pässen wie Interrail ausfüllen. Den Preis siehst nur du.", Modifier.padding(top = 8.dp))
    if (nr > 0) Knopf("Löschen", "g") { co.launch { if (kern.call("passDelete", JSONObject().put("id", nr)).optBoolean("ok")) b?.close() } }
  }
}
