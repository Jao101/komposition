package io.github.jao101.komposition

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import org.json.JSONObject

const val WEB = "https://jao101.github.io/komposition/"

/** Farben hell oder dunkel und passende Symbole in der Statusleiste */
@Composable
fun Rahmen(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) = CompositionLocalProvider(LocalFarben provides if (dark) Dunkel else Hell) { Schrift(1.3f, content) }
@Composable
fun Statusleiste(light: Boolean) {
  val v = LocalView.current; val w = (LocalContext.current as? android.app.Activity)?.window ?: return
  SideEffect { androidx.core.view.WindowCompat.getInsetsController(w, v).isAppearanceLightStatusBars = light }
}

/** Offene Seiten, benannt wie auf der Website («#/fahrt/3»). Unten liegt immer der Feed. */
class Weg(start: List<String> = listOf("#/")) {
  val stack = mutableStateListOf<String>().apply { addAll(start) }
  val top get() = stack.last()
  /** Ist der letzte Wechsel ein Zurück? */
  var zurueck = false; private set
  fun go(h: String) { if (h == top) return; zurueck = false; if (h.startsWith("#/live/") && top.startsWith("#/live/")) stack[stack.lastIndex] = h else if (h in TABS) { stack.clear(); stack.add("#/"); if (h != "#/") stack.add(h) } else stack.add(h) }
  /** Umschalter: andere Seite an gleicher Stelle, Zurück führt zur Seite davor */
  fun statt(h: String) { if (h == top) return; zurueck = false; stack[stack.lastIndex] = h }
  /** Seite, die der Kern zeigen will: Check-in und alte Live-Seite sind danach fertig, Zurück führt nicht mehr dorthin */
  fun next(h: String) { zurueck = false; stack.removeAll { it.startsWith("#/checkin") || it.startsWith("#/abfahrten") || it.startsWith("#/live") }; if (h == "#/") { while (stack.size > 1) stack.removeAt(stack.lastIndex) } else if (stack.isEmpty() || top != h) stack.add(h) }
  /** Reise geändert: Suche und alte Reise sind vorbei, die neue steht an ihrer Stelle */
  fun reise(h: String) { zurueck = false; stack.removeAll { it.startsWith("#/reise/") }; if (stack.lastOrNull() != h) stack.add(h) }
  fun back() { if (stack.size > 1) { zurueck = true; stack.removeAt(stack.lastIndex) } }
  companion object { val TABS = setOf("#/", "#/karte", "#/fahrzeuge", "#/ich", "#/rangliste"); val Saver = listSaver<Weg, String>({ it.stack.toList() }, { Weg(it) }) }
}
val LocalWeg = staticCompositionLocalOf { Weg() }
val LocalKern = staticCompositionLocalOf<Kern> { error("kein Kern") }

/** Seiten, die beim Öffnen gleich den letzten Stand zeigen, statt leer zu beginnen (nichts mit Eingaben) */
private val SOFORT = setOf("feed", "live", "oben", "rang", "fahrt", "ich", "fahrzeuge", "baureihe", "fahrzeug", "kosten", "rueckblick", "stoerungen", "netz", "einstellungen", "datenschutz", "karte", "kartepunkte")
private val VORAUS = listOf("ich" to JSONObject().put("uid", "").put("year", "").put("tab", "ueb").put("shown", 30).toString(), "fahrzeuge" to JSONObject().put("tab", "meine").put("q", "").put("show", "alle").toString(), "karte" to "{}", "rang" to JSONObject().put("period", 30).put("n", 0).toString())

/** Ansicht aus dem Kern: neu, wenn sich etwas ändert, und alle tick ms */
@Composable
fun ansicht(name: String, args: JSONObject = JSONObject(), tick: Long = 0): JSONObject? {
  val kern = LocalKern.current; val n by kern.changes.collectAsState(); val a = args.toString()
  val fest = name in SOFORT; var s by remember(name) { mutableStateOf(if (fest) kern.letzte[name + a] else null) }
  LaunchedEffect(name, a, n) { while (true) { try { s = kern.view(name, JSONObject(a)).also { if (fest) kern.letzte[name + a] = it } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) { android.util.Log.e("App", name, e) }; if (tick <= 0) break; delay(tick) } }
  return remember(s) { s?.takeIf { it != "null" }?.let { JSONObject(it) } }
}

@Composable
fun App(kern: Kern, bilder: Bilder?, kacheln: Kacheln? = null, start: String = "#/", ziel: MutableState<String?>? = null) {
  val blaetter = remember { Blaetter() }; val ctx = LocalContext.current
  val weg = rememberSaveable(saver = Weg.Saver) { Weg(listOf("#/", start).distinct()) }
  CompositionLocalProvider(LocalKern provides kern, LocalBilder provides bilder, LocalWeg provides weg, LocalKacheln provides kacheln, LocalBlaetter provides blaetter) {
    val sh = ansicht("shell", tick = 5000); val profile = ansicht("avatars")
    var toast by remember { mutableStateOf<Toast?>(null) }
    LaunchedEffect(Unit) { kern.asks.collect { a -> blaetter.ask(a.getString("title"), a.getString("text"), a.getJSONArray("opts").list().map { it.getString("k") to it.getString("t") }) { k -> kern.send("answer", JSONObject().put("id", a.getInt("id")).put("k", k)) } } }
    LaunchedEffect(sh?.getString("screen")) { if (sh != null && sh.getString("screen") != "app") { blaetter.list.clear(); kern.letzte.clear(); kern.karte = null } }
    LaunchedEffect(Unit) { kern.toasts.collect { toast = it } }; LaunchedEffect(Unit) { kern.gos.collect { if (it.startsWith("+")) weg.go(it.drop(1)) else weg.next(it) } }
    LaunchedEffect(ziel?.value) { ziel?.value?.let { weg.go(it); ziel.value = null } } // aus einer Mitteilung
    LaunchedEffect(Unit) { val t = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { Absturz.holen(ctx) } ?: return@LaunchedEffect; delay(800); blaetter.ask("Die App ist abgestürzt", "Möchtest du den Fehlerbericht teilen? Er enthält die Fehlerstelle, die App-Version und dein Handy-Modell. Du siehst ihn, bevor du ihn sendest.", listOf("1" to "Bericht teilen", "" to "Nicht teilen")) { if (it == "1") Absturz.teilen(ctx, t) } }
    LaunchedEffect(toast) { val t = toast ?: return@LaunchedEffect; delay(if (t.label.isEmpty()) 3800 else 8000); toast = null }
    var tour by rememberSaveable { mutableStateOf(false) }; var login by rememberSaveable { mutableStateOf<String?>(null) }; val drin = sh?.getString("screen") == "app"
    LaunchedEffect(Unit) { kern.logins.collect { login = it } }; val frei = drin && !tour && sh?.optBoolean("ready") == true && weg.top == "#/" && blaetter.list.isEmpty(); LaunchedEffect(frei) { if (frei) { delay(1200); kern.send("noteStart") } }; LaunchedEffect(sh?.optBoolean("tour"), weg.top, blaetter.list.size) { if (sh?.optBoolean("tour") == true && weg.top == "#/" && blaetter.list.isEmpty()) tour = true }
    CompositionLocalProvider(LocalProfile provides (profile ?: JSONObject()), LocalTour provides { tour = true }) {
      Box(Modifier.fillMaxSize().background(F.bg)) {
        when (sh?.getString("screen")) {
          null, "start" -> Box(Modifier.fillMaxSize().background(Board), Alignment.Center) { Statusleiste(false); val err by kern.fehler.collectAsState(); if (err.isEmpty()) Logo(173.dp, Color.White) else Column(Modifier.padding(28.dp)) { T("Komposition startet nicht", size = 22, weight = 700, color = Color.White); T("Mach bitte ein Bildschirmfoto davon. Im Browser geht es weiter: jao101.github.io/komposition", Modifier.padding(vertical = 10.dp), color = Color.White); T(err, size = 13, color = Color.White.copy(.78f)) } }
          "app" -> Angemeldet(sh, weg)
          else -> Anmeldung(sh)
        }
        BlattRahmen(blaetter)
        if (drin && tour) Einfuehrung { ziel -> tour = false; kern.send("tourSeen"); if (ziel.isNotEmpty()) weg.go(ziel) }
        login?.let { u -> if (drin) TraewellingFenster(u, { login = null }) { back -> login = null; kern.send("trwlBack", JSONObject().put("url", back)) } }
        val band = sh?.getString("screen") == "app"
        Meldung(toast, Modifier.align(Alignment.BottomCenter).navigationBarsPadding().imePadding().padding(bottom = if (band) 88.dp else 20.dp)) { t -> toast = null; if (t.id == Neu.LADEN) (ctx as? android.app.Activity)?.let { Updater.start(it) } else if (t.id >= 0) kern.send("toast", JSONObject().put("id", t.id)) }
      }
    }
  }
}

@Composable
private fun Meldung(t: Toast?, modifier: Modifier, onAction: (Toast) -> Unit) {
  var last by remember { mutableStateOf(t) }; if (t != null) last = t
  AnimatedVisibility(t != null, modifier, enter = slideInVertically { it / 2 } + fadeIn(), exit = fadeOut()) { val x = last ?: return@AnimatedVisibility
    Row(Modifier.padding(horizontal = 16.dp).widthIn(max = 572.dp).fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(F.tx).padding(18.dp, 14.dp), verticalAlignment = Alignment.CenterVertically) {
      T(x.text, Modifier.weight(1f), weight = 500, color = F.bg); if (x.label.isNotEmpty()) T(x.label, Modifier.tap { onAction(x) }.padding(start = 12.dp), weight = 700, color = F.bg) } }
}

@Composable
private fun Angemeldet(sh: JSONObject, weg: Weg) {
  val kern = LocalKern.current; val an by kern.changes.collectAsState() // Hauptseiten im Hintergrund vorbereiten, damit sie beim ersten Öffnen gleich da sind
  LaunchedEffect(an) { delay(700); for ((name, a) in VORAUS) if (kern.letzte[name + a].let { it == null || it == "null" || it.contains("\"loaded\":false") }) try { kern.letzte[name + a] = kern.view(name, JSONObject(a)) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) { android.util.Log.e("App", name, e) } }
  Statusleiste(!isSystemInDarkTheme() && !weg.top.startsWith("#/live/")); BackHandler(weg.stack.size > 1) { weg.back() }
  val live = sh.optJSONObject("live"); val h = weg.top; val kapsel = { p: String -> live != null && p != "#/" && !p.startsWith("#/live") && !p.startsWith("#/checkin") }
  Box(Modifier.fillMaxSize()) {
    Buehne(weg) { h -> val band = kapsel(h)
      when {
        h == "#/" -> FeedSeite(sh, band)
        h.startsWith("#/fahrt/") -> FahrtSeite(h.removePrefix("#/fahrt/").toIntOrNull() ?: 0, sh, band)
        h.startsWith("#/checkin") || h.startsWith("#/abfahrten") -> EincheckenSeite(Uri.decode(h.removePrefix("#/checkin").removePrefix("#/abfahrten").removePrefix("/")), h.startsWith("#/abf"), sh, band)
        h.startsWith("#/live/") -> h.removePrefix("#/live/").split("/").let { p -> LiveSeite(p[0].toIntOrNull() ?: 0, p.getOrElse(1) { "" }, sh) }
        h == "#/rangliste" -> RangSeite(sh, band)
        h == "#/karte" || h == "#/karte/zuege" -> KarteSeite(h.endsWith("/zuege"), sh, band)
        h.startsWith("#/netz") -> NetzSeite(h.removePrefix("#/netz").removePrefix("/"), sh, band)
        h == "#/stoerungen" -> StoerungenSeite(sh, band)
        h == "#/ich" -> IchSeite("", sh, band)
        h.startsWith("#/profil/") -> IchSeite(h.removePrefix("#/profil/"), sh, band)
        h.startsWith("#/rueckblick/") -> h.removePrefix("#/rueckblick/").split("/").let { p -> RueckblickSeite(p[0], p.getOrElse(1) { "" }, sh, band) }
        h == "#/kosten" -> KostenSeite(sh, band)
        h == "#/fahrzeuge" -> FahrzeugeSeite(sh, band)
        h.startsWith("#/album/") -> BaureiheSeite(h.removePrefix("#/album/"), sh, band)
        h.startsWith("#/fahrzeug/") -> FahrzeugSeite(Uri.decode(h.removePrefix("#/fahrzeug/")), sh, band)
        h.startsWith("#/einstellungen") -> EinstellungenSeite(h.removePrefix("#/einstellungen").removePrefix("/"), sh, band)
        h == "#/datenschutz" -> DatenschutzSeite(sh, band)
        h.startsWith("#/umzug") -> UmzugSeite(when (h.removePrefix("#/umzug/")) { "viaduct" -> "via"; "traewelling" -> "trwl"; "csv" -> "csv"; else -> "" }, sh, band)
        h == "#/zu-traewelling" -> SendenSeite(sh, band)
        Regex("#/reise/\\d+").matches(h) -> ReisePlanSeite(h.removePrefix("#/reise/").toIntOrNull() ?: 0, sh, band)
        h == "#/reise" || h.startsWith("#/reise/") -> ReiseSeite(h.removePrefix("#/reise").removePrefix("/"), sh, band)
        else -> KommtNoch(h, sh, band)
      }
    }
    Column(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(start = 16.dp, end = 16.dp, bottom = 12.dp).widthIn(max = 480.dp)) {
      if (kapsel(h)) { LiveKapsel(live!!) { weg.go("#/live/" + live.getInt("id")) }; Spacer(Modifier.height(10.dp)) }
      Schrift(1f) { Menu(h, live, weg) }
    }
  }
}

private class Punkt(val href: String, val label: String, val icon: String)
private val PUNKTE = listOf(Punkt("#/", "Feed", "feed"), Punkt("#/karte", "Karte", "map"), Punkt("#/fahrzeuge", "Fahrzeuge", "train"), Punkt("#/ich", "Ich", "user"))
@Composable
private fun Menu(h: String, live: JSONObject?, weg: Weg) = Row(Modifier.fillMaxWidth().height(64.dp), Arrangement.spacedBy(10.dp)) {
  val base = weg.stack.lastOrNull { it in Weg.TABS } ?: "#/"; val on = if (h == "#/reise" || h.startsWith("#/reise/")) -1 else if (h == "#/fahrzeuge" || h.startsWith("#/fahrzeug/") || h.startsWith("#/album/")) 2 else if (h == "#/kosten" || h.startsWith("#/einstellungen") || h.startsWith("#/umzug") || h == "#/zu-traewelling" || h == "#/datenschutz" || h.startsWith("#/profil/") || h.startsWith("#/rueckblick/")) 3 else if (base == "#/rangliste") 0 else if (h.startsWith("#/karte") || h.startsWith("#/netz")) 1 else PUNKTE.indexOfFirst { it.href == base }.coerceAtLeast(0); val fabOn = h.startsWith("#/checkin")
  BoxWithConstraints(Modifier.weight(1f).fillMaxHeight().schatten(30.dp, 32.dp, 8.dp, .14f).clip(RoundedCornerShape(32.dp)).background(F.pill).padding(5.dp)) {
    val w = maxWidth / 4; val x by animateDpAsState(w * on.coerceAtLeast(0), if (bewegt()) tween(420, easing = CubicBezierEasing(.3f, 1.25f, .5f, 1f)) else tween(0), label = "menu")
    if (!fabOn && on >= 0) Box(Modifier.offset(x = x).width(w).fillMaxHeight().schatten(5.dp, 27.dp, alpha = .1f).clip(RoundedCornerShape(27.dp)).background(F.up))
    Row(Modifier.fillMaxSize()) { PUNKTE.forEachIndexed { i, p -> val a = i == on && !fabOn; val col = if (a) F.tx else F.mu
      Column(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(16.dp)).tap(role = androidx.compose.ui.semantics.Role.Tab) { weg.go(p.href) }.semanticsOn(a), Arrangement.spacedBy(1.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Symbol(p.icon, 24.dp, col); Schrift(1f) { T(p.label, Modifier.uebervoll(), size = if (w < 56.dp) 10 else if (w < 66.dp) 11 else 12, weight = 500, color = col, lines = 1) } } } }
  }
  val go = live != null && !h.startsWith("#/live")
  Column(Modifier.size(64.dp).schatten(24.dp, 32.dp, 8.dp, .24f).clip(CircleShape).background(Board).tap(farbe = Board) { weg.go(if (go) "#/live/" + live!!.getInt("id") else "#/checkin") }.semantics { contentDescription = if (go) "Live: deine Fahrt läuft" else "Einchecken" }, Arrangement.spacedBy(2.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
    if (go) { Spacer(Modifier.height(5.dp)); Puls(Color.White, 8.dp); T("Live", size = 13, weight = 700, color = Color.White, lh = 1.0) } else Symbol("plus", 28.dp, Color.White) }
}

@Composable
private fun LiveKapsel(l: JSONObject, onClick: () -> Unit) = Nacht { Row(Modifier.fillMaxWidth().height(66.dp).schatten(30.dp, 33.dp, 10.dp, .24f).clip(RoundedCornerShape(33.dp)).background(Board).tap(farbe = Board, onClick = onClick).padding(start = 10.dp, end = 20.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
  val f = l.getDouble("f").toFloat()
  Box(Modifier.size(48.dp), Alignment.Center) { Canvas(Modifier.fillMaxSize()) { val k = size.width / 44; val r = 19 * k; val o = Offset(center.x - r, center.y - r); drawCircle(Color.White.copy(.25f), r, style = Stroke(4 * k)); drawArc(Color.White, -90f, 360 * maxOf(.02f, f), false, o, Size(r * 2, r * 2), style = Stroke(4 * k, cap = StrokeCap.Round)) }; T(l.getString("ring"), size = 14, weight = 700) }
  Column(Modifier.weight(1f)) { T(l.getString("text"), size = 17, weight = 700, ls = -.02, lh = 1.25, lines = 1)
    Row(Modifier.padding(top = 2.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Linie(l.getJSONObject("badge"), 12, 0.dp, 6.dp, 0.dp, 6.dp); Mu("→ " + l.getString("to"), lines = 1) } }
  T("›", size = 20, color = F.tx.copy(.7f))
} }

/** Platz für den Inhalt einer Seite, zwischen Kopfzeile und Menü */
val LocalPlatz = staticCompositionLocalOf { 600.dp }
/** Kopfzeile, Hinweise und Inhalt einer Seite. band: unten Platz für die Live-Kapsel; eng: Inhalt geht bis knapp über das Menü (Karte) */
/** Stelle der Seite, um von innen nach oben zu springen */
val LocalRolle = staticCompositionLocalOf<androidx.compose.foundation.ScrollState?> { null }
@Composable
fun Seite(title: String, sh: JSONObject, band: Boolean, back: Boolean = false, night: Boolean = false, foot: (@Composable () -> Unit)? = null, eng: Boolean = false, kopf: Boolean = true, action: (@Composable () -> Unit)? = null, zurueck: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
  val weg = LocalWeg.current; val scroll = rememberScrollState(); val dens = LocalDensity.current; var fh by remember { mutableStateOf(0.dp) }; val typing = WindowInsets.ime.getBottom(dens) > 0; val auf = LocalAuftritt.current
  BoxWithConstraints(Modifier.fillMaxSize()) { val ganz = maxHeight
    val top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding(); val nav = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding(); val head = top + if (!kopf) 10.dp else if (back || action != null) 66.dp else 61.dp; val low = nav + (if (eng) 82.dp else 100.dp) + if (band) 76.dp else 0.dp
    Column(Modifier.fillMaxSize().imePadding().verticalScroll(scroll).graphicsLayer { val k = auf(); if (k != 1f) { alpha = k.coerceIn(0f, 1f); translationY = 18.dp.toPx() * (1 - k) } }.padding(top = head, bottom = low + if (foot != null) fh + 22.dp else 0.dp)) {
      val n = sh.optInt("pending")
      if (n > 0 && !night) Hinweis(if (n == 1) "1 Check-in wartet auf Netz und wird automatisch gesendet." else "$n Check-ins warten auf Netz und werden automatisch gesendet.")
      if (sh.optBoolean("offline") && !night) Hinweis("Kein Netz. Du siehst den letzten Stand; Check-ins werden später gesendet.")
      Column(Modifier.widthIn(max = 600.dp).align(Alignment.CenterHorizontally).fillMaxWidth().padding(16.dp, 4.dp)) { CompositionLocalProvider(LocalRolle provides scroll, LocalPlatz provides (ganz - head - low - 8.dp)) { content() } }
    }
    if (foot != null && !typing) Box(Modifier.align(Alignment.BottomCenter).padding(start = 16.dp, end = 16.dp, bottom = nav + 104.dp).widthIn(max = 568.dp).onSizeChanged { fh = with(dens) { it.height.toDp() } }) { foot() }
    if (!kopf) Box(Modifier.fillMaxWidth().height(top).background(F.bg.copy(.94f))) else Row(Modifier.fillMaxWidth().height(head).background(if (night) Board else F.bg.copy(.94f)).padding(start = 16.dp, end = 16.dp, top = top + 12.dp, bottom = 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
      if (back) Box(Modifier.size(44.dp).clip(CircleShape).background(if (night) Color.White.copy(.16f) else F.card).tap { if (zurueck != null) zurueck() else weg.back() }.semantics { contentDescription = "Zurück" }, Alignment.Center) { Symbol("back", 20.dp, if (night) Color.White else F.tx) }
      T(title, Modifier.weight(1f).semantics { heading() }, size = if (back) 22 else 32, weight = 700, color = if (night) Color.White else F.tx, ls = if (back) -.025 else -.035, lh = 1.2, lines = 1)
      action?.invoke()
    }
  }
}
@Composable
private fun Hinweis(t: String) = Box(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(F.warn.copy(.14f)).padding(16.dp, 11.dp)) { T(t, size = 14) }

/** Seite im Browser öffnen, auch unsere eigene: ohne «selector» gäbe Android sie der App zurück */
fun imBrowser(u: Uri): Intent = Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).apply { if (u.toString().startsWith(WEB)) selector = Intent(Intent.ACTION_VIEW, Uri.fromParts("https", "", null)).addCategory(Intent.CATEGORY_BROWSABLE) }
@Composable fun offnen(): (String) -> Unit { val ctx = LocalContext.current; return { u -> try { ctx.startActivity(imBrowser(Uri.parse(u))) } catch (e: android.content.ActivityNotFoundException) { android.widget.Toast.makeText(ctx, "Keine App dafür gefunden", android.widget.Toast.LENGTH_SHORT).show() } } }

/** Rückfallebene: eine Adresse, die die App nicht kennt */
@Composable
private fun KommtNoch(h: String, sh: JSONObject, band: Boolean) { val go = offnen()
  Seite("Seite", sh, band, back = true) { Karte { Column(Modifier.fillMaxWidth().padding(14.dp, 28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
    T("Diese Seite gibt es in der App nicht", size = 17, weight = 700, align = TextAlign.Center); Spacer(Modifier.height(14.dp)); Knopf("Im Browser öffnen", small = true) { go(WEB + h) } } } } }
object BuildInfo { fun version(c: android.content.Context): String = c.packageManager.getPackageInfo(c.packageName, 0).versionName ?: "" }
