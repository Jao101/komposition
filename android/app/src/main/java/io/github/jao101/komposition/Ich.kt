package io.github.jao101.komposition

import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.graphics.graphicsLayer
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

fun JSONObject.liste(k: String) = optJSONArray(k).list()
/** Zeile mit Titel, grauem Text und › */
@Composable fun Weiter(t: String, sub: String, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().tap(onClick = onClick).padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(t, weight = 700); Mu(sub) }; T("›", color = F.mu) }
/** Kacheln mit Zahlen, drei nebeneinander (.kpis) */
@Composable fun Zahlen(l: List<JSONObject>, modifier: Modifier = Modifier, bg: Color = F.card) = Column(modifier, Arrangement.spacedBy(8.dp)) { l.chunked(3).forEach { r -> Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), Arrangement.spacedBy(8.dp)) { r.forEach { x -> val f = F
  Column(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(20.dp)).background(bg).padding(8.dp, 14.dp), horizontalAlignment = Alignment.CenterHorizontally) { val (z, sehen) = hoch(x.getString("v")); T(buildAnnotatedString { append(z); val u = x.getString("u"); if (u.isNotEmpty()) withStyle(SpanStyle(f.mu, 13.sp, FontWeight(600), letterSpacing = 0.sp)) { append(" $u") } }, sehen, size = 22, weight = 700, ls = -.035, align = TextAlign.Center); T(x.getString("l"), size = 13, color = F.mu, lh = if (x.getString("l").length > 17) 1.45 else 1.93, align = TextAlign.Center) } } } } }
/** Auswahl als Reihe von Knöpfen, zum Beispiel Jahre */
@Composable fun Jahre(l: JSONArray, on: String, onPick: (String) -> Unit) = Reihe(8.dp) { Chip("Gesamt", on.isEmpty()) { onPick("") }; for (i in 0 until l.length()) { val y = l.getString(i); Chip(y, on == y) { onPick(y) } } }

/** «Ich» (wer leer) und Profile der anderen (wie js/views/profile.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun IchSeite(wer: String, sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val weg = LocalWeg.current; val all = LocalBlaetter.current; val ctx = LocalContext.current; val co = rememberCoroutineScope(); val me = wer.isEmpty(); val uid = JSONObject().put("uid", wer).toString()
  var tab by rememberSaveable { mutableStateOf("ueb") }; var year by rememberSaveable { mutableStateOf("") }; var shown by rememberSaveable { mutableIntStateOf(30) }; val n by kern.changes.collectAsState()
  LaunchedEffect(wer, n) { kern.send("meOpen", JSONObject(uid)) }
  val v = ansicht("ich", JSONObject(uid).put("year", year).put("tab", tab).put("shown", shown))
  Seite(if (me) "Ich" else "Profil", sh, band, back = !me, action = if (!me) null else ({ Box(Modifier.size(44.dp).clip(CircleShape).background(F.card).tap { weg.go("#/einstellungen") }.semantics { contentDescription = "Einstellungen" }, Alignment.Center) { Symbol("gear", 20.dp) } })) {
    if (v == null || !v.getBoolean("loaded")) { Platzhalter(); return@Seite }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Nacht { Karte(color = Board) {
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) { Avatar(v.getJSONObject("av"), 72.dp); Column(Modifier.weight(1f)) { T(v.getString("name"), size = 24, weight = 700, lh = 1.2); Mu(v.getString("sub")) } }
        v.getString("bio").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 10.dp)) }
        val big = v.liste("big"); if (big.isNotEmpty()) Row(Modifier.padding(top = 16.dp, bottom = 4.dp), Arrangement.spacedBy(8.dp)) { big.forEach { Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) { val (z, sehen) = hoch(it.getString("k")); T(z, sehen, size = 30, weight = 700, ls = -.033, lh = 1.1, lines = 1); T(it.getString("t"), size = 13, color = F.mu, lh = 1.78) } } }
        val share = v.getString("share"); val follow = v.getString("follow")
        FlowRow(Modifier.padding(top = 12.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) {
          if (share.isNotEmpty()) Knopf("Teilen", "s", true) { ctx.startActivity(android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT, share), null)) }
          if (follow.isNotEmpty()) Box(Modifier.heightIn(min = 44.dp).clip(Pill).background(if (follow == "Folgen") Color.White else F.soft).tap { kern.send("meFollow", JSONObject(uid)) }.padding(14.dp, 8.dp), Alignment.Center) { T(follow, size = 14, weight = 600, color = if (follow == "Folgen") Board else Color.White) }
          if (v.getBoolean("edit")) Knopf("Profil bearbeiten", "s", true) { co.launch { profilBearbeiten(kern, all) } } } } }
      if (!v.getBoolean("any")) { Karte { if (!me) Leer("", "Noch keine öffentlichen Fahrten.") else Leer("Noch keine Fahrten", "Checke beim nächsten Zug ein. Hier siehst du danach deine Kilometer, Punkte, Abzeichen und Statistik.") { Knopf("Erste Fahrt einchecken", small = true) { weg.go("#/checkin") }
        Mu("oder eine Fahrt nachtragen", Modifier.tap { co.launch { kern.call("lateNext"); weg.go("#/checkin") } }.padding(vertical = 8.dp)); Mu("Schon bei Träwelling oder Viaduct? Fahrten übernehmen", Modifier.tap { weg.go("#/umzug") }.padding(vertical = 8.dp), align = TextAlign.Center) } }; return@Column }
      Auswahl(v.liste("tabs").map { it.getString("k") to it.getString("t") }, tab) { tab = it }
      if (v.getJSONArray("years").length() > 0) Jahre(v.getJSONArray("years"), v.getString("year")) { year = it }
      if (v.getInt("n") == 0) Karte { Leer("", "In diesem Jahr keine Fahrten.") } else when (v.getString("tab")) { "stat" -> Statistik(v); "fahrten" -> { v.liste("cards").forEach { key(it.getInt("id")) { FahrtKarte(it) } }; val m = v.getInt("more"); if (m > 0) Knopf("Mehr laden ($m)", "s") { shown += 50 } }; else -> Uebersicht(v) { tab = "fahrten" } }
    }
  }
}

@Composable
private fun Uebersicht(v: JSONObject, alle: () -> Unit) { val weg = LocalWeg.current; var open by rememberSaveable { mutableStateOf(false) }; val b = v.getJSONObject("badges")
  Liste(v.liste("links").map { l -> { Weiter(l.getString("t"), l.getString("sub")) { weg.go(l.getString("to")) } } })
  Karte { Titel(b.getString("title"))
    b.optJSONObject("next")?.let { x -> Column(Modifier.padding(top = 12.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(F.soft).padding(12.dp)) { Mu("Nächstes Ziel"); Row(Modifier.padding(top = 4.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Symbol(x.getString("icon"), 18.dp); T(x.getString("name"), Modifier.weight(1f), weight = 700); Mu("${ganz(x.getInt("have"))}/${ganz(x.getInt("need"))}") }; Balken(x.getDouble("have") / x.getDouble("need"), 8.dp, F.card, modifier = Modifier.padding(top = 8.dp), wachsen = true) } }
    val got = b.liste("got"); val rest = b.liste("open"); Row(Modifier.padding(top = 4.dp).heightIn(min = 44.dp).tap { open = !open }, verticalAlignment = Alignment.CenterVertically) { Dreieck(open, F.link); T("Alle Abzeichen", size = 14, weight = 600, color = F.link) }; if (open) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { if (got.isNotEmpty()) Abzeichen(got, true); if (rest.isNotEmpty()) Abzeichen(rest, false) } }
  Row(Modifier.padding(start = 4.dp, end = 4.dp, top = 14.dp), verticalAlignment = Alignment.CenterVertically) { T("Letzte Fahrten", Modifier.weight(1f), 17, 650, ls = -.015); val n = v.getInt("total"); if (n > 3) T("Alle $n →", Modifier.tap(onClick = alle), 13, 600, F.link) }
  v.liste("cards").forEach { key(it.getInt("id")) { FahrtKarte(it) } } }
fun ganz(n: Int) = n.toString().reversed().chunked(3).joinToString("’").reversed()
@Composable private fun Abzeichen(l: List<JSONObject>, on: Boolean) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { l.chunked(3).forEach { r -> Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).graphicsLayer { alpha = if (on) 1f else .45f }, Arrangement.spacedBy(8.dp)) { r.forEach { x -> Column(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(14.dp)).background(F.soft).padding(4.dp, 10.dp), horizontalAlignment = Alignment.CenterHorizontally) { Symbol(x.getString("icon"), 22.dp, F.mu); Luft(6); Schrift(1.1f) { T(x.getString("name"), size = 13, align = TextAlign.Center) } } }; repeat(3 - r.size) { Spacer(Modifier.weight(1f)) } } } }

@Composable private fun Abschnitt(t: String, start: Boolean, body: @Composable ColumnScope.() -> Unit) { var open by rememberSaveable(t.substringBefore(" 2")) { mutableStateOf(start) }; Column { Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap("$t ${if (open) "einklappen" else "zeigen"}") { open = !open }.padding(2.dp, 4.dp), verticalAlignment = Alignment.CenterVertically) { T(t, Modifier.weight(1f), 17, 600); Pfeil(open) }; if (open) { Luft(6); Column(verticalArrangement = Arrangement.spacedBy(12.dp), content = body) } } }
@Composable
private fun Statistik(v: JSONObject) { val kern = LocalKern.current; val weg = LocalWeg.current; val y = v.getString("ytext"); val f = F
  Abschnitt("Überblick$y", true) { Zahlen(v.liste("kpis"))
    val rec = v.liste("records"); if (rec.isNotEmpty()) Liste(rec.map { r -> { Row(Modifier.fillMaxWidth().tap { weg.go("#/fahrt/" + r.getInt("id")) }.padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Mu(r.getString("k")); T(r.getString("t"), Modifier.padding(vertical = 1.dp), weight = 700, lh = 1.3); Mu(r.getString("sub")) }; T("›", color = F.mu) } } })
    val p = v.getJSONObject("punct"); Karte { Titel("Pünktlichkeit"); Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) { val s = p.optDouble("score", 0.0)
      val (k, sehen) = waechst(); Box(sehen.size(84.dp), Alignment.Center) { Canvas(Modifier.fillMaxSize()) { val w = 9.dp.toPx(); val o = Offset(w / 2, w / 2); val q = Size(size.width - w, size.height - w); drawArc(f.soft, 0f, 360f, false, o, q, style = Stroke(w)); drawArc(f.prog, -90f, (s * 3.6).toFloat() * k.value, false, o, q, style = Stroke(w)) }; Schrift(1f) { T("${p.get("score")} %", size = 15, weight = 700) } }; Mu(p.getString("text"), Modifier.weight(1f)) } }
    val m = v.liste("months"); val max = m.maxOf { it.getInt("value") }.coerceAtLeast(1); Karte { Titel("km pro Monat$y"); val (k, sehen) = waechst(); Schrift(1f) { Row(sehen.fillMaxWidth().height(118.dp), Arrangement.spacedBy(5.dp), Alignment.Bottom) { m.forEach { x -> val n = x.getInt("value"); Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally) { T(if (n > 0) "$n" else "", Modifier.uebervoll(), 11, color = F.mu, lines = 1, align = TextAlign.Center); Box(Modifier.fillMaxWidth().height(maxOf(2f, 74f * n / max).dp).graphicsLayer { scaleY = k.value; transformOrigin = androidx.compose.ui.graphics.TransformOrigin(.5f, 1f) }.clip(RoundedCornerShape(5.dp, 5.dp, 2.dp, 2.dp)).background(F.prog.copy(.85f))); T(x.getString("label"), Modifier.uebervoll(), 11, color = F.mu, lines = 1, align = TextAlign.Center) } } } } } }
  val c = v.getJSONObject("cal"); Abschnitt("Kalender", true) { Karte { Row(verticalAlignment = Alignment.CenterVertically) { T(c.getString("title"), Modifier.weight(1f), 17, 650, ls = -.015, lh = 1.2); Box(Modifier.width(150.dp)) { Wahl("Anzeige", c.getString("m"), listOf(Gruppe("", c.liste("metrics").map { it.getString("k") to it.getString("t") })), titel = false) { kern.send("meCal", JSONObject().put("m", it)) } } }; Luft(10); Kalender(c); Mu(c.getString("text"), Modifier.padding(top = 8.dp)) } }
  Abschnitt("Ranglisten", false) { v.liste("ranks").forEach { Rang(it) } } }
/** Text darf links und rechts über seinen Platz hinaus (schmale Balken) */
fun Modifier.uebervoll() = this.wrapContentWidth(Alignment.CenterHorizontally, unbounded = true)
@Composable private fun Rang(r: JSONObject) { var all by rememberSaveable(r.getString("key")) { mutableStateOf(false) }; val l = r.liste("rows"); Karte { Titel(r.getString("title")); (if (all) l else l.take(5)).forEach { Meter(it.getString("k"), it.getString("t"), it.getDouble("f")) }
  if (l.size > 5) Box(Modifier.padding(top = 2.dp).heightIn(min = 40.dp).tap { all = !all }, Alignment.CenterStart) { T(if (all) "Weniger zeigen" else "Alle ${l.size} zeigen", size = 13, weight = 600, color = F.link) } } }
@Composable fun Meter(k: String, t: String, f: Double, onClick: (() -> Unit)? = null) = Column((if (onClick != null) Modifier.tap(onClick = onClick) else Modifier).padding(vertical = 4.dp)) { Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { T(k, Modifier.weight(1f), lines = 1); T(t, weight = 700, lines = 1) }; Balken(f, 6.dp, F.soft, modifier = Modifier.padding(top = 4.dp), wachsen = true) }
/** Farben mischen wie color-mix(in srgb) */
fun misch(a: Color, b: Color, k: Float) = Color(a.red + (b.red - a.red) * k, a.green + (b.green - a.green) * k, a.blue + (b.blue - a.blue) * k)
/** Aktivität pro Tag: Spalten sind Wochen, Zeilen Montag bis Sonntag */
@Composable private fun Kalender(c: JSONObject) { val w = c.getJSONArray("weeks"); val n = w.length(); val f = F; val mon = c.liste("months"); val cols = listOf(f.soft, misch(f.soft, f.prog, .28f), misch(f.soft, f.prog, .5f), misch(f.soft, f.prog, .75f), f.prog)
  Schrift(1f) { BoxWithConstraints(Modifier.fillMaxWidth().height(12.dp)) { val s = maxWidth / n; mon.forEach { T(it.getString("label"), Modifier.offset(x = s * it.getInt("col")).wrapContentWidth(Alignment.Start, true), 10, color = F.mu, lh = 1.0, lines = 1) } } }; Luft(6)
  Canvas(Modifier.fillMaxWidth().aspectRatio(n / 7f).semantics { contentDescription = "Aktivität pro Tag" }) { val g = 2.dp.toPx(); val s = (size.width + g) / n; val r = CornerRadius(2.dp.toPx()); for (i in 0 until n) w.getString(i).forEachIndexed { k, x -> if (x != '-') drawRoundRect(cols[x - '0'], Offset(i * s, k * s), Size(s - g, s - g), r) } } }

/** Bild verkleinern (Profil 256 px, JPEG ohne Angaben zu Ort und Gerät), als Base64 */
fun kleinesBild(ctx: android.content.Context, u: android.net.Uri, max: Int = 256): Pair<android.graphics.Bitmap, String> {
  val b = if (android.os.Build.VERSION.SDK_INT >= 28) android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(ctx.contentResolver, u)) { d, i, _ -> val k = minOf(1f, max.toFloat() / maxOf(i.size.width, i.size.height)); d.allocator = android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE; d.setTargetSize((i.size.width * k).toInt().coerceAtLeast(1), (i.size.height * k).toInt().coerceAtLeast(1)) }
    else ctx.contentResolver.openInputStream(u)!!.use { android.graphics.BitmapFactory.decodeStream(it)!! }.let { x -> val k = minOf(1f, max.toFloat() / maxOf(x.width, x.height)); android.graphics.Bitmap.createScaledBitmap(x, (x.width * k).toInt().coerceAtLeast(1), (x.height * k).toInt().coerceAtLeast(1), true) }
  val o = android.graphics.Bitmap.createBitmap(b.width, b.height, android.graphics.Bitmap.Config.ARGB_8888); android.graphics.Canvas(o).apply { drawColor(android.graphics.Color.WHITE); drawBitmap(b, 0f, 0f, null) }
  return o to java.util.Base64.getEncoder().encodeToString(java.io.ByteArrayOutputStream().also { o.compress(android.graphics.Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray()) }

/** Fenster «Profil bearbeiten» */
suspend fun profilBearbeiten(kern: Kern, all: Blaetter) {
  val d = JSONObject(kern.view("profilform")); var bio by mutableStateOf(d.getString("bio")); var pic by mutableStateOf<Pair<android.graphics.Bitmap, String>?>(null); var busy by mutableStateOf(false); var b: Blatt? = null
  suspend fun save(o: JSONObject) { busy = true; val r = kern.call("meSave", o); busy = false; if (r.optBoolean("ok")) b?.close() else kern.toasts.emit(Toast(r.optString("msg"), "", 0)) }
  b = all.open("Profil bearbeiten", foot = { val co = rememberCoroutineScope(); Knopf(if (busy) "Wird gespeichert …" else "Speichern", enabled = !busy) { co.launch { save(JSONObject().put("bio", bio).put("img", pic?.second ?: "")) } }; if (d.getBoolean("pic")) { Luft(8); Knopf("Bild entfernen", "s", enabled = !busy) { co.launch { save(JSONObject().put("drop", true)) } } } }) {
    val ctx = LocalContext.current; val co = rememberCoroutineScope()
    val wahl = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { u -> if (u != null) co.launch { try { pic = withContext(Dispatchers.IO) { kleinesBild(ctx, u) }; b?.dirty = true } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; kern.toasts.emit(Toast("Dieses Bild geht nicht. Nimm ein anderes.", "", 0)) } } }
    Mu("Profilbild (wird auf 256 px verkleinert)", Modifier.padding(top = 12.dp, bottom = 8.dp))
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) { val p = pic; if (p != null) Image(p.first.asImageBitmap(), "Neues Bild", Modifier.size(72.dp).clip(CircleShape), contentScale = androidx.compose.ui.layout.ContentScale.Crop) else Avatar(d.getJSONObject("av"), 72.dp); Knopf("Bild wählen", "s", true) { wahl.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) } }
    Mu("Bio (max. 200 Zeichen)", Modifier.padding(top = 12.dp, bottom = 4.dp))
    BasicTextField(bio, { bio = it.take(200); b?.dirty = true }, Modifier.fillMaxWidth().semantics { contentDescription = "Bio" }, textStyle = style(16, 400, F.tx), minLines = 3, cursorBrush = SolidColor(F.ac), decorationBox = { Box(Modifier.clip(RoundedCornerShape(16.dp)).background(F.soft).padding(15.dp, 14.dp)) { it() } })
  }
}

/** Jahresrückblick: Karten zum Durchwischen (wie js/views/review.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RueckblickSeite(year: String, uid: String, sh: JSONObject, band: Boolean) { val kern = LocalKern.current; val weg = LocalWeg.current; val ctx = LocalContext.current; val co = rememberCoroutineScope(); val a = JSONObject().put("year", year).put("uid", uid).toString(); val v = ansicht("rueckblick", JSONObject(a)); val move = bewegt()
  Seite("Rückblick $year", sh, band, back = true) { if (v == null) { Platzhalter(); return@Seite }; val l = v.liste("slides")
    if (l.isEmpty()) { if (v.getBoolean("loaded")) Karte { Leer("", "In $year keine Fahrten.") } else Platzhalter(); return@Seite }
    val hoch = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }; val st = rememberPagerState { l.size }; val hin: (Int) -> Unit = { d -> val i = (st.currentPage + d).coerceIn(0, l.lastIndex); co.launch { if (move) st.animateScrollToPage(i) else st.scrollToPage(i) } }
    HorizontalPager(st, Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)), verticalAlignment = Alignment.Top) { i -> val s = l[i]; Nacht { Column(Modifier.fillMaxWidth().height(minOf(hoch.value * .68f, 560f).dp).clip(RoundedCornerShape(24.dp)).background(Board).padding(26.dp, 32.dp).semantics { contentDescription = "${i + 1} von ${l.size}" }, Arrangement.spacedBy(6.dp, Alignment.CenterVertically)) {
      T(s.getString("kicker"), size = 15, weight = 600, color = Color.White.copy(.8f))
      s.liste("rows").forEach { r -> val x = rich(r.getJSONArray("x")); when (r.getString("k")) { "big" -> T(x, size = 50.7, weight = 700, ls = -.03, lh = 1.0); "h" -> T(x, size = 30, weight = 700, ls = -.013, lh = 1.2); "sub" -> T(x, Modifier.padding(vertical = 4.dp), 15, color = Color.White.copy(.85f)); else -> T(x, Modifier.padding(vertical = 4.dp), 17, color = Color.White.copy(.92f)) } }
      if (s.getBoolean("last")) Row(Modifier.padding(top = 18.dp), Arrangement.spacedBy(10.dp)) { Box(Modifier.weight(1f).heightIn(min = 52.dp).clip(Pill).background(Color.White).tap { co.launch { teilen(ctx, kern.call("reviewShare", JSONObject(a))) } }, Alignment.Center) { T("Als Bild teilen", weight = 600, color = Board) }; Box(Modifier.weight(1f).heightIn(min = 52.dp).clip(Pill).background(Color.White.copy(.16f)).tap { if (weg.stack.size > 1) weg.back() }, Alignment.Center) { T("Zum Profil", weight = 600) } } } } }
    Row(Modifier.padding(top = 12.dp).fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) { val knopf: @Composable (String, String, Int) -> Unit = { t, d, n -> Box(Modifier.size(44.dp).clip(CircleShape).background(F.card).tap { hin(n) }.semantics { contentDescription = d }, Alignment.Center) { T(t, size = 18) } }
      knopf("‹", "Vorherige Karte", -1); Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { l.indices.forEach { Box(Modifier.size(8.dp).graphicsLayer { val k = if (it == st.currentPage) 1.25f else 1f; scaleX = k; scaleY = k }.clip(CircleShape).background(if (it == st.currentPage) F.tx else F.ln)) } }; knopf("›", "Nächste Karte", 1) } } }
