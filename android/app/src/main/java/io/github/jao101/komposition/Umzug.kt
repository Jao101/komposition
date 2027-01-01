package io.github.jao101.komposition

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Datei vom Handy wählen, Name und Text zurück */
@Composable
private fun datei(done: (String, String) -> Unit): () -> Unit { val ctx = LocalContext.current; val kern = LocalKern.current; val co = rememberCoroutineScope()
  val l = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { u -> if (u != null) co.launch { val r = withContext(Dispatchers.IO) { lesen(ctx, u) }; if (r == null) kern.toasts.emit(Toast("Die Datei liess sich nicht lesen.", "", 0)) else done(r.first, r.second) } }
  return { try { l.launch(arrayOf("*/*")) } catch (e: android.content.ActivityNotFoundException) { kern.toasts.tryEmit(Toast("Auf diesem Handy fehlt eine App für Dateien.", "", 0)) } } }
/** Höchstens 20 MB, sonst null */
fun lesen(ctx: Context, u: Uri): Pair<String, String>? = try {
  val name = ctx.contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: u.lastPathSegment.orEmpty()
  val b = ctx.contentResolver.openInputStream(u)!!.use { i -> val o = java.io.ByteArrayOutputStream(); val p = ByteArray(65536); while (o.size() <= MAX) { val n = i.read(p); if (n < 0) break; o.write(p, 0, n) }; o.toByteArray() }; if (b.size > MAX) null else name to b.decodeToString()
} catch (e: Exception) { android.util.Log.w("App", "Datei", e); null }
private const val MAX = 20 shl 20

@Composable private fun Laeuft(t: String, size: Int = 16, weight: Int = 400) = Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { Kreisel(); T(t, Modifier.weight(1f), size, weight) }
@Composable private fun Fehler(t: String) { if (t.isNotEmpty()) T(t, Modifier.padding(top = 10.dp), color = F.bad) }

/** «Fahrten übernehmen» (wie js/views/move.js und csvimport.js). src: via | trwl | csv oder "" */
@Composable
fun UmzugSeite(src: String, sh: JSONObject, band: Boolean) { val kern = LocalKern.current; val go = offnen(); val v = ansicht("umzug")
  LaunchedEffect(Unit) { kern.send("mvOpen", JSONObject().put("src", src)) }
  Seite("Fahrten übernehmen", sh, band, back = true) { if (v == null) { Platzhalter(); return@Seite }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      when (v.getString("phase")) {
        "start" -> { val s = v.getString("src"); Auswahl(v.liste("sources").map { it.getString("k") to it.getString("t") }, s) { kern.send("mvSrc", JSONObject().put("src", it)) }; when (s) { "trwl" -> VonTraewelling(v); "via" -> VonViaduct(v); else -> EigeneListe(v.getJSONObject("csv")) } }
        "load" -> Karte { Laeuft(v.getString("load")); Mu(if (v.getString("src") == "trwl") "Bei vielen Fahrten dauert das eine Minute." else "Damit die Fahrten auf der Karte erscheinen. Bei vielen Bahnhöfen dauert das eine Minute.", Modifier.padding(top = 13.dp)) }
        "preview" -> Vorschau(v.getJSONObject("preview"))
        "save" -> Karte { Laeuft(v.getString("save")) }
        else -> Fertig(v)
      }
      if (v.getString("src") == "trwl") Mu("Daten von Träwelling, abgefragt über deren öffentliche Schnittstelle.", Modifier.tap("traewelling.de öffnen") { go("https://traewelling.de") }, size = 12)
    } }
}

@Composable
private fun VonTraewelling(v: JSONObject) = Karte { val kern = LocalKern.current; val me = v.getString("me"); var user by rememberSaveable(me) { mutableStateOf(v.getString("user").ifEmpty { me }) }; var mehr by rememberSaveable { mutableStateOf(false) }; val los = { kern.send("mvRead", JSONObject().put("user", user)) }
  Titel("Deine Fahrten mitnehmen")
  T(buildAnnotatedString { if (me.isEmpty()) append("Gib deinen Benutzernamen bei Träwelling ein. Die App holt alle öffentlichen Fahrten mit Strecke, Linie, Verspätung und Notiz.") else { append("Verbunden als "); withStyle(SpanStyle(fontWeight = FontWeight(700))) { append("@$me") }; append(": Die App holt alle deine Fahrten, auch private, mit Strecke, Linie, Verspätung und Notiz.") }; append(" Nichts wird bei Träwelling geändert.") }, size = 13, color = F.mu)
  val gross = androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.1f; val holen = @Composable { m: Modifier -> Knopf("Fahrten holen", modifier = m, onClick = los) }
  Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Bottom) { Column(Modifier.weight(1f)) { Feld("Benutzername bei Träwelling", user, { user = it }, hint = "@benutzername", done = los, leise = true) }; if (!gross) holen(Modifier.width(156.dp)) }; if (gross) { Luft(8); holen(Modifier.fillMaxWidth()) }; Fehler(v.getString("err"))
  if (me.isEmpty()) { Luft(12); Klapp("Private Fahrten?", mehr) { mehr = !mehr }; if (mehr) { Mu("Fahrten, die bei Träwelling nur für Follower oder privat sind, sieht die App erst, wenn du dein Konto verbindest.", Modifier.padding(top = 12.dp, bottom = 13.dp)); Knopf("Mit Träwelling verbinden", "s", true) { kern.send("trwlConnect") } } } }

@Composable
private fun VonViaduct(v: JSONObject) = Karte { val kern = LocalKern.current; val wahl = datei { _, t -> kern.send("mvFile", JSONObject().put("text", t)) }
  Titel("Deine Fahrten mitnehmen"); listOf("Öffne Viaduct im Browser und geh zu deinen Fahrten.", "Über der Tabelle: als CSV herunterladen.", "Die Datei hier wählen.").forEachIndexed { i, t -> Punkt(t, 13, F.mu, "${i + 1}.") }; Luft(12)
  Mu("Züge, Tram, Metro, Bus und Schiff kommen mit Zeit, Linie, Betreiber, Verspätung, Klasse und Fahrzeugnummer. Die Strecke auf der Karte rechnet die App danach selbst. Hast du eine Fahrt schon, ergänzt die App nur, was fehlt."); Luft(10); Knopf("Viaduct-Datei wählen", onClick = wahl); Fehler(v.getString("err")) }

@Composable
private fun EigeneListe(c: JSONObject) = Karte { val kern = LocalKern.current; val busy = c.getString("busy"); val wahl = datei { n, t -> kern.send("csvFile", JSONObject().put("name", n).put("text", t)) }
  Titel("Eigene Liste mitnehmen"); Mu("Zum Beispiel aus Excel. Nötig sind Datum, Von und Nach. Die Spalten ordnest du danach zu. Importierte Fahrten sind zuerst nur für dich sichtbar."); Luft(10); Knopf("CSV-Datei wählen", enabled = busy.isEmpty(), onClick = wahl)
  c.getString("name").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(top = 8.dp)) }; c.getString("text").let { if (it.isNotEmpty()) T(it, Modifier.padding(top = 13.dp)) }
  if (c.getBoolean("via")) { T("Das ist eine Viaduct-Datei. Damit alles mitkommt, auch Verkehrsmittel und Zeiten, lade sie bei «Viaduct».", Modifier.padding(vertical = 13.dp)); Knopf("Zu Viaduct", "s", true) { kern.send("mvSrc", JSONObject().put("src", "via")) } }
  val cols = c.getJSONArray("cols"); val L = listOf("-1" to "– nicht importieren –") + List(cols.length()) { "$it" to cols.getString(it) }
  c.liste("fields").forEach { f -> Wahl(f.getString("t"), "${f.getInt("v")}", listOf(Gruppe("", L))) { kern.send("csvCol", JSONObject().put("k", f.getString("k")).put("v", it.toInt())) } }
  c.getString("n").let { if (it.isNotEmpty()) { Mu(it, Modifier.padding(vertical = 13.dp)); Knopf(busy.ifEmpty { "Importieren" }, enabled = busy.isEmpty()) { kern.send("csvGo") } } } }

@Composable
private fun Vorschau(p: JSONObject) = Karte { val kern = LocalKern.current; val zurueck = { kern.send("mvAgain") }
  p.optString("none").let { if (it.isNotEmpty()) { Titel("Nichts Neues"); Mu(it, Modifier.padding(bottom = 13.dp)); Knopf("Zurück", "s", onClick = zurueck); return@Karte } }
  Titel(p.getString("title")); Zahlen(p.liste("kpis"), bg = F.soft); Mu(p.getString("sub"), Modifier.padding(vertical = 13.dp))
  val mu = F.mu; Column(verticalArrangement = Arrangement.spacedBy(6.dp)) { p.liste("list").forEach { x -> T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(x.getString("t")) }; withStyle(SpanStyle(color = mu, fontSize = 13.sp)) { append(x.getString("m")) } }, lines = 1) }; p.getString("more").let { if (it.isNotEmpty()) Mu(it) } }; Luft(14)
  if (p.getString("check").isNotEmpty()) HakenMit(p.getString("check"), "", p.getBoolean("on"), 600) { kern.send("mvCheck", JSONObject().put("on", it)) }; Mu(p.getString("note")); Luft(10); Knopf(p.getString("go")) { kern.send("mvGo") }; Luft(8); Knopf("Abbrechen", "s", onClick = zurueck) }

@Composable
private fun Fertig(v: JSONObject) { val kern = LocalKern.current; val weg = LocalWeg.current; val weiter = { h: String -> kern.send("mvLeave"); weg.go(h) }
  Karte { Titel(if (v.getBoolean("neu")) "✓ Willkommen in Komposition" else "✓ Ergänzt"); T(v.getString("done")); if (v.getString("src") == "via" && v.getBoolean("neu")) Mu("Die Strecken rechnet die App jetzt im Hintergrund, solange sie offen ist.", Modifier.padding(top = 13.dp)); Luft(13); Knopf("Zu meinem Profil") { weiter("#/ich") }; Luft(8); Knopf("Jahresrückblick", "s") { weiter("#/rueckblick/${v.getInt("year")}") } }
  v.optJSONObject("clash")?.let { c -> var alle by rememberSaveable { mutableStateOf(false) }; val l = c.liste("list"); val mu = F.mu
    Karte { Titel(c.getString("title")); Mu("Hier stimmt vielleicht eine Zeit oder ein Zug nicht. Tippe auf eine Fahrt, um sie zu ändern.", Modifier.padding(bottom = 10.dp))
      (if (alle) l else l.take(5)).forEach { x -> Strich(); Column(Modifier.padding(vertical = 10.dp)) { Mu(x.getString("day")); x.liste("rides").forEach { r -> T(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight(700))) { append(r.getString("line")) }; append(" ${r.getString("route")} "); withStyle(SpanStyle(color = mu, fontSize = 13.sp)) { append(r.getString("time")) } }, Modifier.fillMaxWidth().tap { weg.go("#/fahrt/${r.getInt("id")}") }.padding(vertical = 6.dp), color = F.link) } } }
      if (l.size > 5 && !alle) Klapp("${l.size - 5} weitere", false) { alle = true } } } }

/** «Alle Fahrten zu Träwelling senden» (wie js/views/push.js) */
@Composable
fun SendenSeite(sh: JSONObject, band: Boolean) { val kern = LocalKern.current; val weg = LocalWeg.current; val v = ansicht("senden"); LaunchedEffect(Unit) { kern.send("psOpen") }; val los = { kern.send("psCheck") }; val zurueck = { kern.send("psBack") }
  Seite("Zu Träwelling senden", sh, band, back = true) { if (v == null) { Platzhalter(); return@Seite }
    if (!v.getBoolean("linked")) { Karte { T("Zuerst in den Einstellungen mit Träwelling verbinden.", Modifier.padding(bottom = 13.dp)); Knopf("Zu den Einstellungen") { weg.back(); weg.go("#/einstellungen") } }; return@Seite }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { when (v.getString("phase")) {
      "check" -> Karte { Laeuft("Gleiche mit Träwelling ab … ${v.getInt("n")} Fahrten dort") }
      "err" -> Karte { T("Träwelling ist gerade nicht erreichbar. Versuch es später nochmals.", Modifier.padding(bottom = 13.dp), color = F.bad); Knopf("Zurück", "s", onClick = zurueck) }
      "preview" -> { val p = v.getJSONObject("preview")
        p.optJSONObject("bad")?.let { b -> Karte { Titel(b.getString("title")); Mu("Träwelling nimmt diese nicht an. Korrigiere die Zeit in der Fahrt, dann nochmals abgleichen."); b.liste("list").forEach { x -> Mu("• " + x.getString("t"), Modifier.fillMaxWidth().tap { weg.go("#/fahrt/${x.getInt("id")}") }.padding(top = 10.dp)) } } }
        Karte { Titel(p.getString("title")); Mu(p.getString("sub"), Modifier.padding(bottom = 13.dp)); if (p.getInt("n") == 0) Knopf("Fertig", "s") { weg.back() } else { val l = p.getJSONArray("notes"); for (i in 0 until l.length()) Punkt(l.getString(i), 13, F.mu); Luft(10); Knopf(p.getString("go")) { kern.send("psGo") }; Luft(8); Knopf("Abbrechen", "s", onClick = zurueck) } } }
      "run", "done" -> { val r = v.getJSONObject("result"); val end = r.getBoolean("end"); var alle by rememberSaveable { mutableStateOf(false) }
        Karte { if (end) Titel(r.getString("title")) else Laeuft(r.getString("title"), 17, 650); Balken(r.getInt("done").toDouble() / maxOf(1, r.getInt("all")), 8.dp, F.soft, modifier = Modifier.padding(vertical = 6.dp)); T(r.getString("prog"), Modifier.padding(vertical = 10.dp)); Zahlen(r.liste("kpis"), bg = F.soft)
          r.getString("there").let { if (it.isNotEmpty()) Mu(it, Modifier.padding(top = 13.dp)) }; val e = r.getJSONArray("errs"); if (e.length() > 0) { Klapp("${r.getInt("fail")} nicht geklappt", alle) { alle = !alle }; if (alle) for (i in 0 until e.length()) Punkt(e.getString(i), 13, F.mu) }; Luft(13)
          if (!end) Knopf("Anhalten", "s") { kern.send("psStop") } else { Knopf("Fertig") { weg.back() }; if (r.getBoolean("again")) { Luft(8); Knopf("Nochmals abgleichen", "s", onClick = los) } } } }
      else -> Karte { Titel("Alle Fahrten zu Träwelling"); Mu("Die App schaut, welche deiner Fahrten bei Träwelling fehlen, und zeigt sie dir zuerst. Gesendet wird erst, wenn du bestätigst."); Luft(10); Knopf("Abgleichen", onClick = los) }
    } } } }
