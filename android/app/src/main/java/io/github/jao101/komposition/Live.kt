package io.github.jao101.komposition

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private fun Kern.lv(k: String, v: Any? = null) = send("lvDo", JSONObject().put("k", k).apply { if (v != null) put("v", v) })
private fun nr(id: Int) = JSONObject().put("id", id)
private val ROT = Color(0xFFff9b9b); private val GRUEN = Color(0xFF86efac); private val GELB = Color(0xFFffd98a); private val ALARM = Color(0xFFb5303f)

/** Live-Seite einer laufenden Fahrt (wie js/views/live.js). tab: Reiter aus der Adresse */
@Composable
fun LiveSeite(id: Int, tab: String, sh: JSONObject) {
  val kern = LocalKern.current; val weg = LocalWeg.current
  DisposableEffect(id, tab) { kern.send("lvOpen", nr(id).put("tab", tab)); onDispose { kern.send("lvClose", nr(id)) } }
  val v = ansicht("fahrtlive", nr(id), 30_000); val d = ansicht("jetzt", nr(id), 1000)
  val wach by kern.wach.collectAsState(); val view = LocalView.current; DisposableEffect(wach) { view.keepScreenOn = wach; onDispose { view.keepScreenOn = false } }
  Seite("Live", sh, false, back = true, night = true) {
    if (v == null || v.optBoolean("gone")) { if (v?.optBoolean("loaded") == true) Karte { T("Fahrt nicht gefunden. Vielleicht wird sie noch geladen.", Modifier.fillMaxWidth().padding(14.dp, 28.dp), color = F.mu, align = TextAlign.Center) } else Platzhalter(); return@Seite }
    Kopf(v, d) { weg.go("#/fahrt/$id") }
    Column(Modifier.padding(top = 12.dp), Arrangement.spacedBy(12.dp)) {
      v.getJSONArray("banners").each { b -> Banner(b.getString("t"), b.getString("k") == "bad") }
      v.getJSONArray("hints").each { h -> Tipp(h) { kern.lv("tab", h.getString("tab")) } }
      v.optJSONObject("fertig")?.let { Fertig(it) }; v.optJSONObject("herz")?.let { h -> Karte { Mitfahrt("Fahrt von ", h, "") } }
      v.optJSONObject("teil")?.let { Zugteil(it) }
      val nummer = v.optJSONObject("nummer"); if (nummer?.getBoolean("oben") == true) Fahrzeugnummer(nummer)
      Reiterleiste(v.getJSONArray("tabs").list().map { it.getString("k") to it.getString("t") }, v.getString("tab")) { kern.lv("tab", it) }
      v.optJSONObject("stops")?.let { Halte(it) }; v.optJSONObject("map")?.let { Karte2(it, d) }; v.optJSONObject("fz")?.let { Wagen(it) }; v.optJSONObject("conn")?.let { Anschluesse(it) }; v.optJSONObject("msg")?.let { Meldungen(it) }
      if (nummer?.getBoolean("oben") == false) Fahrzeugnummer(nummer); v.optJSONObject("ruhe")?.let { Laufruhe(it, d) }; v.optJSONObject("exit")?.let { AusstiegKarte(it) }; v.optJSONObject("plan")?.let { p -> ReiseKarte(p) { kern.send("planGo", nr(p.getInt("id")).put("i", p.getInt("i"))) } }
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (v.getBoolean("ruheGo")) Knopf("Laufruhe messen", "s") { kern.lv("ruhe") }
        if (v.getBoolean("own")) { v.getString("walk").let { if (it.isNotEmpty()) Knopf("Weiter mit dem Zug ab $it", "s") { kern.lv("on", true) } }; Knopf("Weiter ab ${v.getString("to")}", "s") { kern.lv("on") } } else Knopf("＋ Neue Fahrt einchecken", "s") { weg.go("#/checkin") } }
    }
  }
}

/** Angekommen: die Fahrt auf einen Blick, was neu im Album ist, und ein «Gefällt mir» für alle, die mitgefahren sind (wie fertigCard in js/views/live.js) */
@Composable
private fun Fertig(e: JSONObject) { val weg = LocalWeg.current; val big = e.getJSONArray("big").list(); val album = e.getJSONArray("album").list(); val mates = e.getJSONArray("mates").list(); if (big.isEmpty() && album.isEmpty() && mates.isEmpty()) return
  Karte {
    if (big.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { big.forEach { Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) { T(it.getString("z"), size = 26, weight = 700, ls = -.035, lh = 1.2, lines = 1); Mu(it.getString("l"), lines = 1) } } }
    album.forEachIndexed { i, a -> if (i > 0 || big.isNotEmpty()) { Spacer(Modifier.height(if (i == 0) 14.dp else 0.dp)); Strich() }
      Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap { weg.go("#/album/" + a.getString("key")) }.padding(vertical = 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(a.getString("t"), weight = 700); a.getString("sub").let { if (it.isNotEmpty()) Mu(it) } }; T("›", color = F.mu) } }
    mates.forEachIndexed { i, h -> if (i > 0 || big.isNotEmpty() || album.isNotEmpty()) { Spacer(Modifier.height(if (i == 0 && album.isEmpty()) 14.dp else 0.dp)); Strich() }; Mitfahrt("Mit ", h, " gefahren") }
  }
}
@Composable
private fun Mitfahrt(vor: String, h: JSONObject, nach: String) = Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { T(buildAnnotatedString { append(vor); withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(h.getString("name")) }; append(nach) }, Modifier.weight(1f)); Box(Modifier.offset(x = 10.dp)) { Herz(h) } }

/** Zwei Zugteile: in welchem sitzt du? Nur dieses Fahrzeug zählt (wie teilCard in js/views/live.js) */
@Composable
private fun Zugteil(t: JSONObject) = Karte { val kern = LocalKern.current; fun wahl(nr: String) = kern.send("lvTeil", nr(t.getInt("id")).put("nr", nr))
  T("In welchem Zugteil sitzt du?", weight = 700)
  Row(Modifier.padding(top = 10.dp).height(IntrinsicSize.Min), Arrangement.spacedBy(8.dp)) { t.getJSONArray("L").each { u -> Column(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(16.dp)).background(F.soft).tap { wahl(u.getString("nr")) }.padding(8.dp, 10.dp), Arrangement.Center, Alignment.CenterHorizontally) { u.getString("t").let { if (it.isNotEmpty()) T(it, weight = 700, lines = 1) }; T(u.getString("nr"), size = 14, lines = 1) } } }
  Box(Modifier.padding(top = 4.dp).fillMaxWidth().heightIn(min = 44.dp).tap { wahl("") }, Alignment.Center) { T("Weiss nicht", size = 14, weight = 600, color = F.mu) }
}

/** Fahrzeugnummer fehlt: gleich hier eintippen (wie nrCard in js/views/live.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Fahrzeugnummer(n: JSONObject) = Karte {
  val kern = LocalKern.current; val co = rememberCoroutineScope(); val id = n.getInt("id"); var text by remember(id) { mutableStateOf("") }; var model by remember(id) { mutableStateOf("") }; var busy by remember(id) { mutableStateOf(false) }
  fun save(t: String, m: String) { if (!busy) { busy = true; co.launch { try { kern.call("lvNr", nr(id).put("nr", t).put("model", m)) } finally { busy = false } } } }
  T(n.getString("title"), weight = 700)
  n.optJSONObject("mate")?.let { m -> Knopf("Übernehmen von ${m.getString("t")}", "s", true, Modifier.padding(top = 10.dp), !busy) { save(m.getString("nr"), "") } }
  val bus = n.getBoolean("oben"); val models = n.getJSONArray("models").list()
  val feld = @Composable { Feld(n.getString("title"), text, { text = it.take(60) }, if (bus) KeyboardType.Number else KeyboardType.Text, hint = n.getString("hint"), leise = true) { save(text, model) } }
  if (bus) feld() // Bus: zuerst die Nummer, das Modell erst nach dem Tippen
  if (models.isNotEmpty() && (!bus || text.isNotEmpty())) FlowRow(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) { models.forEach { m -> val k = m.getString("k"); Chip(m.getString("t"), model == k) { model = if (model == k) "" else k } } }
  if (!bus) feld()
  if (!bus || text.isNotEmpty()) Knopf("Speichern", "", true, Modifier.padding(top = 10.dp), !busy) { save(text, model) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Kopf(v: JSONObject, d: JSONObject?, onDetails: () -> Unit) = Nacht { val n = v.getJSONObject("next"); val leise = Color.White.copy(.75f); val dez = { k: String -> d?.optString(k) ?: "" }; val big = (LocalConfiguration.current.screenWidthDp * .12f).coerceIn(38f, 54f); val move = bewegt()
  Column(Modifier.ueber(16, 16, 0, 4).fillMaxWidth().clip(RoundedCornerShape(bottomStart = 34.dp, bottomEnd = 34.dp)).background(Board).padding(start = 20.dp, end = 20.dp, top = 6.dp, bottom = 24.dp)) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Linie(v.getJSONObject("badge")); Column(Modifier.weight(1f)) { T(v.getString("who"), size = 13, color = leise, lines = 1); T("nach " + v.getString("to"), weight = 700, lines = if (androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.1f) 2 else 1) }
      Column(horizontalAlignment = Alignment.End) { T(dez("clock"), size = 24, weight = 700, ls = -.02, lh = 1.0); Box(Modifier.ueber(0, 0, 13).tap(onClick = onDetails).padding(vertical = 13.dp)) { T(buildAnnotatedString { withStyle(SpanStyle(textDecoration = TextDecoration.Underline)) { append("Fahrt-Details ›") } }, size = 13, color = Color.White.copy(.8f)) } } }
    Column(Modifier.padding(top = 22.dp, bottom = 14.dp)) { val gone = n.getBoolean("gone")
      T(n.getString("small"), size = 13, color = leise)
      AnimatedContent(n.getString("name"), Modifier.padding(top = 6.dp, bottom = 10.dp).semantics { heading() }, transitionSpec = { if (move) (fadeIn(tween(560)) + slideInVertically(tween(560)) { it / 3 }) togetherWith ExitTransition.None else EnterTransition.None togetherWith ExitTransition.None }, label = "halt") { t ->
        T(buildAnnotatedString { withStyle(SpanStyle(textDecoration = if (gone) TextDecoration.LineThrough else null)) { append(t) } }, size = big, weight = 700, color = Color.White.copy(if (gone) .8f else 1f), ls = -.045, lh = 1.0) }
      n.getString("alert").let { if (it.isNotEmpty()) Box(Modifier.padding(top = 8.dp).clip(RoundedCornerShape(8.dp)).background(ALARM).padding(10.dp, 4.dp)) { T(it, weight = 700) } }
      if (!v.getBoolean("arrived")) FlowRow(Modifier.padding(top = if (n.getString("alert").isEmpty()) 0.dp else 8.dp), Arrangement.spacedBy(10.dp), Arrangement.spacedBy(6.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        n.getString("then").let { if (it.isNotEmpty()) T(buildAnnotatedString { append("Danach "); withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(it) } }, size = 17) }; n.getString("time").let { if (it.isNotEmpty()) T(it, size = 17) }; T(dez("in"), size = 22, weight = 700, ls = -.02)
        val pl = n.getString("pl"); val old = n.getString("plOld"); if (pl.isNotEmpty()) Box(Modifier.clip(RoundedCornerShape(9.dp)).background(if (old.isEmpty()) Color.White else GELB).padding(10.dp, 3.dp)) { T(buildAnnotatedString { append("Gleis $pl"); if (old.isNotEmpty()) withStyle(SpanStyle(Board.copy(.6f), fontWeight = FontWeight(400), textDecoration = TextDecoration.LineThrough)) { append(" $old") } }, size = 17, weight = 700, color = Board) } } }
    val f by animateFloatAsState((d?.optDouble("f") ?: 0.0).toFloat(), tween(if (move) 1000 else 0, easing = LinearEasing), label = "weg"); Balken(f.toDouble(), 8.dp, Color.White.copy(.2f), Color.White)
    if (!v.getBoolean("arrived")) Row(Modifier.padding(top = 4.dp)) { T(dez("km"), Modifier.weight(1f), 13, color = leise); T(v.getString("src"), size = 13, color = leise) }
    val late = v.getString("late"); T(buildAnnotatedString { val b = SpanStyle(fontWeight = FontWeight(700)); val puenktlich = { if (v.optBoolean("sched")) withStyle(SpanStyle(leise)) { append("laut Fahrplan") } else withStyle(SpanStyle(if (late.isEmpty()) GRUEN else ROT, fontWeight = FontWeight(700))) { append(late.ifEmpty { "pünktlich" }) } }
      if (v.getBoolean("arrived")) { append("Angekommen ${v.getString("arr")} "); puenktlich() } else { append("Ziel "); withStyle(b) { append(v.getString("to")) }; append(" ${v.getString("arr")} "); puenktlich(); append(" · noch "); withStyle(b) { append(dez("left")) } } }, Modifier.padding(top = 8.dp), 15)
    v.getString("mates").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 6.dp), 13, color = leise) }
    if (dez("fresh").isNotEmpty() || dez("stale").isNotEmpty()) Row(Modifier.padding(top = 2.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { if (dez("fresh").isNotEmpty()) T(dez("fresh"), size = 13, color = leise); dez("stale").let { if (it.isNotEmpty()) Box(Modifier.clip(RoundedCornerShape(6.dp)).background(GELB).padding(horizontal = 6.dp)) { T(it, size = 13, weight = 700, color = Board) } } }
  }
}

@Composable private fun Banner(t: String, bad: Boolean) = Box(Modifier.padding(horizontal = 16.dp).fillMaxWidth().clip(RoundedCornerShape(if (bad) 12.dp else 16.dp)).background(if (bad) ALARM else F.warn.copy(.14f)).then(if (bad) Modifier else Modifier.border(1.dp, F.warn.copy(.4f), RoundedCornerShape(16.dp))).padding(if (bad) 14.dp else 16.dp, if (bad) 10.dp else 11.dp)) { T(t, size = 14, weight = if (bad) 700 else 400, color = if (bad) Color.White else F.tx) }
@Composable private fun Tipp(h: JSONObject, onClick: () -> Unit) { val k = h.getString("k"); val r = RoundedCornerShape(14.dp); val (bg, line) = when (k) { "weg" -> F.bad.copy(.1f).compositeOver(F.card) to F.bad.copy(.45f); "acc" -> F.card to F.tx.copy(.18f); else -> F.warn.copy(.14f) to F.warn.copy(.4f) }
  Row(Modifier.fillMaxWidth().clip(r).background(bg).border(1.dp, line, r).tap(onClick = onClick).padding(14.dp, 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { if (h.getBoolean("icon")) Symbol("warn", 17.dp, F.warn); T(stil(h.getJSONArray("t")), Modifier.weight(1f), 15); if (h.getBoolean("go")) T("›", color = F.mu) } }
/** Textstücke wie rich(), «g» = grau in gleicher Grösse */
@Composable private fun stil(a: JSONArray) = buildAnnotatedString { val f = F; a.each { p -> withStyle(when (p.getString("s")) { "b" -> SpanStyle(fontWeight = FontWeight(700)); "m" -> SpanStyle(f.mu, 13.sp); "g" -> SpanStyle(f.mu); else -> SpanStyle() }) { append(p.getString("t")) } } }
/** Reiter so breit wie nötig, sonst seitlich schieben */
@Composable private fun Reiterleiste(l: List<Pair<String, String>>, on: String, onPick: (String) -> Unit) = BoxWithConstraints { val room = maxWidth - 8.dp - 2.dp * (l.size - 1)
  Box(Modifier.fillMaxWidth().clip(Pill).background(F.soft).horizontalScroll(rememberScrollState()).padding(4.dp)) { Gleichmaessig(room) { l.forEach { (k, t) -> val a = k == on
    Box(Modifier.heightIn(min = 44.dp).then(if (a) Modifier.schatten(5.dp, 99.dp) else Modifier).clip(Pill).background(if (a) F.up else Color.Transparent).tap(role = Role.Tab) { onPick(k) }.semanticsOn(a).padding(12.dp, 8.dp), Alignment.Center) { T(t, size = 14, weight = 600, color = if (a) F.tx else F.mu, lines = 1) } } } } }
/** Übriger Platz gleichmässig auf alle verteilt (flex: 1 0 auto, Abstand 2) */
@Composable private fun Gleichmaessig(room: Dp, content: @Composable () -> Unit) = Layout(content) { ms, _ -> val gap = 2.dp.roundToPx(); val w = ms.map { it.maxIntrinsicWidth(Constraints.Infinity) }; val more = (room.roundToPx() - w.sum()).coerceAtLeast(0) / ms.size
  val p = ms.mapIndexed { i, m -> m.measure(Constraints(minWidth = w[i] + more, maxWidth = w[i] + more)) }; layout(p.sumOf { it.width } + gap * (p.size - 1), p.maxOf { it.height }) { var x = 0; p.forEach { it.place(x, 0); x += it.width + gap } } }

@Composable
private fun Halte(s: JSONObject) = Karte { val kern = LocalKern.current; val ln = F.ln; val prog = F.prog; val card = F.card; val sp = minOf(mitSchrift(114), 131.dp); val mehr = sp - 114.dp // Spalte mit den Zeiten wächst ein Stück mit, die Linie rückt nach
  Mu(s.getString("sum"), Modifier.padding(bottom = 8.dp), size = 14)
  s.getString("past").let { t -> if (t.isNotEmpty()) Box(Modifier.padding(bottom = 4.dp).fillMaxWidth().heightIn(min = 44.dp).drawBehind { drawLine(ln, Offset(0f, size.height), Offset(size.width, size.height), 1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx()))) }.tap { kern.lv("past") }.padding(start = 74.dp + mehr), Alignment.CenterStart) { T(t, size = 14, weight = 600, color = F.link) } }
  s.getJSONArray("rows").each { r -> val done = r.getBoolean("passed"); val here = r.getBoolean("here"); val first = r.getBoolean("first"); val last = r.getBoolean("last"); val gone = r.getBoolean("gone"); val dim = if (done) .66f else 1f
    if (here) T("▶ " + s.getString("here"), Modifier.fillMaxWidth().drawBehind { drawRect(prog, Offset((131.dp + mehr).toPx(), 0f), Size(4.dp.toPx(), size.height)) }.padding(start = 152.dp + mehr, top = 4.dp, bottom = 4.dp), 13, 700, F.info)
    Row(Modifier.fillMaxWidth().heightIn(min = 46.dp).drawBehind { val u = 1.dp.toPx(); val mid = size.height / 2; val x = 131 * u + mehr.toPx(); val w = 4 * u
      val a = if (first) mid else 0f; val z = if (last) mid else size.height; drawRect(if (done || here) prog else ln, Offset(x, a), Size(w, (if (here) mid else z) - a)); if (here && !last) drawRect(ln, Offset(x, mid), Size(w, z - mid))
      val c = Offset(133 * u + mehr.toPx(), mid); if (here) drawCircle(prog.copy(.2f), 12 * u, c); drawCircle(if (done) prog else card, 7 * u, c); drawCircle(if (done || here || last) prog else ln, 5 * u, c, style = Stroke(4 * u)) }.padding(vertical = 7.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
      Schrift(1.15f) { Column(Modifier.width(sp).alpha(dim)) { listOf("an" to "ran", "ab" to "rab").forEach { (k, q) -> val t = r.getString(k); val real = r.getString(q); if (t.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { T(k, Modifier.width(mitSchrift(17)), 14, color = F.mu, lh = 1.35, lines = 1); T(t, size = 14, lh = 1.35, lines = 1); if (real.isNotEmpty()) T(real, size = 14, weight = 600, color = F.bad, lh = 1.35, lines = 1) } } } }
      Spacer(Modifier.width(14.dp)); val bad = F.bad
      val pl = r.getString("pl"); val old = r.getString("plOld")
      val gross = androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.1f // grosse Schrift: Gleis unter den Namen, sonst bricht der Name mitten im Wort
      val name = @Composable { m: Modifier -> Row(m.alpha(dim), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) { T(buildAnnotatedString { withStyle(SpanStyle(textDecoration = if (gone) TextDecoration.LineThrough else null)) { append(r.getString("n")) } }, Modifier.weight(1f, false), weight = 700, color = if (here) F.info else F.tx); if (gone) Box(Modifier.clip(RoundedCornerShape(6.dp)).background(ALARM).padding(horizontal = 6.dp)) { T("fällt aus", size = 13, weight = 700, color = Color.White, lines = 1) } } }
      val gleis = @Composable { if (pl.isNotEmpty()) Box(Modifier.alpha(dim)) { if (old.isEmpty()) Mu("Gl. $pl", lines = 1) else { val mu = F.mu; T(buildAnnotatedString { append("Gl. $pl "); withStyle(SpanStyle(mu, 13.sp, textDecoration = TextDecoration.LineThrough)) { append(old) } }, color = bad, lines = 1) } } }
      if (gross) Column(Modifier.weight(1f)) { name(Modifier); gleis() } else { name(Modifier.weight(1f)); gleis() } } }
}

@Composable
private fun Karte2(m: JSONObject, d: JSONObject?) = Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(F.card)) {
  Landkarte(m, 320.dp, RoundedCornerShape(0.dp), d?.optJSONArray("train")?.let { Nadel(it.getDouble(0), it.getDouble(1), m.getString("icon"), d.getBoolean("own")) }, d?.optJSONArray("me")?.let { Nadel(it.getDouble(0), it.getDouble(1), "user", d.getBoolean("own")) })
  Mu(d?.optString("src") ?: "", Modifier.padding(14.dp, 8.dp))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Wagen(z: JSONObject) = Karte { val kern = LocalKern.current; val go = offnen()
  Row(Modifier.padding(bottom = 8.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) { if (z.getBoolean("icon")) Symbol("warn", 15.dp); T(stil(z.getJSONArray("sum")), size = 14) }
  val chips = z.getJSONArray("chips").list(); if (chips.size > 1) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 2.dp, bottom = 8.dp), Arrangement.spacedBy(6.dp)) { chips.forEach { c -> Chip(c.getString("t"), c.getBoolean("on")) { kern.lv("stop", c.getInt("i")) } } } else Mu(chips[0].getString("t"))
  z.getJSONArray("big").let { if (it.length() > 0) T(stil(it), Modifier.padding(bottom = 8.dp), 20) }; z.getString("note").let { if (it.isNotEmpty()) Mu(it) }
  z.getJSONArray("warn").let { w -> for (i in 0 until w.length()) Box(Modifier.padding(top = 4.dp, bottom = 8.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(F.warn.copy(.14f)).padding(10.dp, 8.dp)) { T(w.getString(i), weight = 600, color = F.warn) } }
  z.optJSONObject("occ")?.let { Auslastung(it) }
  Sektoren(z.getJSONArray("info").let { a -> List(a.length()) { a.getString(it) } })
  z.getJSONArray("parts").list().let { l -> if (l.isNotEmpty()) Kasten { l.forEach { p -> T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(p.getString("s")) }; append(" → " + p.getString("to")) }) } } }
  Wagenreihung(z.getJSONObject("strip"), acc = z.optJSONObject("acc")) { kern.lv("car", it) }
  z.optJSONObject("car")?.let { c -> Spacer(Modifier.height(4.dp)); Kasten { val bad = F.bad; T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(c.getString("name")) }; append(c.getString("text")); if (c.getBoolean("closed")) { append(" · "); withStyle(SpanStyle(bad)) { append("geschlossen") } } })
    val l = c.getJSONArray("facts"); if (l.length() == 0) Mu("Keine weiteren Angaben."); for (i in 0 until l.length()) Row(Modifier.padding(start = 4.dp), Arrangement.spacedBy(8.dp)) { T("•"); T(l.getString(i)) }
    c.getString("btn").let { if (it.isNotEmpty()) { Luft(8); Knopf(it, if (it == "Hier sitze ich") "" else "s", true) { kern.lv("sit") } } } } }
  Mu(z.getString("hint"), Modifier.padding(top = 4.dp), size = 13)
}

@Composable private fun farbe(s: String) = when (s) { "ok" -> F.ok; "knapp" -> F.warn; else -> F.bad }
@Composable private fun Zeit(c: JSONObject) = Column(horizontalAlignment = Alignment.End) { val bad = F.bad; val k = farbe(c.getString("s"))
  T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(c.getString("t")) }; c.getString("late").let { if (it.isNotEmpty()) withStyle(SpanStyle(bad)) { append(" $it") } } }, lines = 1)
  Box(Modifier.padding(top = 2.dp).clip(Pill).background(k.copy(.13f)).padding(8.dp, 1.dp)) { T(c.getString("tag"), size = 13, weight = 700, color = k, lines = 1) } }
@Composable
private fun Anschluesse(c: JSONObject) { val kern = LocalKern.current; val weg = LocalWeg.current
  c.optJSONObject("my")?.let { m -> val rand = farbe(m.getString("s")); Karte(Modifier.clip(RoundedCornerShape(24.dp)).drawWithContent { drawContent(); val w = 4.dp.toPx(); val r = 24.dp.toPx() // wie border-left mit runden Ecken
    drawPath(Path.combine(PathOperation.Difference, Path().apply { addRect(Rect(0f, 0f, r, size.height)) }, Path().apply { addRoundRect(RoundRect(w, 0f, size.width, size.height, CornerRadius(r - w, r))) }), rand) }, onClick = { weg.go("#/fahrt/" + m.getInt("id")) }) { Column(Modifier.padding(start = 4.dp)) { Titel("Dein Anschluss") }
    Row(Modifier.padding(start = 4.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Linie(m.getJSONObject("badge")); Column(Modifier.weight(1f)) { T(m.getString("to"), weight = 700, lines = 1); T(buildAnnotatedString { val pl = m.getString("pl"); if (pl.isNotEmpty()) { append(pl); m.getString("plOld").let { if (it.isNotEmpty()) { append(" "); withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)) { append(it) } } }; append(" · ") }; append(m.getString("sub")) }, size = 13, color = F.mu) }; Zeit(m) } } }
  c.optJSONObject("alt")?.let { a -> Karte { Titel(c.getString("title")); if (a.getBoolean("busy")) { Mu("Wird geladen…"); return@Karte }
    Mu(a.getString("text"), Modifier.padding(bottom = 4.dp)); val favs = a.getJSONArray("favs").list(); val rows = a.getJSONArray("rows").list()
    if (favs.isNotEmpty()) { Spacer(Modifier.height(22.dp)); Box(Modifier.padding(horizontal = 4.dp)) { Titel("Deine Strecken") }; favs.forEachIndexed { i, r -> if (i > 0) Strich(); Zug(r) { kern.lv("take", r.getString("key")) } }; if (rows.isNotEmpty()) { Spacer(Modifier.height(26.dp)); Box(Modifier.padding(horizontal = 4.dp)) { Titel("Weitere") } } }
    rows.forEachIndexed { i, r -> if (i > 0) Strich(); Zug(r) { kern.lv("take", r.getString("key")) } }
    a.getString("more").let { if (it.isNotEmpty()) Box(Modifier.heightIn(min = 44.dp).tap { kern.lv("more") }.padding(14.dp, 8.dp), Alignment.Center) { T(it, size = 14, weight = 600, color = F.mu) } }
    if (favs.isNotEmpty() || rows.isNotEmpty()) Mu("Tippen zum Einchecken.", Modifier.padding(top = 6.dp)) } }
}
@Composable private fun Zug(r: JSONObject, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().tap(onClick = onClick).padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Linie(r.getJSONObject("badge")); Column(Modifier.weight(1f)) { T(r.getString("to"), weight = 700, lines = 1); Mu(r.getString("sub"), lines = if (r.getBoolean("wrap")) 3 else 1) }; Zeit(r) }

@Composable private fun Meldungen(m: JSONObject) = Karte { val weg = LocalWeg.current
  m.getJSONArray("L").list().forEachIndexed { i, q -> Column(Modifier.padding(top = if (i > 0) 10.dp else 0.dp)) { Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) { if (q.getBoolean("lift")) Symbol("lift", 17.dp); T(q.getString("t"), weight = 700) }; q.getString("d").let { if (it.isNotEmpty()) Mu(it) } } }
  if (m.getBoolean("sx")) Mu("Alle Störungen ›", Modifier.padding(top = 8.dp).tap { weg.go("#/stoerungen") }) }

@Composable private fun Laufruhe(r: JSONObject, d: JSONObject?) = Karte { val kern = LocalKern.current; val b = SpanStyle(fontWeight = FontWeight(700))
  if (r.has("err")) { Titel("Messung nicht möglich"); T(r.getString("err")) } else { Titel("Laufruhe")
    if (r.has("run")) { T(buildAnnotatedString { append("Leg das Handy flach auf den Tisch und lass es liegen. Noch "); withStyle(b) { append(d?.optString("ruhe") ?: r.getString("run")) }; append(" Sekunden.") }); Spacer(Modifier.height(10.dp)); Knopf("Abbrechen", "s", small = true) { kern.lv("ruheStop") } }
    else { T(buildAnnotatedString { append("Diese Messung: "); withStyle(b) { append(r.getString("v")) } }); r.getString("offen").let { if (it.isNotEmpty()) Mu(it) }; r.getJSONArray("typen").list().forEachIndexed { i, t -> if (i == 0) Spacer(Modifier.height(8.dp)) else Strich(); Row(Modifier.padding(vertical = 6.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T(t.getString("typ"), Modifier.weight(1f), lines = 1); Mu(t.getString("n")); T(t.getString("v"), weight = 700) } } } } }

/** «Ausgestiegen in …?» / «Weitergefahren?» für Feed und Live-Seite (wie js/views/exitcard.js) */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AusstiegKarte(x: JSONObject) { val kern = LocalKern.current; val weg = LocalWeg.current; val all = LocalBlaetter.current; val co = rememberCoroutineScope(); val id = x.getInt("id"); var busy by remember(id) { mutableStateOf(false) }
  Karte(Modifier.border(2.dp, F.info, RoundedCornerShape(24.dp))) { T(x.getString("title"), weight = 700); Mu(x.getString("text"))
    FlowRow(Modifier.padding(top = 10.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) {
      if (x.getString("kind") == "early") Knopf("Ja, Fahrt anpassen", small = true, enabled = !busy) { busy = true; co.launch { kern.call("exitYes", nr(id).put("i", x.getInt("i"))); busy = false } }
      else Knopf("Ziel ändern", small = true) { weg.go("#/fahrt/$id"); MainScope().launch { bearbeiten(kern, all, id) } }
      Knopf("Nein, stimmt so", "s", small = true) { kern.send("exitNo", nr(id)) } } } }
