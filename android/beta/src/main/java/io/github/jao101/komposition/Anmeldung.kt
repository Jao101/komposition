package io.github.jao101.komposition

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable
fun Feld(label: String, value: String, onChange: (String) -> Unit, type: KeyboardType = KeyboardType.Text, content: ContentType? = null, hint: String = "", leise: Boolean = false, done: (() -> Unit)? = null) {
  val src = remember { MutableInteractionSource() }; val focus by src.collectIsFocusedAsState(); val r = RoundedCornerShape(16.dp); val secret = type == KeyboardType.Password
  if (leise) Spacer(Modifier.height(10.dp)) else Mu(label, Modifier.padding(top = 12.dp, bottom = 4.dp))
  BasicTextField(value, onChange, Modifier.fillMaxWidth().semantics { contentDescription = label; if (content != null) contentType = content }, textStyle = style(16, 400, F.tx), singleLine = true, interactionSource = src, cursorBrush = SolidColor(F.ac),
    visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None, keyboardOptions = KeyboardOptions(keyboardType = type, autoCorrectEnabled = type == KeyboardType.Text, imeAction = if (done != null) ImeAction.Done else ImeAction.Next),
    keyboardActions = KeyboardActions(onDone = { done?.invoke() }), decorationBox = { Box(Modifier.clip(r).background(F.soft).border(2.dp, if (focus) F.ac else Color.Transparent, r).padding(15.dp, 14.dp)) { if (value.isEmpty() && hint.isNotEmpty()) T(hint, color = F.mu, lines = 1); it() } })
}
@Composable
private fun Antwort(m: JSONObject?) { val t = m?.optString("msg").orEmpty(); if (t.isNotEmpty()) Box(Modifier.padding(top = 12.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (m!!.optBoolean("good")) F.ok.copy(.13f) else F.bad.copy(.12f)).padding(12.dp, 10.dp)) { T(t, size = 14) } }

@Composable
fun Anmeldung(sh: JSONObject) = when (sh.getString("screen")) { "login" -> Start(sh.getBoolean("invited")); else -> Zwischen(sh.getString("screen")) }

private val FEATS = listOf("Einchecken ab Standort" to "Die App zeigt alle Abfahrten in deiner Nähe oder erkennt den Zug, in dem du schon sitzt.", "Live unterwegs" to "Nächster Halt, Gleis, Verspätung und Anschlüsse, auf Wunsch auch als Mitteilung.",
  "Wagenreihung" to "In welchem Sektor dein Wagen hält und welches Fahrzeug du erwischt hast.", "Deine Karte" to "Jede Strecke auf der Karte, dazu Bahnhöfe, Fahrzeuge und Abzeichen.", "Statistik & Rückblick" to "Kilometer, Pünktlichkeit, Lieblingsstrecke und dein Jahr zum Teilen.", "Mit Kollegen" to "Feed, Rangliste und sehen, wer im selben Zug sitzt.")

/** Startseite für Neue und Anmeldung (wie landing in js/main.js) */
@Composable
private fun Start(invited: Boolean) {
  Statusleiste(false); val kern = LocalKern.current; val co = rememberCoroutineScope(); val scroll = rememberScrollState(); val go = offnen()
  var email by rememberSaveable { mutableStateOf("") }; var pw by remember { mutableStateOf("") }; var have by rememberSaveable { mutableStateOf(false) }; var msg by remember { mutableStateOf<JSONObject?>(null) }; var busy by remember { mutableStateOf(false) }
  val up = invited && !have; val down: () -> Unit = { co.launch { scroll.animateScrollTo(scroll.maxValue) } }
  fun send(mode: String) { if (!busy) co.launch { busy = true; msg = null; msg = kern.call("login", JSONObject().put("mode", mode).put("email", email.trim()).put("password", pw)); busy = false } }
  Column(Modifier.fillMaxSize().background(F.bg).imePadding().verticalScroll(scroll), horizontalAlignment = Alignment.CenterHorizontally) {
    Nacht { Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(bottomStart = 34.dp, bottomEnd = 34.dp)).background(Board).statusBarsPadding().padding(start = 22.dp, end = 22.dp, top = 14.dp, bottom = 34.dp), Arrangement.spacedBy(14.dp)) {
      Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(40.dp).clip(RoundedCornerShape(13.dp)).background(Color.White), Alignment.Center) { Logo(32.dp, Board) }; T("Komposition", Modifier.weight(1f), 18, 700)
        Box(Modifier.heightIn(min = 44.dp).clip(Pill).background(Color.White.copy(.16f)).tap(onClick = down).padding(14.dp, 8.dp), Alignment.Center) { T("Anmelden", size = 14, weight = 600) } }
      Spacer(Modifier.height(16.dp)); if (invited) Box(Modifier.clip(Pill).background(Color.White.copy(.16f)).padding(14.dp, 6.dp)) { T("Du bist eingeladen", weight = 600) }
      T("Jede Fahrt festhalten.", size = 50, weight = 700, ls = -.05, lh = .96); T("Zug, Tram, Bus und Schiff: in Sekunden einchecken, live mitfahren und am Ende des Jahres sehen, wie weit du gekommen bist.", Modifier.widthIn(max = 335.dp), 17, color = F.mu)
      Mu("Einchecken heisst hier: deine Fahrt aufschreiben. Ein Billett brauchst du trotzdem.")
      Box(Modifier.heightIn(min = 52.dp).clip(Pill).background(Color.White).tap(onClick = down).padding(28.dp, 14.dp), Alignment.Center) { T(if (invited) "Jetzt mitmachen" else "Anmelden", weight = 600, color = Board) }
      Column(Modifier.padding(top = 14.dp).fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Color.White.copy(.1f)).padding(16.dp), Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { Box(Modifier.clip(RoundedCornerShape(8.dp)).background(Color.White).padding(8.dp, 2.dp)) { T("S 7", size = 13, weight = 700, color = Board) }; T("Rapperswil → Zürich HB", weight = 700) }
        T(buildAnnotatedString { append("Nächster Halt "); withStyle(SpanStyle(fontWeight = FontWeight(700))) { append("Meilen") }; append(" · 17:42 · Gleis 2") }, size = 13, color = F.mu); Balken(.58, 6.dp, F.soft)
        Row { Mu("RABe 514 041", Modifier.weight(1f)); T("+2'", size = 13, weight = 700, color = F.warn) } }
    } }
    Column(Modifier.widthIn(max = 600.dp).padding(18.dp, 22.dp).navigationBarsPadding(), Arrangement.spacedBy(12.dp)) {
      FEATS.forEach { (t, d) -> Karte { T(t, weight = 700); T(d, Modifier.padding(top = 4.dp), 15, color = F.mu) } }
      Karte(Modifier.padding(top = 10.dp)) { T("Schon bei Träwelling oder Viaduct?", Modifier.padding(bottom = 8.dp), 22, 700, lh = 1.2)
        listOf("Deine Fahrten kommen mit:" to " Träwelling über deinen Namen, Viaduct über die CSV-Datei. Doppelte werden übersprungen.", "Träwelling parallel weiter nutzen:" to " Verbinde dein Konto, dann checkt Komposition dort automatisch mit ein.").forEachIndexed { i, (b, t) -> Row(Modifier.padding(top = if (i > 0) 8.dp else 0.dp)) { T("•", Modifier.width(18.dp).padding(start = 2.dp)); T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(b) }; append(t) }, Modifier.weight(1f)) } } }
      Karte(Modifier.padding(top = 10.dp)) {
        T(if (invited) "Konto erstellen oder anmelden" else "Anmelden", Modifier.padding(bottom = 8.dp), 22, 700, lh = 1.2)
        Mu(if (invited) "Mit deinem Konto nimmst du die Einladung an." else "Komposition läuft auf Einladung: Frag jemanden, der schon dabei ist, nach einem Link. Damit kannst du hier ein Konto erstellen.")
        Feld("E-Mail", email, { email = it }, KeyboardType.Email, ContentType.EmailAddress); Feld(if (up) "Passwort (mindestens 8 Zeichen)" else "Passwort", pw, { pw = it }, KeyboardType.Password, if (up) ContentType.NewPassword else ContentType.Password) { send(if (up) "up" else "in") }
        Antwort(msg); Spacer(Modifier.height(14.dp)); Knopf(if (busy) "Einen Moment …" else if (up) "Konto erstellen" else "Anmelden", enabled = !busy) { send(if (up) "up" else "in") }
        if (invited) { Spacer(Modifier.height(8.dp)); Knopf(if (up) "Ich habe schon ein Konto" else "Neues Konto erstellen", "g") { have = up; msg = null } }
        Spacer(Modifier.height(8.dp)); Knopf(if (up) "Ohne Passwort: Link per Mail" else "Passwort vergessen? Login-Link per Mail", "g", enabled = !busy) { send("link") } }
      if (!invited) Einladung()
      Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { Mu("Offen und frei (AGPL) · Fahrplandaten: opentransportdata.swiss, Transitous, Karten © OpenStreetMap", size = 12, align = TextAlign.Center)
        Row { listOf("Quellcode" to "https://github.com/Jao101/komposition", "Transitous" to "https://transitous.org/sources/", "Datenschutz" to WEB + "#/datenschutz").forEach { (t, u) -> Box(Modifier.heightIn(min = 44.dp).tap { go(u) }.padding(horizontal = 10.dp), Alignment.Center) { T(t, size = 13, weight = 600, color = F.link) } } } }
    }
  }
}
@Composable
private fun Einladung() { val kern = LocalKern.current; val co = rememberCoroutineScope(); var link by remember { mutableStateOf("") }; var open by remember { mutableStateOf(false) }; var msg by remember { mutableStateOf<JSONObject?>(null) }
  if (!open) Knopf("Ich habe einen Einladungslink", "g") { open = true } else Karte { val go: () -> Unit = { co.launch { msg = kern.call("invite", JSONObject().put("link", link)) } }; Feld("Einladungslink", link, { link = it }, KeyboardType.Uri, done = go); Antwort(msg); Spacer(Modifier.height(14.dp)); Knopf("Weiter", onClick = go) } }

/** Beitreten, noch nicht freigeschaltet, keine Verbindung */
@Composable
private fun Zwischen(kind: String) {
  Statusleiste(!isSystemInDarkTheme()); val kern = LocalKern.current; val co = rememberCoroutineScope(); var v by remember(kind) { mutableStateOf("") }; var msg by remember(kind) { mutableStateOf<JSONObject?>(null) }; var busy by remember(kind) { mutableStateOf(false) }
  fun send(name: String, key: String = "") { if (!busy) co.launch { busy = true; msg = kern.call(name, JSONObject().apply { if (key.isNotEmpty()) put(key, v.trim()) }); busy = false } }
  Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).statusBarsPadding().padding(18.dp, 40.dp).widthIn(max = 420.dp)) {
    Box(Modifier.size(64.dp).clip(RoundedCornerShape(20.dp)).background(Board), Alignment.Center) { Logo(52.dp, Color.White) }; Spacer(Modifier.height(14.dp))
    T(when (kind) { "join" -> "Du bist eingeladen"; "retry" -> "Keine Verbindung"; else -> "Noch nicht freigeschaltet" }, size = 24, weight = 700, lh = 1.2)
    when (kind) {
      "join" -> { Feld("Dein Vorname (für Feed und Rangliste)", v, { v = it.take(40) }, content = ContentType.PersonFirstName) { send("join", "name") }; Antwort(msg); Spacer(Modifier.height(14.dp)); Knopf("Beitreten", enabled = !busy && v.isNotBlank()) { send("join", "name") } }
      "retry" -> { Mu("Du bist angemeldet, aber der Server antwortet gerade nicht. Versuch es gleich nochmals.", Modifier.padding(vertical = 13.dp)); Knopf("Nochmals versuchen", enabled = !busy) { send("retry") } }
      else -> { Mu("Dein Konto ist angemeldet, aber noch kein Mitglied. Füge deinen Einladungslink ein. Hast du keinen, frag jemanden, der schon dabei ist.", Modifier.padding(vertical = 13.dp)); Feld("Einladungslink", v, { v = it }, KeyboardType.Uri) { send("invite", "link") }; Antwort(msg); Spacer(Modifier.height(14.dp)); Knopf("Weiter", enabled = !busy) { send("invite", "link") }; Spacer(Modifier.height(10.dp)); Knopf("Abmelden", "s") { send("logout") } }
    }
  }
}
