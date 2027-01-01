package io.github.jao101.komposition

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

private fun farbe(x: JSONObject) = Color(android.graphics.Color.parseColor(x.getString("c")))

/** Zeichnungen im Sammelalbum (ART in js/lib/album.js): Wagen, Fenster, Räder */
private object Kunst { class Teil(val p: Path, val sw: Float); private var all: Map<String, List<List<Teil>>>? = null; private val TAG = Regex("<(?:path|rect|circle)[^>]*>"); private val SW = Regex("stroke-width=\"([0-9.]+)\"")
  fun get(ctx: android.content.Context, k: String): List<List<Teil>> { val m = all ?: JSONObject(ctx.assets.open("art.json").use { it.readBytes().decodeToString() }).let { j -> j.keys().asSequence().associateWith { n -> j.getJSONArray(n).let { a -> List(a.length()) { i -> TAG.findAll(a.getString(i)).flatMap { t -> Symbole.parse(t.value).map { Teil(it, SW.find(t.value)?.groupValues?.get(1)?.toFloat() ?: 0f) } }.toList() } } } }.also { all = it }; return m[k] ?: m.getValue("unit") } }
@Composable fun Zeichnung(kind: String, color: Color, on: Boolean, modifier: Modifier = Modifier) { val ctx = LocalContext.current; val t = remember(kind) { Kunst.get(ctx, kind) }
  fun g(c: Color) = if (on) c else { val l = .2126f * c.red + .7152f * c.green + .0722f * c.blue; Color(l, l, l, c.alpha * .3f) }
  Canvas(modifier.fillMaxWidth().aspectRatio(120 / 54f)) { scale(size.width / 120, Offset.Zero) { listOf(color, Color.White.copy(.85f), Color(0xFF334155)).forEachIndexed { i, c -> t[i].forEach { if (it.sw > 0) drawPath(it.p, g(c), style = Stroke(it.sw)) else drawPath(it.p, g(c)) } } } } }

/** Foto von der Website (js/lib/foto.js); solange es lädt oder ohne Netz die Zeichnung. grau: noch nicht gesammelt */
@Composable private fun Bild(x: JSONObject, color: Color, on: Boolean, grau: Boolean, modifier: Modifier = Modifier) { val src = x.optJSONObject("foto")?.getString("src"); val store = LocalBilder.current
  val img by produceState(src?.let { store?.now(it) }, src) { value = src?.let { store?.load(it, if (it.startsWith("http")) it else WEB + it) } }
  if (src == null) { Zeichnung(x.optString("kind", "unit"), color, on, modifier); return }
  Box(modifier.fillMaxWidth().aspectRatio(16 / 9f).clip(RoundedCornerShape(12.dp)).background(F.soft), Alignment.Center) { val b = img
    if (b == null) Zeichnung(x.optString("kind", "unit"), color, on, Modifier.padding(12.dp)) else Image(b, "Foto", Modifier.fillMaxSize().graphicsLayer { alpha = if (grau) .6f else 1f }, contentScale = androidx.compose.ui.layout.ContentScale.Crop, colorFilter = if (grau) ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) }) else null) } }
@Composable private fun Quelle(x: JSONObject) { val q = x.optJSONObject("foto") ?: return; if (q.getString("lic").isEmpty()) { T(q.getString("by"), Modifier.padding(top = 4.dp), 12, color = F.mu); return }; val go = offnen(); val f = F
  T(buildAnnotatedString { withStyle(SpanStyle(f.link)) { append(q.getString("by")) }; append(", ${q.getString("lic")}, zugeschnitten") }, Modifier.padding(top = 4.dp).tap("Originalfoto öffnen") { go(q.getString("url")) }, 12, color = F.mu) }

/** Lange Listen nach und nach zeichnen, damit die Seite sofort da ist */
@Composable private fun nachUndNach(n: Int, start: Int, step: Int): Int { var k by rememberSaveable { mutableIntStateOf(start) }; LaunchedEffect(n) { while (k < n) { withFrameNanos { }; k += step } }; return minOf(n, k) }

/** «Fahrzeuge»: eigene Fahrzeuge und Sammelalbum (wie js/views/vehicles.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FahrzeugeSeite(sh: JSONObject, band: Boolean) {
  val weg = LocalWeg.current; val go = offnen(); var tab by rememberSaveable { mutableStateOf("meine") }; var q by rememberSaveable { mutableStateOf("") }; var qa by rememberSaveable { mutableStateOf("") }; var show by rememberSaveable { mutableStateOf("alle") }
  val v = ansicht("fahrzeuge", JSONObject().put("tab", tab).put("q", if (tab == "meine") q else qa).put("show", show))
  Seite("Fahrzeuge", sh, band) { if (v == null) { Platzhalter(); return@Seite }
    Auswahl(v.liste("tabs").map { it.getString("k") to it.getString("t") }, tab) { tab = it }; Luft(12)
    val tab = v.getString("tab") // bis der neue Reiter da ist, bleibt der alte stehen
    if (tab == "meine") { Suche(q, "Fahrzeug oder Typ suchen", lupe = false) { q = it }; Luft(12); val l = v.liste("list"); val n = nachUndNach(l.size, 20, 10)
      if (l.isEmpty()) { if (!v.getBoolean("loaded")) Platzhalter() else Karte { if (v.getInt("all") > 0) Leer("", "Nichts gefunden.") else Leer("", "Noch keine Fahrzeuge erfasst. Beim Check-in werden sie automatisch gefunden.") { Knopf("Jetzt einchecken", small = true) { weg.go("#/checkin") } } } }
      else Liste(l.take(n).map { x -> { Row(Modifier.fillMaxWidth().tap { weg.go("#/fahrzeug/" + android.net.Uri.encode(x.getString("nr"))) }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { val gross = androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.15f; Nummer(x.getString("nr")); Column(Modifier.weight(1f)) { T(x.getString("t"), weight = 700); Mu(x.getString("sub")); if (gross) T(x.getString("n"), weight = 700) }; if (!gross) T(x.getString("n"), weight = 700, lines = 1) } } }) }
    else { Nacht { Karte(color = Board) { Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { val (z, sehen) = hoch("${v.getInt("n")}"); T(z, sehen.alignByBaseline(), 38, 700, ls = -.026, lh = 1.1); Mu(v.getString("unit"), Modifier.alignByBaseline()) }; Mu(v.getString("sum"))
        val neu = v.liste("neu"); if (neu.isNotEmpty()) Row(Modifier.padding(top = 14.dp), Arrangement.spacedBy(10.dp)) { neu.forEach { x -> Column(Modifier.weight(1f).tap { weg.go("#/album/" + x.getString("key")) }) { Bild(x, farbe(x), true, false); Luft(6); T(x.getString("name"), size = 13, weight = 700, lines = 1) } }; repeat(3 - neu.size) { Spacer(Modifier.weight(1f)) } } } }
      v.optJSONObject("check")?.let { p -> Luft(12); Karte { Row(Modifier.fillMaxWidth().tap { weg.go("#/album/" + p.getString("key")) }, verticalAlignment = Alignment.CenterVertically) { T(p.getString("t"), Modifier.weight(1f), weight = 700); T("›", color = F.mu) } } }
      v.optJSONObject("last")?.let { Luft(12); LetzteChance(it) }
      Luft(12); FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { v.liste("shows").forEach { s -> val k = s.getString("k"); Chip(s.getString("t"), show == k) { show = k; qa = "" } } }; Luft(12)
      if (v.getBoolean("find")) { Suche(qa, "Bahn oder Fahrzeug suchen", lupe = false) { qa = it }; Luft(12) }
      val g = v.liste("ops"); val none = v.getString("none"); if (none.isNotEmpty()) { Karte { Leer("", none) }; Luft(12) } else if (g.isEmpty()) { Mu("Nichts gefunden."); Luft(12) }
      val n = nachUndNach(g.size, 3, 1); g.take(n).forEach { o -> key(o.getString("t")) { T(o.getString("t"), Modifier.padding(start = 4.dp, end = 4.dp, top = 4.dp, bottom = 6.dp), 13, 700, F.mu, ls = .04); BoxWithConstraints { val c = ((maxWidth + 10.dp) / 158.dp).toInt().coerceAtLeast(1)
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { o.liste("cards").chunked(c).forEach { r -> Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), Arrangement.spacedBy(10.dp)) { r.forEach { x -> Baureihe(x, Modifier.weight(1f)) { weg.go("#/album/" + x.getString("key")) } }; repeat(c - r.size) { Spacer(Modifier.weight(1f)) } } } } }; Luft(12) } }
      val t = v.getJSONArray("note"); val f = F; T(buildAnnotatedString { append(t.getString(0)); withStyle(SpanStyle(f.link)) { append(t.getString(1)) }; append(t.getString(2)) }, Modifier.padding(4.dp).tap("vzo.ch öffnen") { go("https://www.vzo.ch/fahrzeugparkt") }, 13, color = F.mu) } }
}
@Composable private fun Nummer(t: String, gross: Boolean = false) = Box(Modifier.clip(RoundedCornerShape(9.dp)).background(F.lX).padding(if (gross) 12.dp else 8.dp, if (gross) 8.dp else 3.dp), Alignment.Center) { T(t, size = if (gross) 20 else 14, weight = 700, color = F.lTx, lines = 1) }
@Composable private fun Baureihe(x: JSONObject, modifier: Modifier, onClick: () -> Unit) { val on = x.getBoolean("on"); val r = RoundedCornerShape(20.dp)
  Column(modifier.fillMaxHeight().clip(r).background(F.card).then(if (x.getBoolean("full")) Modifier.border(2.dp, Color(0xFFD4A017), r) else Modifier).tap(onClick = onClick).padding(16.dp, 14.dp, 16.dp, 16.dp)) { Bild(x, farbe(x), on, !on); Luft(6); T(x.getString("name"), weight = 700, lines = 1); T(x.getString("sub"), size = 13, color = F.mu, lines = 1); if (x.getBoolean("bar")) Balken(x.getDouble("f"), 6.dp, F.soft, farbe(x), Modifier.padding(top = 8.dp, bottom = 4.dp), true); T(x.getString("t"), size = 13, weight = if (on) 600 else 400, color = if (on) F.tx else F.mu, lines = 1) } }
@Composable private fun LetzteChance(l: JSONObject) { val weg = LocalWeg.current; var open by rememberSaveable { mutableStateOf(false) }; val more = l.liste("more"); val far = l.liste("far")
  val zeilen: @Composable (List<JSONObject>) -> Unit = { a -> a.forEachIndexed { i, x -> if (i > 0) Strich(); val on = x.getBoolean("on"); Row(Modifier.fillMaxWidth().tap { weg.go("#/album/" + x.getString("key")) }.padding(vertical = 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(x.getString("t"), weight = 700, lines = 1); T(x.getString("when") + "\n" + x.getString("where"), size = 13, color = F.mu, lh = 1.4) }; T(if (on) "✓ gesammelt" else "fehlt noch", size = 13, weight = if (on) 600 else 400, color = if (on) F.ok else F.mu, lines = 1) } } }
  Karte { T("Letzte Chance", size = 17, weight = 650, ls = -.015, lh = 1.2); Mu("Diese Züge werden bald ersetzt.", Modifier.padding(top = 9.dp, bottom = 4.dp)); zeilen(l.liste("top"))
    if (more.size + far.size > 0) { Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).tap { open = !open }, verticalAlignment = Alignment.CenterVertically) { T("${more.size + far.size} weitere", weight = 600, color = F.link) }; if (open) { zeilen(more); if (far.isNotEmpty()) { T(l.getString("after"), Modifier.padding(top = 14.dp, bottom = 2.dp), 13, 700, F.mu); zeilen(far) } } } } }

/** «Hilf mit»: eigenes Foto hochladen, warten, prüfen (js/fahrzeugfotos.js) */
@Composable private fun Mitmachen(key: String, m: JSONObject, consent: String) { val kern = LocalKern.current; val all = LocalBlaetter.current; val ctx = LocalContext.current; val co = rememberCoroutineScope(); var busy by remember { mutableStateOf(false) }
  val tu: (String, JSONObject) -> Unit = { n, o -> co.launch { busy = true; try { kern.call(n, o) } finally { busy = false } } }
  val wahl = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { u -> if (u != null) co.launch { try { fotoSenden(kern, all, key, withContext(Dispatchers.IO) { kleinesBild(ctx, u, 960) }, consent) } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; kern.toasts.emit(Toast("Dieses Bild geht nicht. Nimm ein anderes.", "", 0)) } } }
  Karte { Titel(m.getString("h")); Mu(m.getString("t"))
    m.liste("checks").forEach { p -> val o = JSONObject().put("id", p.getInt("id")); Luft(10); Bild(JSONObject().put("foto", JSONObject().put("src", p.getString("src"))), F.mu, true, false); Mu(p.getString("t"), Modifier.padding(vertical = 6.dp)); Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Box(Modifier.weight(1f)) { Knopf("Freigeben", enabled = !busy) { tu("fotoOk", o) } }; Box(Modifier.weight(1f)) { Knopf("Ablehnen", "s", enabled = !busy) { tu("fotoDrop", o) } } } }
    m.getString("src").let { if (it.isNotEmpty()) { Luft(10); Bild(JSONObject().put("foto", JSONObject().put("src", it)), F.mu, true, false) } }
    if (m.getBoolean("add")) { Luft(12); Knopf("Foto hochladen") { wahl.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) } }
    if (m.getInt("own") > 0) { Luft(12); Knopf("Foto entfernen", "s", enabled = !busy) { tu("fotoDrop", JSONObject().put("id", m.getInt("own"))) } } } }
/** Fenster mit Vorschau und Hinweis vor dem Hochladen */
suspend fun fotoSenden(kern: Kern, all: Blaetter, key: String, bild: Pair<android.graphics.Bitmap, String>, consent: String) { var busy by mutableStateOf(false); var b: Blatt? = null
  b = all.open("Foto hochladen", foot = { val co = rememberCoroutineScope(); Knopf(if (busy) "Wird hochgeladen …" else "Hochladen", enabled = !busy) { co.launch { busy = true; val r = kern.call("fotoSend", JSONObject().put("key", key).put("img", bild.second)); busy = false; if (r.optBoolean("ok")) b?.close() else kern.toasts.emit(Toast(r.optString("msg"), "", 0)) } } }) {
    Image(bild.first.asImageBitmap(), "Dein Foto", Modifier.fillMaxWidth().aspectRatio(16 / 9f).clip(RoundedCornerShape(12.dp)), contentScale = androidx.compose.ui.layout.ContentScale.Crop); Mu(consent, Modifier.padding(top = 12.dp)) } }

/** Eine Baureihe im Album: alle Nummern, gefahrene farbig */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BaureiheSeite(key: String, sh: JSONObject, band: Boolean) { val weg = LocalWeg.current; val go = offnen(); val x = ansicht("baureihe", JSONObject().put("key", key))
  Seite("Sammelalbum", sh, band, back = true) { if (x == null) { Platzhalter(); return@Seite }; if (x.optBoolean("gone")) { Karte { Leer("", "Diese Baureihe gibt es im Album nicht.") }; return@Seite }; val c = farbe(x)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Karte { if (x.isNull("foto")) Zeichnung(x.getString("kind"), c, x.getBoolean("on"), Modifier.align(Alignment.CenterHorizontally).widthIn(max = 300.dp)) else { Bild(x, c, x.getBoolean("on"), false); Quelle(x) }; Luft(10); T(x.getString("name"), size = 24, weight = 700, lh = 1.2); Mu(x.getString("sub")); if (x.getBoolean("bar")) Balken(x.getDouble("f"), 8.dp, F.soft, c, Modifier.padding(vertical = 6.dp), true) else Luft(6)
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { T(x.getString("have"), Modifier.alignByBaseline(), weight = 700); Mu(x.getString("left"), Modifier.alignByBaseline()) }
        x.getJSONArray("notes").let { a -> for (i in 0 until a.length()) Mu(a.getString(i), Modifier.padding(top = 13.dp)) }
        x.optJSONObject("first")?.let { f -> Zahlen(x.liste("kpis"), Modifier.padding(top = 12.dp), F.soft); Row(Modifier.fillMaxWidth().tap { weg.go("#/fahrt/" + f.getInt("id")) }.padding(top = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Mu(f.getString("k")); T(f.getString("t"), weight = 700, lines = 1) }; T("›", color = F.mu) } } }
      x.optJSONObject("mit")?.let { Mitmachen(key, it, x.getString("consent")) }
      x.optJSONObject("last")?.let { l -> val s = l.getJSONArray("src"); Karte { Titel(l.getString("h")); T(l.getString("when"), weight = 700); l.getJSONArray("rows").let { a -> for (i in 0 until a.length()) T(a.getString(i), Modifier.padding(top = 6.dp)) }; val f = F; T(buildAnnotatedString { append("Quelle: "); withStyle(SpanStyle(f.link)) { append(s.getString(0)) }; append(" · Stand Dez. 2026, Pläne können sich ändern") }, Modifier.padding(top = 6.dp).tap("Quelle öffnen") { go(s.getString(1)) }, 13, color = F.mu) } }
      val l = x.liste("nrs"); Karte { Titel(x.getString("head")); if (l.isEmpty()) Mu(x.getString("none")) else BoxWithConstraints { val n = ((maxWidth + 5.dp) / 61.dp).toInt().coerceAtLeast(1); val dunkel = misch(Color.Black, c, .78f); val m = nachUndNach(l.size, 60, 40)
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) { l.take(m).chunked(n).forEach { r -> Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) { r.forEach { z -> val on = z.getBoolean("on"); Box(Modifier.weight(1f).graphicsLayer { alpha = if (on) 1f else .6f }.clip(RoundedCornerShape(8.dp)).background(if (on) dunkel else F.soft).tap { weg.go("#/fahrzeug/" + android.net.Uri.encode(z.getString("n"))) }.semantics { contentDescription = z.getString("n") + if (on) ", gefahren" else ", fehlt noch" }.padding(vertical = 6.dp), Alignment.Center) { T(z.getString("t"), size = 13, weight = if (on) 600 else 400, color = if (on) Color.White else F.mu, lines = 1) } }; repeat(n - r.size) { Spacer(Modifier.weight(1f)) } } } } } }
    } } }

/** Ein Fahrzeug: wer ist wann damit gefahren */
@Composable
fun FahrzeugSeite(nr: String, sh: JSONObject, band: Boolean) { val weg = LocalWeg.current; val v = ansicht("fahrzeug", JSONObject().put("n", nr))
  Seite(nr, sh, band, back = true) { if (v == null) { Platzhalter(); return@Seite }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Karte { if (!v.isNull("foto")) { Bild(v, F.mu, true, false); Quelle(v); Luft(12) }; Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Nummer(nr, true); Column(Modifier.weight(1f)) { T(v.getString("typ"), size = 20, weight = 700); Mu(v.getString("sub")); v.getString("ruhe").let { if (it.isNotEmpty()) Mu(it) } } }
        val w = v.getJSONArray("when"); if (w.length() > 0) Row(Modifier.padding(top = 12.dp), Arrangement.spacedBy(8.dp)) { for (i in 0 until 2) if (i < w.length()) w.getJSONArray(i).let { Column(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(F.soft).padding(10.dp, 8.dp)) { Mu(it.getString(0)); T(it.getString(1), size = 15, weight = 700); Mu(it.getString(2), lines = 1) } } else Spacer(Modifier.weight(1f)) }
        Zahlen(v.liste("kpis"), Modifier.padding(top = 12.dp), F.soft) }
      val r = v.liste("riders"); if (r.size >= 3) Karte { Titel("Wer ist damit gefahren"); r.forEach { Meter(it.getString("name"), it.getString("n"), it.getDouble("f")) { weg.go(it.getString("to")) } } }
      else if (r.isNotEmpty()) Karte(pad = 0.dp) { T("Wer ist damit gefahren", Modifier.padding(16.dp, 16.dp, 16.dp, 6.dp), 17, 650, ls = -.015, lh = 1.2); r.forEach { Strich(); Row(Modifier.fillMaxWidth().tap { weg.go(it.getString("to")) }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T(it.getString("name"), Modifier.weight(1f), lines = 1); Mu(it.getString("n")); T("›", color = F.mu) } } }
      val t = v.liste("trips"); if (t.isNotEmpty()) { T("Fahrten", Modifier.padding(start = 4.dp, top = 14.dp), 17, 650, ls = -.015); t.take(nachUndNach(t.size, 4, 3)).forEach { key(it.getInt("id")) { FahrtKarte(it) } } }
    } } }
