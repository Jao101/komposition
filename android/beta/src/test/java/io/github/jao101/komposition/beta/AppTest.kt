package io.github.jao101.komposition.beta

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Die ganze App (echte Oberfläche, echter Kern in QuickJS) mit nachgebildeter Datenbank. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi", application = Application::class)
class AppTest {
  @get:Rule val c = createAndroidComposeRule<ComponentActivity>()
  private val ctx = ApplicationProvider.getApplicationContext<Context>()
  private val s = Server(); private lateinit var kern: Kern; private var k: Kern? = null
  private val bilder = System.getProperty("bilder").orEmpty()

  @Before fun prep() { Settings.Global.putFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f) }
  @After fun end() { k?.close() }

  /** Position für den Kern: Rapperswil, oder code = Fehler */
  private var code = 0; private var fahrend = false; private val ort = object : Ort { override fun start(id: Int, watch: Boolean, timeout: Long, maxAge: Long, answer: (JSONObject) -> Unit) { if (code > 0) answer(JSONObject().put("code", code)) else if (!watch || fahrend) answer(JSONObject("""{"coords":{"latitude":47.2249,"longitude":8.8167,"accuracy":10,"speed":${if (fahrend) "12" else "null"}}}""").put("timestamp", System.currentTimeMillis())) }; override fun stop(id: Int) {} }
  private fun start(login: Boolean = true, dark: Boolean = false, at: String = "#/") {
    if (login) ctx.getSharedPreferences("speicher", 0).edit().putString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s.session.toString()).commit()
    kern = Kern(ctx, s.client(), ort); k = kern; c.setContent { Rahmen(dark) { App(kern, null, Kacheln(s.client()), at) } }
  }
  private fun see(t: String, sub: Boolean = true) = c.waitUntilAtLeastOneExists(hasText(t, substring = sub), 8_000)
  private fun tap(t: String) { c.onAllNodes(hasText(t) and hasClickAction() or (hasClickAction() and hasAnyDescendant(hasText(t)))).onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); c.waitForIdle() }
  private fun shot(name: String) { if (bilder.isEmpty()) return; c.waitForIdle(); File(bilder).mkdirs(); File(bilder, "$name.png").outputStream().use { val v = c.activity.window.decorView; val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); c.runOnUiThread { v.draw(android.graphics.Canvas(b)) }; b.compress(Bitmap.CompressFormat.PNG, 100, it) } }
  private fun view(n: String, a: String = "{}") = runBlocking { kern.view(n, JSONObject(a)) }

  @Test fun feed() { s.fill(); if (bilder.isNotEmpty()) { File(bilder).mkdirs(); File(bilder, "daten.json").writeText(s.daten().toString()) }
    start(); see("Deine Fahrt läuft"); see("Gerade unterwegs · 1"); see("Oberdeck!"); shot("feed-hell")
    c.onNodeWithText("Mehr laden").performScrollTo(); shot("feed-unten")
    tap("Mehr laden"); c.waitUntil(8_000) { c.onAllNodesWithText("Mehr laden").fetchSemanticsNodes().isEmpty() }
    tap("Nur meine"); c.waitUntil(8_000) { c.onAllNodesWithText("Oberdeck!").fetchSemanticsNodes().isEmpty() } }
  @Test fun feedDunkel() { s.fill(); start(dark = true); see("Deine Fahrt läuft"); see("Oberdeck!"); shot("feed-dunkel") }
  @Test fun like() { s.fill(false); start(); see("Oberdeck!")
    c.onAllNodesWithContentDescription("Gefällt mir, 1").onFirst().performScrollTo().performClick()
    c.waitUntilAtLeastOneExists(hasContentDescription("Gefällt mir, 2"), 8_000); c.waitUntil(8_000) { s.log.any { it.startsWith("POST /rest/v1/likes") && it.contains("\"trip_id\":3") } }
    c.onNodeWithContentDescription("Gefällt mir, 2").performClick(); c.waitUntil(8_000) { s.log.any { it.startsWith("DELETE /rest/v1/likes") && it.contains("trip_id=eq.3") } } }
  @Test fun rangliste() { s.fill(); start(); see("Oberdeck!"); tap("Rangliste"); see("30 Tage"); see("1."); shot("rang") }
  @Test fun menuUndKommtNoch() { s.fill(); start(); see("Oberdeck!"); tap("Karte"); see("Kommt noch"); see("Meilen"); shot("karte"); tap("Ich"); see("Angemeldet als"); shot("ich")
    c.onNodeWithContentDescription("Live: deine Fahrt läuft").performClick(); see("Etappe 4"); c.onNodeWithContentDescription("Zurück").performClick(); see("Angemeldet als") }
  @Test fun abmelden() { s.fill(false); start(); see("Oberdeck!"); tap("Ich"); see("Angemeldet als"); tap("Abmelden"); see("In der Beta abmelden?"); tap("Ja, abmelden"); see("Jede Fahrt festhalten.")
    assertTrue(s.log.any { it.startsWith("POST /auth/v1/logout scope=local") }) }
  @Test fun anmelden() { s.fill(false); start(login = false); see("Jede Fahrt festhalten."); shot("start-hell")
    c.onNodeWithContentDescription("E-Mail").performScrollTo().performTextInput("test@example.invalid"); c.onNodeWithContentDescription("Passwort").performTextInput("falsch-falsch"); shot("login")
    c.onNodeWithContentDescription("Passwort").performImeAction(); see("stimmt nicht")
    c.onNodeWithContentDescription("Passwort").performTextReplacement(s.password); c.onNodeWithContentDescription("Passwort").performImeAction(); see("Oberdeck!") }
  @Test fun ohneNetz() { s.fill(false); start(); see("Oberdeck!"); Thread.sleep(500); kern.close(); s.down = true
    val zwei = Kern(ctx, s.client()); try { runBlocking { var j = JSONObject(); repeat(100) { j = JSONObject(zwei.view("shell")); if (j.getString("screen") == "app") return@repeat; Thread.sleep(50) }; assertEquals("app", j.getString("screen")); assertTrue(JSONObject(zwei.view("feed")).getJSONArray("cards").length() > 3) } } finally { k = zwei } }
  @Test fun einladung() { s.fill(false); s.member = false; start(); see("Noch nicht freigeschaltet"); c.onNodeWithContentDescription("Einladungslink").performTextInput("https://jao101.github.io/komposition/?einladung=abc123"); tap("Weiter"); see("Dein Vorname"); shot("beitreten")
    c.onNodeWithContentDescription("Dein Vorname (für Feed und Rangliste)").performTextInput("Dilan"); tap("Beitreten"); see("Oberdeck!"); assertTrue(s.log.any { it.contains("redeem_invite") && it.contains("abc123") }) }
  @Test fun netz() { s.fill(false); start(); see("Oberdeck!"); tap("Rangliste"); see("Schweiz"); tap("Schweiz"); see("Noch keine öffentlichen Zugfahrten") }

  private fun gone(t: String) = c.waitUntil(8_000) { c.onAllNodesWithText(t, substring = true).fetchSemanticsNodes().isEmpty() }
  private fun type(label: String, t: String) = c.onNodeWithContentDescription(label).performTextReplacement(t)
  private fun wahl(label: String, option: String) { c.onNodeWithContentDescription("$label: ", substring = true).performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); see(option); shot("wahl-$label"); c.onAllNodes(hasText(option, substring = true) or (hasClickAction() and hasAnyDescendant(hasText(option, substring = true)))).filter(hasClickAction()).onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); c.waitForIdle() }
  private fun logged(vararg t: String) = c.waitUntil(8_000) { s.log.any { l -> t.all { it in l } } }

  @Test fun fahrt() { s.fill(); start(at = "#/fahrt/6"); see("Zusammen unterwegs"); see("Rapperswil → Zürich HB"); see("+3' Verspätung"); see("Halte · 3"); see("Voll heute"); see("Feierabend"); see("Ticket kontrolliert"); see("Anschluss von"); Thread.sleep(700); shot("fahrt-hell")
    c.onNodeWithText("Halte · 3").performScrollTo(); shot("fahrt-mitte"); c.onNodeWithText("Fahrt löschen").performScrollTo(); shot("fahrt-unten")
    assertTrue(s.hosts.contains("tile.openstreetmap.org")) }
  @Test fun fahrtDunkel() { s.fill(); start(dark = true, at = "#/fahrt/6"); see("Voll heute"); Thread.sleep(700); shot("fahrt-dunkel") }
  @Test fun fahrtFremd() { s.fill(); start(at = "#/fahrt/3"); see("Oberdeck!"); see("Schön"); c.onNodeWithText("Bearbeiten").assertDoesNotExist(); c.onNodeWithText("Fahrt löschen").assertDoesNotExist(); c.onNodeWithText("Billett").assertDoesNotExist() }
  @Test fun fahrtFehlt() { s.fill(); start(at = "#/fahrt/999"); see("gibt es nicht oder sie ist privat") }
  @Test fun kommentar() { s.fill(); start(at = "#/fahrt/6"); see("Voll heute"); type("Kommentar schreiben", "Bis morgen"); tap("Senden"); logged("POST /rest/v1/comments", "Bis morgen"); see("Bis morgen")
    c.onAllNodesWithContentDescription("Kommentar löschen").onFirst().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); see("endgültig gelöscht"); shot("frage"); tap("Löschen"); logged("DELETE /rest/v1/comments"); gone("endgültig gelöscht") }
  @Test fun loeschen() { s.fill(); start(at = "#/fahrt/6"); see("Fahrt löschen"); tap("Fahrt löschen"); see("wird endgültig gelöscht"); tap("Abbrechen"); gone("wird endgültig"); assertTrue(s.log.none { it.startsWith("DELETE") })
    tap("Fahrt löschen"); see("wird endgültig gelöscht"); tap("Löschen"); logged("DELETE /rest/v1/trips", "id=eq.6"); see("Rangliste") ; gone("Mit Mia") }
  @Test fun bearbeiten() { s.fill(); start(at = "#/fahrt/6"); see("Mit Mia"); tap("Bearbeiten"); see("Fahrt bearbeiten"); see("Baureihe"); shot("bearbeiten")
    type("Notiz", "Mit Mia und Tim"); type("Verspätung (Min.)", "7"); type("Wagen", "5"); type("Preis CHF (nur du)", "4,50")
    c.onNodeWithContentDescription("Schliessen").performClick(); see("Änderungen verwerfen?"); tap("Abbrechen"); gone("Änderungen verwerfen?")
    tap("Nur für mich sichtbar"); tap("Speichern"); logged("PATCH /rest/v1/trips", "Mit Mia und Tim"); see("Gespeichert"); gone("Fahrt bearbeiten"); see("+7' Verspätung"); see("privat")
    val t = s.find(6)!!; assertEquals("5", t.getJSONObject("details").getString("wagon")); assertTrue(t.getBoolean("is_private")); assertEquals("Rapperswil", t.getString("from_station")); assertEquals(4.5, s.prices.getJSONObject(0).getDouble("price"), 0.0) }
  @Test fun kuerzer() { s.fill(); start(at = "#/fahrt/6"); see("Mit Mia"); tap("Bearbeiten"); see("Baureihe"); type("Nach", "Mei"); see("Meilen"); tap("Meilen"); tap("Speichern"); logged("PATCH /rest/v1/trips", "\"to_station\":\"Meilen\""); see("Rapperswil → Meilen"); assertEquals(2, s.find(6)!!.getJSONArray("stops").length()) }
  @Test fun fahrzeug() { s.fill(); start(at = "#/fahrt/6"); see("Mit Mia"); tap("Bearbeiten"); see("Baureihe"); wahl("Aus Liste wählen", "DTZ"); see("042"); shot("bearbeiten-fz"); tap("042"); c.waitUntil(8_000) { c.onAllNodes(hasSetTextAction() and hasText("514 041, 514 042")).fetchSemanticsNodes().isNotEmpty() }; tap("Speichern"); logged("PATCH /rest/v1/trips", "514 042") }
  @Test fun billettAendern() { s.fill(); start(at = "#/fahrt/6"); see("Ändern"); tap("Ändern"); see("Selbst bezahlt"); shot("billett"); c.onNodeWithContentDescription("Billett: Wie meine Abos", substring = true).assertExists(); wahl("Billett", "Anderes …"); see("Name des Billetts"); type("Name des Billetts", "Testbillett"); type("Selbst bezahlt, CHF (freiwillig)", "12"); tap("Speichern"); logged("set_trip_tickets", "Testbillett"); logged("POST /rest/v1/trip_prices", "12"); see("Testbillett") }
  @Test fun teilenBild() { s.fill(); start(); see("Oberdeck!"); val d = runBlocking { kern.call("share", JSONObject().put("id", 6)) }; assertTrue(d.getString("share").contains("Rapperswil")); val b = fahrtBild(ctx, d); assertEquals(1350, b.height); if (bilder.isNotEmpty()) File(bilder, "teilen.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
  }

  // ---- Einchecken ----
  private val halte = arrayOf("Jona", "Meilen", "Zürich HB", "Winterthur")
  private fun tafel(dark: Boolean = false, at: String = "#/checkin", live: Boolean = false) { s.fill(live); if (bilder.isNotEmpty()) { File(bilder).mkdirs(); File(bilder, "daten-ck.json").writeText(s.daten().toString()) }; start(dark = dark, at = at); see("Winterthur") }
  private fun post() = JSONObject(s.log.last { it.startsWith("POST /rest/v1/trips ") }.let { it.substring(it.indexOf('{')).trimEnd(']') })
  @Test fun einchecken() { tafel(); see("In deiner Nähe"); see("fällt aus"); see("1 eben abgefahren"); see("Einsiedeln"); shot("ck-tafel"); tap("Winterthur"); see("Wo steigst du aus?"); see("Wagenreihung"); see("Velo: Sektor C–D"); shot("ck-ausstieg")
    tap("Meilen"); see("Nur für mich sichtbar"); see("In welchem Wagen sitzt du?"); shot("ck-bestaetigen"); c.onNodeWithContentDescription("Sektor C,D", substring = true).performScrollTo().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); see("2. Fahrzeug · 2. Klasse · Sektor C–D")
    c.onNodeWithText("Mehr Angaben (optional)").performScrollTo(); shot("ck-unten"); tap("Mehr Angaben (optional)"); see("Preis CHF"); type("Notiz", "Oberdeck"); tap("Nur für mich sichtbar"); c.waitUntil(8_000) { JSONObject(view("checkin")).getBoolean("priv") }; tap("Einchecken"); logged("POST /rest/v1/trips", "Oberdeck"); see("Kommentare")
    val t = post(); assertEquals("Rapperswil SG", t.getString("from_station")); assertEquals("Meilen", t.getString("to_station")); assertTrue(t.getBoolean("is_private")); assertEquals(2, t.getJSONObject("details").getInt("wpos")); assertEquals("2. Klasse", t.getJSONObject("details").getString("class")); assertEquals(3, t.getJSONArray("stops").length()) }
  @Test fun eincheckenDunkel() { tafel(dark = true); see("Einsiedeln"); shot("ck-tafel-dunkel"); tap("Winterthur"); see("Velo: Sektor C–D"); shot("ck-ausstieg-dunkel"); tap("Zürich HB"); see("In welchem Wagen sitzt du?"); shot("ck-bestaetigen-dunkel") }
  @Test fun eincheckenZurueck() { tafel(); tap("Winterthur"); see("Wo steigst du aus?"); type("Halt suchen", "mei"); gone("Zürich HB"); type("Halt suchen", ""); tap("Meilen"); see("Nur für mich sichtbar"); c.runOnUiThread { c.activity.onBackPressedDispatcher.onBackPressed() }; see("Wo steigst du aus?"); tap("1. Abfahrt"); see("In deiner Nähe"); c.runOnUiThread { c.activity.onBackPressedDispatcher.onBackPressed() }; see("Oberdeck!") }
  @Test fun ohneStandort() { code = 1; s.fill(false); start(at = "#/checkin"); see("Standort nicht verfügbar"); see("Einstellungen"); shot("ck-start"); type("Bahnhof suchen", "RW"); see("Rapperswil SG"); tap("Rapperswil SG"); see("Winterthur"); tap("Ändern"); see("Reise planen"); see("Meine Strecken") }
  @Test fun strecke() { tafel(); tap("Ändern"); see("Meine Strecken"); shot("ck-start-ok"); tap("Andere Fahrt erfassen"); see("Nach (optional)"); c.onNodeWithText("Fahrt von Hand erfassen").performScrollTo(); shot("ck-nachtragen") }
  @Test fun vonHand() { code = 2; s.fill(false); start(at = "#/checkin"); see("Standort nicht verfügbar"); tap("Andere Fahrt erfassen"); tap("Fahrt von Hand erfassen"); see("Von Hand erfasste Fahrten geben keine Punkte."); shot("ck-hand"); type("Von", "Jona"); type("Nach", "Uster"); type("Betreiber", "VZO"); type("Zug- oder Liniennummer", "991"); tap("Speichern"); logged("POST /rest/v1/trips", "991"); val t = post(); assertEquals("VZO", t.getString("operator")); assertTrue(t.isNull("dep")); see("Kommentare") }
  @Test fun ohneNetzVorgemerkt() { tafel(); tap("Winterthur"); see("Velo: Sektor C–D"); tap("Meilen"); see("Nur für mich sichtbar"); s.down = true; tap("Einchecken"); see("1 Check-in wartet auf Netz"); see("Oberdeck!"); s.down = false; kern.online(false); kern.online(true); logged("POST /rest/v1/trips", "Meilen"); gone("wartet auf Netz") }
  @Test fun billettErfassen() { tafel(); runBlocking { kern.call("passSave", JSONObject("""{"f":{"name":"Testpass","price":"40","currency":"CHF","area":"all","from":"2020-01-01","to":"2099-01-01","class":"2. Klasse","days":""}}""")) }; tap("Winterthur"); see("Wo steigst du aus?"); tap("Meilen"); see("Testpass"); tap("Neues Billett erfassen"); see("Gültig von"); shot("ck-billett"); type("Name", "Tageskarte"); type("Preis", "50"); tap("Speichern"); logged("POST /rest/v1/passes", "Tageskarte"); gone("Gültig von"); tap("Einchecken"); logged("POST /rest/v1/trips", "Tageskarte") }
  @Test fun fahrtErkennen() { fahrend = true; tafel(); see("Du fährst wohl mit"); shot("ck-erkennen"); tap("Rapperswil SG → Rüti ZH"); see("Wo bist du eingestiegen?"); see("Schmerikon"); shot("ck-einstieg"); c.onAllNodes(hasText("Rapperswil SG") and hasClickAction()).onFirst().performClick(); see("Wo steigst du aus?"); see("Rüti ZH") }
  @Test fun fahrtNichtErkannt() { s.fill(false); start(at = "#/checkin"); see("Winterthur"); fahrend = true; s.leer = true; tap("Fahrt erkennen"); see("Keine Fahrt erkannt"); c.onNodeWithContentDescription("Schliessen").performClick(); gone("Keine Fahrt erkannt") }
}
