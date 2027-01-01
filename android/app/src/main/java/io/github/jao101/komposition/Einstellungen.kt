package io.github.jao101.komposition

import androidx.compose.ui.semantics.heading
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** Überschrift eines Abschnitts (.set>.sec) */
@Composable fun Abschnitt(t: String, first: Boolean = false) = T(t, Modifier.padding(start = 4.dp, end = 4.dp, top = if (first) 4.dp else 28.dp, bottom = 10.dp).semantics { heading() }, 17, 650, ls = -.015, lh = 1.45)
/** Text mit Links: [{ t, u }] */
@Composable fun Verlinkt(a: JSONArray): AnnotatedString { val go = offnen(); val s = TextLinkStyles(SpanStyle(color = F.link)); return buildAnnotatedString { a.each { p -> val u = p.getString("u"); if (u.isEmpty()) append(p.getString("t")) else withLink(LinkAnnotation.Clickable(u, s) { go(u) }) { append(p.getString("t")) } } } }
@Composable private fun Zeile(t: String, color: Color = F.tx, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap(onClick = onClick).padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { T(t, Modifier.weight(1f), weight = 700, color = color); T("›", color = F.mu) }
private fun an(on: Boolean) = JSONObject().put("on", on)

/** Zeile mit Text darunter und Pfeil */
@Composable private fun Mehr(t: String, sub: String, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).tap(onClick = onClick).padding(16.dp, 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T(t, weight = 700); Mu(sub) }; T("›", color = F.mu) }
/** Sind Mitteilungen auf diesem Handy erlaubt? Nach der Rückkehr aus den Android-Einstellungen neu geprüft */
@Composable private fun erlaubt(): MutableState<Boolean> { val ctx = LocalContext.current; val life = LocalLifecycleOwner.current; val on = remember { mutableStateOf(NotificationManagerCompat.from(ctx).areNotificationsEnabled()) }
  LaunchedEffect(Unit) { life.repeatOnLifecycle(Lifecycle.State.RESUMED) { on.value = NotificationManagerCompat.from(ctx).areNotificationsEnabled() } }; return on }

/** Einstellungen (wie js/views/settings.js). teil: "" = Übersicht, sonst eine Seite aus TEILE (js/setzseite.js) oder «handy» (nur in der App) */
@Composable
fun EinstellungenSeite(teil: String, sh: JSONObject, band: Boolean) {
  val kern = LocalKern.current; val weg = LocalWeg.current; val all = LocalBlaetter.current; val ctx = LocalContext.current; val co = rememberCoroutineScope(); val v = ansicht("einstellungen"); val tour = LocalTour.current
  val sagen: (String) -> Unit = { kern.toasts.tryEmit(Toast(it, "", 0)) }
  var csv by remember { mutableStateOf("") }; val sichern = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { u -> val t = csv; csv = ""; if (u != null && t.isNotEmpty()) co.launch { sagen(if (withContext(Dispatchers.IO) { schreiben(ctx, u, t) }) "Gespeichert" else "Die Datei liess sich nicht speichern.") } }
  val seiten = v?.liste("teile").orEmpty(); val titel = if (teil == "handy") HANDY else seiten.firstOrNull { it.getString("k") == teil }?.getString("t") ?: "Einstellungen"
  Seite(titel, sh, band, back = true) { if (v == null) { Platzhalter(); return@Seite }
    when (teil) {
      "mitteilungen" -> Mitteilungen()
      "handy" -> { Karte { T("Widget «Nächste Reise»", weight = 700); Mu("Zeigt deinen nächsten Zug mit Gleis und Verspätung.", Modifier.padding(top = 4.dp)); Luft(10); Knopf("Hinzufügen", "s") { if (!ReiseWidget.anbieten(ctx)) sagen("Halte den Startbildschirm gedrückt und wähle dort das Widget von Komposition.") } }
        if (linksZu(ctx)) { Luft(12); Karte { T("Links in der App öffnen", weight = 700); Mu("Tippe auf «Link hinzufügen» und wähle jao101.github.io.", Modifier.padding(top = 4.dp)); Luft(10); Knopf("Einstellen", "s") { linksEinstellen(ctx) } } } }
      "konto" -> { Karte(pad = 0.dp) { Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp)) { Mu("Angemeldet als"); T(v.getString("name"), weight = 700); Luft(14); Strich(); Luft(14); Passwort(sagen); Luft(16) }; Strich()
      Box(Modifier.fillMaxWidth().heightIn(min = 52.dp).tap { co.launch { val u = v.getString("unsent"); val weiter = { kern.send("logout") }; if (u.isEmpty()) all.ask("Abmelden?", "Im Browser und auf anderen Geräten bleibst du angemeldet.", listOf("1" to "Abmelden", "" to "Abbrechen")) { if (it == "1") weiter() } else all.ask("Trotzdem abmelden?", u, listOf("1" to "Abmelden", "" to "Abbrechen")) { if (it == "1") weiter() } } }.padding(horizontal = 16.dp), Alignment.CenterStart) { T("Abmelden", weight = 600, color = F.mu) } }
    Luft(12); Liste(listOf({ Zeile("Datenschutz") { weg.go("#/datenschutz") } }, { Zeile("Konto löschen", F.bad) { loeschen(kern, all, v) } })) }
      "traewelling" -> Karte { Traewelling(v.optJSONObject("trwl")) }
      "daten" -> { Karte(pad = 0.dp) { Row(Modifier.fillMaxWidth().tap { weg.go("#/umzug") }.padding(16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T("Fahrten übernehmen", weight = 700); Mu("Von Träwelling, aus Viaduct oder einer CSV-Datei") }; T("›", color = F.mu) } }
    Luft(12); Karte { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T("Fahrten exportieren", weight = 700); Mu("Als CSV-Datei, zum Beispiel für Excel") }; var busy by remember { mutableStateOf(false) }
      Knopf("Exportieren", "s", true, enabled = !busy) { busy = true; co.launch { val r = kern.call("setExport"); busy = false; if (r.has("text")) { csv = r.getString("text"); sichern.launch(r.getString("name")) } else sagen(r.optString("msg")) } } } }
    ViaductDatei(v.getJSONObject("via"), sagen) { name, text -> csv = text; sichern.launch(name) } }
      "einladen" -> Karte { Mu("Jeder Link gilt 7 Tage und für eine Person."); Luft(10); Einladen("Einladungslink erstellen", small = false) }
      "ueber" -> { Karte { val neu = LocalNeu.current; var sucht by remember { mutableStateOf(false) }; var antwort by remember { mutableStateOf("") }; val n by (neu?.da ?: remember { kotlinx.coroutines.flow.MutableStateFlow("") }).collectAsState(); T("App-Version ${BuildInfo.version(ctx)}", weight = 700); Mu(if (n.isEmpty()) antwort.ifEmpty { "Neue Versionen bietet die App von selbst an." } else "Version $n ist da.", Modifier.padding(top = 4.dp)); if (n.isNotEmpty()) { Luft(10); Knopf("Aktualisieren") { (ctx as? android.app.Activity)?.let { Updater.start(it) } } }
      else if (neu != null) { Luft(10); Knopf(if (sucht) "Wird gesucht…" else "Nach Update suchen", "s", true, enabled = !sucht) { sucht = true; co.launch { try { antwort = neu.suchen() } finally { sucht = false } } } }
      val log = remember { Updater.trouble(ctx) }; if (log.isNotEmpty()) { Luft(10); Mu("Ablauf des letzten Updates"); Mu(log, Modifier.padding(top = 4.dp)) } }
    Luft(12); Karte(onClick = { tour() }) { Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T("Einführung ansehen", weight = 700); Mu("Was Komposition alles kann") }; T("›", color = F.mu) } }
    Luft(12); Karte { val l = v.getJSONArray("about"); for (i in 0 until l.length()) { if (i > 0) Luft(8); T(Verlinkt(l.getJSONArray(i)), size = 13, color = F.mu) } } }
      else -> {
    v.optJSONObject("bad")?.let { b -> Karte { T(b.getString("t"), weight = 700); Mu(b.getString("sub")); Row(Modifier.padding(top = 8.dp), Arrangement.spacedBy(8.dp)) { Knopf("Nochmals versuchen", "s", true) { kern.send("setRetry") }; Knopf("Verwerfen", "s", true) { kern.send("setDrop") } } }; Luft(12) }
    v.getString("wait").let { if (it.isNotEmpty()) { Karte { T(it, weight = 700); Mu("Sie werden automatisch gesendet, sobald du online bist. Nachträglich gibt es nur 1 Punkt."); Luft(8); Knopf("Jetzt senden", "s") { kern.send("setFlush") } }; Luft(12) } }
    val n by (LocalNeu.current?.da ?: remember { kotlinx.coroutines.flow.MutableStateFlow("") }).collectAsState(); if (n.isNotEmpty()) { Karte { T("Version $n ist da.", weight = 700); Luft(10); Knopf("Aktualisieren") { (ctx as? android.app.Activity)?.let { Updater.start(it) } } }; Luft(12) }
    Karte { HakenMit("Schnell einchecken", "", v.getBoolean("quick"), 600) { kern.send("setQuick", an(it)) }; Mu(v.getString("quickText"), Modifier.padding(top = 4.dp)); Luft(14); Strich(); Luft(14)
      var mehr by rememberSaveable { mutableStateOf(false) }; HakenMit("Standort während der Fahrt teilen", "", v.getBoolean("share"), 600) { kern.send("setShare", an(it)) }; Mu("Andere sehen dich auf der Karte, nur solange du eingecheckt bist.", Modifier.padding(top = 4.dp, bottom = 10.dp)); Klapp("Mehr erfahren", mehr) { mehr = !mehr }; if (mehr) Mu(v.getString("shareMore"), Modifier.padding(top = 12.dp)) }
    Luft(12); val darf by erlaubt()
    Liste(seiten.flatMap { x -> val k = x.getString("k"); listOf<@Composable () -> Unit>({ Mehr(x.getString("t"), if (k == "mitteilungen") (if (darf) "An auf diesem Handy" else "Aus auf diesem Handy") else x.getString("sub")) { weg.go("#/einstellungen/$k") } }) + if (k == "mitteilungen") listOf<@Composable () -> Unit>({ Mehr(HANDY, "Nächste Reise auf dem Startbildschirm") { weg.go("#/einstellungen/handy") } }) else emptyList() })
      }
    }
  }
}
private const val HANDY = "Widget und Links"
/** «Neue Fahrten für Viaduct» (js/viaductseite.js): nur für Leute, die Fahrten aus Viaduct übernommen haben */
@Composable
private fun ViaductDatei(d: JSONObject, sagen: (String) -> Unit, sichern: (String, String) -> Unit) { val kern = LocalKern.current; val co = rememberCoroutineScope(); val go = offnen(); var busy by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { kern.send("viaOpen") }
  if (!d.getBoolean("show")) return
  val datei = { again: Boolean -> busy = true; co.launch { val r = kern.call("viaFile", JSONObject().put("again", again)); busy = false; if (r.has("text")) sichern(r.getString("name"), r.getString("text")) else sagen(r.optString("msg")) }; Unit }
  Luft(12); Karte { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T("Neue Fahrten für Viaduct", weight = 700); Mu(d.getString("text")) }; if (d.getInt("n") > 0) Knopf("Datei erstellen", "s", true, enabled = !busy) { datei(false) } }
    if (d.getBoolean("made")) { Luft(12); Knopf("Import bei Viaduct öffnen") { go(d.getString("url")) } }
    if (d.getBoolean("again")) { Luft(8); Knopf("Letzte Datei nochmals", "s", true, enabled = !busy) { datei(true) } } } }
/** Zeile zum Aufklappen (details.more) */
@Composable fun Klapp(t: String, open: Boolean, onClick: () -> Unit) = Row(Modifier.ueber(0, 0, 8, 8).heightIn(min = 40.dp).tap(onClick = onClick), verticalAlignment = Alignment.CenterVertically) { Dreieck(open, F.link); T(t, size = 14, weight = 600, color = F.link) }

@Composable
private fun Mitteilungen() = Karte { val ctx = LocalContext.current; var on by erlaubt()
  val einstellungen = { ctx.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
  val frage = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> on = ok; if (ok) LiveService.kick(ctx) else einstellungen() }
  T(if (on) "Die Live-Mitteilung deiner Fahrt ist an: Countdown, nächster Halt, Verspätung, Gleisänderung, Ausfall, gleich da." else "Für die Live-Mitteilung deiner Fahrt braucht die App deine Erlaubnis.")
  if (!on) { Luft(8); Knopf("Mitteilungen erlauben") { if (Build.VERSION.SDK_INT >= 33) frage.launch("android.permission.POST_NOTIFICATIONS") else einstellungen() } }
  val kern = LocalKern.current; val v = ansicht("mitteilungen"); if (on && v != null) { LaunchedEffect(Unit) { kern.send("pushCheck") }; Luft(8)
    v.liste("groups").forEach { g -> val id = g.getString("id"); HakenMit(g.getString("t"), g.getString("sub"), g.getBoolean("on")) { kern.send("pushSet", JSONObject().put("id", id).put("on", it)) } }
    val err = v.getString("error"); if (err.isNotEmpty()) T(err, Modifier.padding(top = 8.dp), 13, color = F.bad)
    if (v.getBoolean("other")) Mu("Hast du die Mitteilungen auf diesem Handy auch im Browser an, schalte sie dort aus. Sonst kommt alles doppelt.", Modifier.padding(top = 8.dp)) } }

@Composable
private fun Passwort(sagen: (String) -> Unit) { val kern = LocalKern.current; val co = rememberCoroutineScope(); var pw by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }
  val los = { if (!busy) { busy = true; co.launch { val r = kern.call("setPassword", JSONObject().put("pw", pw)); busy = false; if (r.optBoolean("ok")) pw = "" else sagen(r.optString("msg")) } }; Unit }
  T("Passwort setzen", size = 15, weight = 600); Mu("Damit meldest du dich in der App ohne Mail an.")
  Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Bottom) { Column(Modifier.weight(1f)) { Feld("Neues Passwort", pw, { pw = it }, KeyboardType.Password, ContentType.NewPassword, "Mindestens 8 Zeichen", done = los, leise = true) }; Knopf("Speichern", "s", true, Modifier.padding(bottom = 4.dp), enabled = !busy, onClick = los) } }

@Composable
private fun Traewelling(a: JSONObject?) { val kern = LocalKern.current; val weg = LocalWeg.current; val f = FontWeight(700)
  if (a == null) { Mu("Deine Check-ins erscheinen dann auch bei Träwelling. Komposition sieht dein Passwort nie."); Luft(10); Knopf("Mit Träwelling verbinden") { kern.send("trwlConnect") }; return }
  T(buildAnnotatedString { append("✓ Verbunden"); val u = a.getString("user"); if (u.isNotEmpty()) { append(" als "); withStyle(SpanStyle(fontWeight = f)) { append("@$u") } } }, Modifier.padding(bottom = 8.dp)); val saved = a.getBoolean("saved")
  if (!saved) { Mu("Die Verbindung gilt nur in dieser App. Im Konto gespeichert, bleibt sie auch nach dem Abmelden und auf anderen Geräten."); Luft(10); Knopf("Im Konto speichern", "s", true) { kern.send("trwlSave") }; Luft(8) }
  HakenMit("Neue Check-ins auch bei Träwelling", "", a.getBoolean("mirror"), 600) { kern.send("trwlMirror", an(it)) }; Mu("Die App sucht dort denselben Zug. Private Fahrten bleiben auch dort privat.", Modifier.padding(bottom = 10.dp))
  Row(Modifier.fillMaxWidth().tap { weg.go("#/zu-traewelling") }.padding(vertical = 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T("Alle Fahrten zu Träwelling senden", weight = 700); Mu("Was dort fehlt, wird nachgetragen") }; T("›", color = F.mu) }
  Knopf("Trennen", "g", true, Modifier.padding(top = 8.dp)) { kern.send("trwlOff") }
  Mu((if (saved) "Die Verbindung gilt auf allen deinen Geräten. Trennen löscht sie überall." else "Trennen löscht den Zugang auf diesem Gerät.") + " Ganz entfernen kannst du ihn bei Träwelling unter Einstellungen → Anwendungen.", Modifier.padding(top = 6.dp), size = 13) }

/** Konto löschen: zur Sicherheit den eigenen Namen eintippen */
private fun loeschen(kern: Kern, all: Blaetter, v: JSONObject) { val d = v.getJSONArray("del"); val name = v.getString("name"); var t by mutableStateOf(""); var busy by mutableStateOf(false)
  all.open("Konto löschen") { b -> val co = rememberCoroutineScope(); T(d.getString(0), Modifier.padding(vertical = 13.dp)); Mu(d.getString(1)); Feld("Zum Bestätigen deinen Namen eintippen: $name", t, { t = it }); Luft(14)
    Knopf(if (busy) "Wird gelöscht …" else "Endgültig löschen", "x", enabled = !busy && t.trim().equals(name.trim(), true)) { busy = true; co.launch { val r = kern.call("setDelete", JSONObject().put("name", t)); busy = false; if (r.optBoolean("ok")) b.close() else kern.toasts.emit(Toast(r.optString("msg"), "", 0)) } } } }

private fun schreiben(ctx: Context, u: Uri, t: String) = try { ctx.contentResolver.openOutputStream(u, "wt")!!.use { it.write(t.toByteArray()) }; true } catch (e: Exception) { android.util.Log.w("App", "Export", e); false }

@Composable
fun DatenschutzSeite(sh: JSONObject, band: Boolean) = Seite("Datenschutz", sh, band, back = true) { val v = ansicht("datenschutz"); if (v == null) Platzhalter() else Karte {
  v.getJSONArray("parts").list().forEachIndexed { i, p -> if (i > 0) Luft(14); Titel(p.getString("t")); val l = p.getJSONArray("list"); Column(verticalArrangement = Arrangement.spacedBy(6.dp)) { for (k in 0 until l.length()) Punkt(l.getString(k), 15) } }
  Luft(14); T(Verlinkt(v.getJSONArray("end")), size = 13, color = F.mu) } }
/** Punkt einer Liste (ul) */
@Composable fun Punkt(t: String, size: Int, color: Color = F.tx, nr: String = "•") = Row { T(nr, Modifier.width(18.dp), size, color = color); T(t, Modifier.weight(1f), size, color = color) }

// ---- Anmeldung bei Träwelling ----
/** Seite von Träwelling in der App. Zurück geht es an die Adresse der Website, die bei Träwelling eingetragen ist: hier abfangen und dem Kern geben. */
@Composable
fun TraewellingFenster(url: String, zu: () -> Unit, fertig: (String) -> Unit) {
  var ort by remember { mutableStateOf(Uri.parse(url).host.orEmpty()) }; BackHandler { zu() }
  Column(Modifier.fillMaxSize().background(F.bg).tap(role = androidx.compose.ui.semantics.Role.Image) {}.statusBarsPadding().navigationBarsPadding().imePadding()) {
    Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 16.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { T("Bei Träwelling anmelden", weight = 700, lines = 1); Mu(ort, lines = 1) }; Box(Modifier.size(44.dp).tap(onClick = zu).semantics { contentDescription = "Schliessen" }, Alignment.Center) { Symbol("x", 20.dp) } }
    AndroidView({ c -> WebView(c).apply {
      settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.allowFileAccess = false; settings.allowContentAccess = false
      webViewClient = object : WebViewClient() { private var ende = false
        private fun da(v: WebView, u: Uri): Boolean { if (!zurueck(u)) return false; v.stopLoading(); if (!ende) { ende = true; fertig(u.toString()) }; return true }
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = if (!request.isForMainFrame) false else da(view, request.url) || request.url.scheme != "https"
        override fun onPageStarted(view: WebView, u: String, favicon: Bitmap?) { if (!da(view, Uri.parse(u))) ort = Uri.parse(u).host.orEmpty() } }
      loadUrl(url) } }, Modifier.weight(1f).fillMaxWidth(), onRelease = { w -> w.stopLoading(); w.destroy(); CookieManager.getInstance().removeAllCookies(null); WebStorage.getInstance().deleteAllData() })
  }
}
fun zurueck(u: Uri) = u.scheme == "https" && u.host == Uri.parse(WEB).host && u.path == Uri.parse(WEB).path && u.getQueryParameter("state") != null

/** Gibt Android unsere Links (noch) nicht der App? Ab Android 12 lässt sich das prüfen und von Hand einschalten; davor fragt Android selbst. */
fun linksZu(c: android.content.Context): Boolean { if (android.os.Build.VERSION.SDK_INT < 31) return false
  return try { val s = c.getSystemService(android.content.pm.verify.domain.DomainVerificationManager::class.java)?.getDomainVerificationUserState(c.packageName) ?: return false
    !s.isLinkHandlingAllowed || s.hostToStateMap[Uri.parse(WEB).host] == android.content.pm.verify.domain.DomainVerificationUserState.DOMAIN_STATE_NONE } catch (e: Exception) { false } }
private fun linksEinstellen(c: android.content.Context) { if (android.os.Build.VERSION.SDK_INT < 31) return
  try { c.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, Uri.parse("package:" + c.packageName))) } catch (e: android.content.ActivityNotFoundException) { c.startActivity(android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.packageName))) } }
