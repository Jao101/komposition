package io.github.jao101.komposition

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlinx.coroutines.launch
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
  // StandardTestDispatcher: Rückmeldungen vom Thread des Kerns warten auf den Haupt-Thread. Die Vorgabe (Unconfined) zeichnete manchmal gleich auf dem Kern-Thread weiter und stürzte ab.
  @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class) @get:Rule val c = createAndroidComposeRule<ComponentActivity>(kotlinx.coroutines.test.StandardTestDispatcher())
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
  /** Wie die Funktion von Compose, stellt aber nach jedem Schritt die Uhr weiter: Die eingebaute fragt mit StandardTestDispatcher endlos nach, ohne dass die Animation läuft. Unten bleibt Platz für die Leiste. */
  private fun androidx.compose.ui.test.SemanticsNodeInteraction.performScrollTo(): androidx.compose.ui.test.SemanticsNodeInteraction { val roll = androidx.compose.ui.semantics.SemanticsActions.ScrollBy; var vor: Any? = null
    repeat(40) { c.waitForIdle(); val n = fetchSemanticsNode(); val a = n.positionInRoot; val e = Offset(a.x + n.size.width, a.y + n.size.height); if (a == vor) return this; vor = a
      fun weg(von: Float, bis: Float, min: Float, max: Float) = if (von < min) von - min else if (bis > max) minOf(bis - max, von - min) else 0f
      var p = n.parent; var dran = false; while (p != null && !dran) { if (roll in p.config) { val b = p.boundsInRoot; val x = weg(a.x, e.x, b.left, b.right); val y = weg(a.y, e.y, b.top, if (b.height > 700) b.bottom - 240 else b.bottom); if (x != 0f || y != 0f) { val f = p.config[roll].action!!; c.runOnUiThread { f(x, y) }; c.mainClock.advanceTimeBy(700); dran = true } }; p = p.parent }
      if (!dran) return this }
    return this }
  private fun see(t: String, sub: Boolean = true) = c.waitUntilAtLeastOneExists(hasText(t, substring = sub), 8_000)
  private fun tap(t: String) { val m = hasText(t) and hasClickAction() or (hasClickAction() and hasAnyDescendant(hasText(t))); c.waitUntilAtLeastOneExists(m, 8_000); c.onAllNodes(m).onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); c.waitForIdle() }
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
  @Test fun menuUndEinstellungen() { s.fill(); start(); see("Oberdeck!"); tap("Ich"); see("Profil bearbeiten"); c.onNodeWithContentDescription("Einstellungen").performClick(); see("Angemeldet als")
    c.onNodeWithContentDescription("Live: deine Fahrt läuft").performClick(); see("Nächster Halt"); c.onNodeWithContentDescription("Zurück").performClick(); see("Angemeldet als") }
  @Test fun abmelden() { s.fill(false); start(at = "#/einstellungen"); see("Angemeldet als"); tap("Abmelden"); see("bleibst du angemeldet."); tap("Abmelden"); see("Jede Fahrt festhalten.")
    assertTrue(s.log.any { it.startsWith("POST /auth/v1/logout scope=local") }) }
  @Test fun anmelden() { s.fill(false); start(login = false); see("Jede Fahrt festhalten."); shot("start-hell")
    c.onNodeWithContentDescription("E-Mail").performScrollTo().performTextInput("test@example.invalid"); c.onNodeWithContentDescription("Passwort").performTextInput("falsch-falsch"); shot("login")
    c.onNodeWithContentDescription("Passwort").performImeAction(); see("stimmt nicht")
    c.onNodeWithContentDescription("Passwort").performTextReplacement(s.password); c.onNodeWithContentDescription("Passwort").performImeAction(); see("Oberdeck!") }
  @Test fun ohneNetz() { s.fill(false); start(); see("Oberdeck!"); Thread.sleep(500); kern.close(); s.down = true
    val zwei = Kern(ctx, s.client()); try { runBlocking { var j = JSONObject(); repeat(100) { j = JSONObject(zwei.view("shell")); if (j.getString("screen") == "app") return@repeat; Thread.sleep(50) }; assertEquals("app", j.getString("screen")); assertTrue(JSONObject(zwei.view("feed")).getJSONArray("cards").length() > 3) } } finally { k = zwei } }
  /** Kaltstart im Funkloch: Bio und Folgen sind noch da, Störungen und Anschlüsse sagen, was los ist */
  @Test fun funklochKaltstart() { s.ich(); start(); see("Oberdeck!"); Thread.sleep(800); kern.close(); s.down = true; kern = Kern(ctx, s.client(), ort); k = kern
    fun warte(n: String, a: String, t: String) { var x = ""; repeat(160) { x = view(n, a).toString(); if (x.contains(t)) return; Thread.sleep(50) }; throw AssertionError("$t fehlt in $n: ${x.take(600)}") }
    warte("shell", "{}", "\"screen\":\"app\""); warte("ich", "{}", "Fährt gerne S7"); kern.send("sxOpen"); warte("stoerungen", "{}", "Störungen konnten nicht geladen werden") }
  /** Check-in ohne Netz: Fahrt gleich im Feed und in der Live-Ansicht, nach dem Senden die echte */
  @Test fun funklochFahrt() { s.fill(false); s.reise(); start(at = "#/reise/einchecken/300/0"); see("Nur für mich sichtbar"); s.down = true; tap("Einchecken"); see("Fahrt-Details")
    val f = JSONObject(view("feed")).getJSONArray("cards"); val x = (0 until f.length()).map { f.getJSONObject(it) }.first { it.getBoolean("wait") }; val id = x.getInt("id"); assertTrue("$id", id >= 2_000_000_000)
    see("Fahrt-Details"); shot("wartet-live"); tap("Fahrt-Details ›"); see("Wird gesendet, sobald du wieder Netz hast"); see("Check-in verwerfen"); shot("wartet-fahrt")
    tap("Bearbeiten"); see("Fahrt bearbeiten"); type("Notiz", "Im Tunnel"); type("Wagen", "3"); tap("Speichern"); see("Im Tunnel"); shot("wartet-bearbeitet"); assertFalse(s.log.any { it.startsWith("PATCH /rest/v1/trips") })
    s.down = false; kern.online(false); kern.online(true); gone("Wird gesendet, sobald"); see("Fahrt löschen"); assertFalse(view("feed").contains("\"wait\":true")); assertTrue(s.log.any { it.startsWith("POST /rest/v1/trips") && "Im Tunnel" in it }) }
  /** Reise im Funkloch eingecheckt: Der Abschnitt ist gleich abgehakt und kommt später mit der Fahrt ins Konto */
  @Test fun funklochReise() { s.fill(false); s.reise(); start(at = "#/reise/einchecken/300/0"); see("Nur für mich sichtbar"); s.down = true; tap("Einchecken"); see("Fahrt-Details"); assertTrue(view("shell").contains("\"pending\":1")); assertFalse(s.log.any { it.startsWith("PATCH /rest/v1/plans") })
    s.down = false; kern.online(false); kern.online(true); logged("PATCH /rest/v1/plans", "trip"); gone("wartet auf Netz"); assertTrue(s.plans.getJSONObject(0).getJSONArray("legs").getJSONObject(0).getInt("trip") > 0) }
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
  /** Zug fuhr vor der Fahrplanzeit ab */
  @Test fun zuFrueh() { s.fill(); start(at = "#/fahrt/6"); see("Mit Mia"); tap("Bearbeiten"); see("Baureihe"); rolle("Zu früh abgefahren (Min.)"); shot("bearbeiten-frueh"); type("Zu früh abgefahren (Min.)", "2"); tap("Speichern"); logged("PATCH /rest/v1/trips", "\"early\":2"); see("2 Min. zu früh ("); shot("fahrt-frueh") }
  @Test fun zuFruehImFeed() { s.fill(false); s.find(2)!!.put("details", JSONObject().put("early", 2)); s.find(6)!!.put("details", JSONObject().put("early", 3)); start(); see("Oberdeck!"); see("−2'"); shot("feed-frueh")
    val l = JSONObject(view("feed")).getJSONArray("cards").toString(); assertTrue("gemeinsame Karte: $l", l.contains("\"early\":3")) }
  @Test fun kuerzer() { s.fill(); start(at = "#/fahrt/6"); see("Mit Mia"); tap("Bearbeiten"); see("Baureihe"); type("Nach", "Mei"); see("Meilen"); tap("Meilen"); tap("Speichern"); logged("PATCH /rest/v1/trips", "\"to_station\":\"Meilen\""); see("Rapperswil → Meilen"); assertEquals(2, s.find(6)!!.getJSONArray("stops").length()) }
  @Test fun fahrzeug() { s.fill(); start(at = "#/fahrt/6"); see("Mit Mia"); tap("Bearbeiten"); see("Baureihe"); wahl("Aus Liste wählen", "DTZ"); see("042"); shot("bearbeiten-fz"); tap("042"); c.waitUntil(8_000) { c.onAllNodes(hasSetTextAction() and hasText("514 041, 514 042")).fetchSemanticsNodes().isNotEmpty() }; tap("Speichern"); logged("PATCH /rest/v1/trips", "514 042") }
  @Test fun billettAendern() { s.fill(); start(at = "#/fahrt/6"); see("Ändern"); tap("Ändern"); see("Selbst bezahlt"); shot("billett"); c.onNodeWithContentDescription("Billett: Wie meine Abos", substring = true).assertExists(); wahl("Billett", "Anderes …"); see("Name des Billetts"); type("Name des Billetts", "Testbillett"); type("Selbst bezahlt, CHF (freiwillig)", "12"); tap("Speichern"); logged("set_trip_tickets", "Testbillett"); logged("POST /rest/v1/trip_prices", "12"); see("Testbillett") }
  @Test fun teilenBild() { s.fill(); start(); see("Oberdeck!"); val d = runBlocking { kern.call("share", JSONObject().put("id", 6)) }; assertTrue(d.getString("share").contains("Rapperswil")); val b = fahrtBild(ctx, d); assertEquals(1350, b.height); if (bilder.isNotEmpty()) File(bilder, "teilen.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
  }

  // ---- Einchecken ----
  private val halte = arrayOf("Jona", "Meilen", "Zürich HB", "Winterthur")
  private fun tafel(dark: Boolean = false, at: String = "#/checkin", live: Boolean = false) { s.fill(live); if (bilder.isNotEmpty()) { File(bilder).mkdirs(); File(bilder, "daten-ck.json").writeText(s.daten().toString()) }; start(dark = dark, at = at); see("Winterthur") }
  private fun post() = JSONObject(s.log.last { it.startsWith("POST /rest/v1/trips ") }.let { it.substring(it.indexOf('{')).trimEnd(']') })
  @Test fun wagenreihungModul() { s.formation = org.json.JSONObject(java.io.File(System.getProperty("user.dir")!!).let { d -> generateSequence(d) { it.parentFile }.first { java.io.File(it, "tests/fixtures/fz-ic8-829.json").exists() } }.let { java.io.File(it, "tests/fixtures/fz-ic8-829.json").readText() }.replace("\"Brig\"", "\"Rapperswil SG\"").replace("8501609", "8503110"))
    tafel(); tap("Winterthur"); see("Wagenreihung"); see("Modul"); see("Modul: Wagen 18–20, Sektor A"); see("Deklassiert: Wagen 18, Sektor A"); shot("ck-modul") }
  @Test fun einchecken() { tafel(); see("In deiner Nähe"); see("fällt aus"); see("1 eben abgefahren"); see("Einsiedeln"); shot("ck-tafel"); tap("Winterthur"); see("Wo steigst du aus?"); see("Wagenreihung"); see("Velo: Sektor C–D"); shot("ck-ausstieg")
    tap("Meilen"); see("Nur für mich sichtbar"); see("In welchem Wagen sitzt du?"); shot("ck-bestaetigen"); c.onNodeWithContentDescription("Sektor C,D", substring = true).performScrollTo().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); see("2. Fahrzeug · 2. Klasse · Sektor C–D")
    c.onNodeWithText("Mehr Angaben (optional)").performScrollTo(); shot("ck-unten"); tap("Mehr Angaben (optional)"); see("Preis CHF"); type("Notiz", "Oberdeck"); tap("Nur für mich sichtbar"); c.waitUntil(8_000) { JSONObject(view("checkin")).getBoolean("priv") }; tap("Einchecken"); logged("POST /rest/v1/trips", "Oberdeck"); see("Abfahrt ab"); see("Fahrt-Details")
    val t = post(); assertEquals("Rapperswil SG", t.getString("from_station")); assertEquals("Meilen", t.getString("to_station")); assertTrue(t.getBoolean("is_private")); assertEquals(2, t.getJSONObject("details").getInt("wpos")); assertEquals("2. Klasse", t.getJSONObject("details").getString("class")); assertEquals(3, t.getJSONArray("stops").length()) }
  @Test fun eincheckenDunkel() { tafel(dark = true); see("Einsiedeln"); shot("ck-tafel-dunkel"); tap("Winterthur"); see("Velo: Sektor C–D"); shot("ck-ausstieg-dunkel"); tap("Zürich HB"); see("In welchem Wagen sitzt du?"); shot("ck-bestaetigen-dunkel") }
  @Test fun eincheckenZurueck() { tafel(); tap("Winterthur"); see("Wo steigst du aus?"); type("Halt suchen", "mei"); gone("Zürich HB"); type("Halt suchen", ""); tap("Meilen"); see("Nur für mich sichtbar"); c.runOnUiThread { c.activity.onBackPressedDispatcher.onBackPressed() }; see("Wo steigst du aus?"); tap("1. Abfahrt"); see("In deiner Nähe"); c.runOnUiThread { c.activity.onBackPressedDispatcher.onBackPressed() }; see("Oberdeck!") }
  @Test fun ohneStandort() { code = 1; s.fill(false); start(at = "#/checkin"); see("Standort nicht verfügbar"); see("Einstellungen"); shot("ck-start"); type("Bahnhof suchen", "RW"); see("Rapperswil SG"); tap("Rapperswil SG"); see("Winterthur"); tap("Ändern"); see("Reise planen"); see("Meine Strecken") }
  @Test fun strecke() { tafel(); tap("Ändern"); see("Meine Strecken"); shot("ck-start-ok"); tap("Andere Fahrt erfassen"); see("Nach (optional)"); c.onNodeWithText("Fahrt von Hand erfassen").performScrollTo(); shot("ck-nachtragen") }
  @Test fun vonHand() { code = 2; s.fill(false); start(at = "#/checkin"); see("Standort nicht verfügbar"); tap("Andere Fahrt erfassen"); tap("Fahrt von Hand erfassen"); see("Von Hand erfasste Fahrten geben keine Punkte."); shot("ck-hand"); type("Von", "Jona"); type("Nach", "Uster"); type("Betreiber", "VZO"); type("Zug- oder Liniennummer", "991"); tap("Speichern"); logged("POST /rest/v1/trips", "991"); val t = post(); assertEquals("VZO", t.getString("operator")); assertTrue(t.isNull("dep")); see("Kommentare") }
  @Test fun ohneNetzVorgemerkt() { tafel(); tap("Winterthur"); see("Velo: Sektor C–D"); tap("Meilen"); see("Nur für mich sichtbar"); s.down = true; tap("Einchecken"); see("Fahrt-Details"); assertTrue(view("shell").contains("\"pending\":1")); assertTrue(view("feed").contains("\"wait\":true")); s.down = false; kern.online(false); kern.online(true); logged("POST /rest/v1/trips", "Meilen"); c.waitUntil(8_000) { view("shell").contains("\"pending\":0") && !view("feed").contains("\"wait\":true") }; see("Fahrt-Details") }
  @Test fun billettErfassen() { tafel(); runBlocking { kern.call("passSave", JSONObject("""{"f":{"name":"Testpass","price":"40","currency":"CHF","area":"all","from":"2020-01-01","to":"2099-01-01","class":"2. Klasse","days":""}}""")) }; tap("Winterthur"); see("Wo steigst du aus?"); tap("Meilen"); see("Testpass"); tap("Neues Billett erfassen"); see("Gültig von"); shot("ck-billett"); type("Name", "Tageskarte"); type("Preis", "50"); tap("Speichern"); logged("POST /rest/v1/passes", "Tageskarte"); gone("Gültig von"); tap("Einchecken"); logged("POST /rest/v1/trips", "Tageskarte") }
  @Test fun fahrtErkennen() { fahrend = true; tafel(); see("Du fährst wohl mit"); shot("ck-erkennen"); tap("Rapperswil SG → Rüti ZH"); see("Wo bist du eingestiegen?"); see("Schmerikon"); shot("ck-einstieg"); c.onAllNodes(hasText("Rapperswil SG") and hasClickAction()).onFirst().performClick(); see("Wo steigst du aus?"); see("Rüti ZH") }
  @Test fun fahrtNichtErkannt() { s.fill(false); start(at = "#/checkin"); see("Winterthur"); fahrend = true; s.leer = true; tap("Fahrt erkennen"); see("Keine Fahrt erkannt"); c.onNodeWithContentDescription("Schliessen").performClick(); gone("Keine Fahrt erkannt") }

  // ---- Karte, Züge, Bahnnetz, Störungen ----
  private fun karteAuf(at: String = "#/karte", dark: Boolean = false, live: Boolean = true) { s.fill(live).karte(); start(at = at, dark = dark) }
  private fun warte(d: String) = c.waitUntilAtLeastOneExists(hasContentDescription(d, substring = true), 8_000)
  private fun tapOn(d: String) = c.onNodeWithContentDescription(d, substring = true).performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick)
  @Test fun karte() { karteAuf(); see("Schweiz freifahren"); see("Fahrten · "); warte("Dilan unterwegs"); Thread.sleep(1500); daten("daten-ka"); shot("ka-meine"); tapOn("Legende"); see("je grösser, desto öfter"); shot("ka-legende"); tapOn("Legende"); gone("je grösser")
    tap("Alle"); see("Bahnhöfe"); Thread.sleep(600); shot("ka-alle"); tap("Unterwegs (2)"); see("2 Fahrten gerade unterwegs"); warte("Standort von Mia"); Thread.sleep(2500); shot("ka-live"); tapOn("Mia unterwegs"); see("Fahrt öffnen"); see("Bern → Zürich HB"); Thread.sleep(500); shot("ka-info")
    c.onNodeWithContentDescription("Infokarte schliessen").performClick(); gone("Fahrt öffnen"); tapOn("Standort von Mia"); see("±80 m"); tap("Fahrt öffnen"); see("Kommentare"); c.onNodeWithContentDescription("Zurück").performClick(); see("2 Fahrten gerade unterwegs") }
  @Test fun karteDunkel() { karteAuf(dark = true); see("Schweiz freifahren"); warte("Dilan unterwegs"); Thread.sleep(1500); shot("ka-meine-dunkel") }
  @Test fun karteLeer() { start(at = "#/karte"); see("Noch keine Fahrten."); tap("Unterwegs"); see("Gerade ist niemand unterwegs."); tap("Züge"); see("konnten nicht geladen werden") }
  @Test fun karteAufMich() { karteAuf(live = false); see("Schweiz freifahren"); tap("Auf mich"); Thread.sleep(800); shot("ka-mich"); code = 1; tap("Auf mich"); see("Standort nicht gefunden"); tap("Alles zeigen") }
  @Test fun karteZuege() { karteAuf("#/karte/zuege"); see("2 Züge unterwegs"); see("Fernverkehr"); gone("ohne Echtzeit"); Thread.sleep(500); shot("ka-zuege"); val v = JSONObject(view("zuege", """{"z":12,"box":[45.8,5.9,47.9,10.6],"sel":1}""")); assertEquals(12, v.getJSONArray("t").length()); assertEquals("IC3", v.getJSONArray("t").getString(5)); assertEquals("+7 Min.", v.getJSONObject("sel").getString("late"))
    // IC antippen: Ort auf dem Bild ausrechnen wie die Karte
    val m = c.onNodeWithContentDescription("Karte"); val q = m.fetchSemanticsNode().size; val a = Ausschnitt().apply { size = q; d = c.density.density; fit(doubleArrayOf(weltX(5.95), weltY(45.8), weltX(10.5), weltY(47.82)), 0) }
    m.performTouchInput { val t = JSONObject(view("zuege", """{"z":7,"box":[45.8,5.9,47.9,10.6],"sel":0}""")).getJSONArray("t"); click(androidx.compose.ui.geometry.Offset(a.sx(weltX(t.getInt(2) / 1e5)), a.sy(weltY(t.getInt(1) / 1e5)))) }; see("Mitte → Chur"); see("Zug 1"); see("Ziel: Chur an"); Thread.sleep(500); shot("ka-zug")
    tap("Verspätet"); see("1 von 2 Züge"); tap("Regional"); see("1 von 2"); gone("Mitte → Chur") }
  @Test fun netzKarte() { karteAuf("#/netz", live = false); see("vom Schweizer Bahnnetz"); see("Nächstes Ziel"); Thread.sleep(800); shot("nz-oben"); assertTrue(JSONObject(view("netz")).getJSONObject("st").getDouble("part") > 0); tap("Zürich"); see("Ganze Schweiz"); c.onNodeWithText("Kantone").performScrollTo(); shot("nz-kanton"); tap("Ganze Schweiz"); gone("Ganze Schweiz")
    val d = runBlocking { kern.call("netShare") }; assertTrue(d.getString("share").contains("vom Schweizer Bahnnetz gefahren")); if (bilder.isNotEmpty()) File(bilder, "nz-teilen.png").outputStream().use { netzBild(ctx, d).compress(Bitmap.CompressFormat.PNG, 100, it) } }
  @Test fun netzFremd() { karteAuf("#/netz/$TIM", live = false); see("Schweiz freifahren: Tim"); see("Kantone"); c.onNodeWithText("Als Bild teilen").assertDoesNotExist() }
  @Test fun stoerungen() { karteAuf("#/stoerungen"); see("Meine (1)"); see("Geplant (3)"); see("Einschränkung Rapperswil"); daten("daten-ka"); shot("sx-meine"); tap("Details"); see("Ersatzbusse"); see("Mehr beim Betreiber"); tap("Geplant (3)"); see("Baustelle Brig"); see("Lifte ausser Betrieb"); shot("sx-geplant"); tap("Lifte ausser Betrieb"); see("Lift in Brig")
    type("Bahnhof, Linie oder Betreiber", "s15"); gone("Baustelle Brig"); see("Einschränkung Rapperswil"); type("Bahnhof, Linie oder Betreiber", "xyz"); see("Keine Störungen gefunden.") }

  // ---- Live ----
  private fun live(at: String = "#/live/9", dark: Boolean = false, anschluss: Boolean = true, ausfall: Boolean = false, halt: Boolean = false) { s.live(anschluss, ausfall, halt); start(at = at, dark = dark); see("Ziel Zürich HB") }
  private fun daten(n: String) { if (bilder.isNotEmpty()) { File(bilder).mkdirs(); File(bilder, "$n.json").writeText(s.daten().toString()) } }
  @Test fun liveHalte() { live("#/live/9/stops"); daten("daten-lv"); see("Meilen"); see("Gleis 3"); see("Bauarbeiten"); see("Anschluss nach Basel SBB"); see("frühere Halte"); shot("lv-halte"); tap("2 frühere Halte anzeigen"); see("Stäfa"); see("Frühere Halte ausblenden")
    tap("Fahrt-Details ›"); see("Kommentare") }
  @Test fun liveWagen() { live("#/live/9/fz"); see("Dein Wagen"); see("Ziel Zürich HB"); see("Auslastung bis Zürich HB · Prognose: opentransportdata.swiss"); see("stark besetzt"); see("Bei deinem Wagen: Lift, Rolltreppe, Treppe, Rampe"); shot("lv-wagen"); c.onNodeWithContentDescription("Sektor D", substring = true).performScrollTo().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); see("60 Plätze 2. Klasse"); tap("Einstieg Rapperswil SG"); see("beim Einstieg"); see("Ab Meilen ist die 2. Klasse stark besetzt."); see("Treppe A, E"); c.onNodeWithText("Treppe A, E").performScrollTo(); shot("lv-wagen-unten") }
  @Test fun liveAnschluss() { live("#/live/9/conn"); see("Dein Anschluss"); see("zum Umsteigen"); see("Alternativen"); see("Lausanne"); shot("lv-anschluss"); c.onNodeWithText("Tippen zum Einchecken.").performScrollTo(); shot("lv-anschluss-unten"); tap("Lausanne"); see("Wo steigst du aus?") }
  @Test fun liveKarteUndMeldung() { live("#/live/9/map"); c.waitUntilAtLeastOneExists(hasContentDescription("Zug"), 8_000); see("geschätzt"); shot("lv-karte"); tap("Meldungen 1"); see("Gleisänderungen möglich."); shot("lv-meldung") }
  /** Grosse Schrift: Zeiten in der Halteliste bleiben auf einer Zeile */
  @Config(qualifiers = "w360dp-h780dp-xhdpi") @Test fun liveGross() { org.robolectric.RuntimeEnvironment.setFontScale(1.5f); live(anschluss = false); c.onNodeWithText("Weiter ab Zürich HB").performScrollTo(); shot("lv-gross")
    for (t in listOf("an", "ab", "Stadelhofen")) for (n in c.onAllNodesWithText(t).fetchSemanticsNodes()) assertTrue("$t umgebrochen: ${n.size}", n.size.height < 60) }
  @Test fun liveDunkel() { live("#/live/9/conn", dark = true); see("Lausanne"); shot("lv-anschluss-dunkel"); tap("Halte"); see("Gl. 3"); shot("lv-halte-dunkel") }
  @Test fun liveAusfall() { live(ausfall = true, halt = true); see("Dieser Zug fällt aus"); see("Zug hält nicht in Meilen"); see("Danach"); shot("lv-ausfall") }
  @Test fun liveFremd() { s.live(); start(at = "#/live/8"); see("＋ Neue Fahrt einchecken"); see("Mia"); c.onNodeWithText("Weiter ab Zürich HB").assertDoesNotExist() }
  @Test fun liveWeiter() { live(anschluss = false); c.onNodeWithText("Weiter ab Zürich HB").performScrollTo(); shot("lv-unten"); tap("Weiter ab Zürich HB"); see("Uster"); see("Chur") }
  @Test fun liveFehlt() { s.live(); start(at = "#/live/999"); see("Fahrt nicht gefunden") }
  @Test fun ausMitteilung() { s.live(); ctx.getSharedPreferences("speicher", 0).edit().putString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s.session.toString()).commit(); kern = Kern(ctx, s.client(), ort); k = kern
    val i = android.content.Intent().putExtra("hash", "#/live/9/conn"); assertEquals("#/live/9/conn", MainActivity.seite(i)); assertEquals(null, MainActivity.seite(android.content.Intent().putExtra("hash", "https://x")))
    val ziel = androidx.compose.runtime.mutableStateOf<String?>(null); c.setContent { Rahmen { App(kern, null, null, ziel = ziel) } }; see("Deine Fahrt läuft"); c.runOnUiThread { ziel.value = "#/live/9/conn" }; see("Dein Anschluss"); c.runOnUiThread { ziel.value = "#/live/9/stops" }; see("ungefähr hier")
    c.runOnUiThread { c.activity.onBackPressedDispatcher.onBackPressed() }; see("Deine Fahrt läuft") }
  /** Fahrten für die Live-Mitteilung: mit Schlüssel vom Server, und die Mitteilung selbst */
  @Test fun mitteilung() { live(); c.waitUntil(8_000) { kern.fahrten.value.contains("\"k\":\"k9\"") }; val l = Ride.list(kern.fahrten.value); assertEquals(listOf(9L, 10L), l.map { it.id }); assertEquals("Zürich HB", l[0].to)
    c.runOnUiThread { LiveService.save(ctx, kern.fahrten.value) }; val app = org.robolectric.Shadows.shadowOf(ctx as android.app.Application); val i = app.nextStartedService; assertEquals(LiveService::class.java.name, i.component!!.className)
    val dienst = org.robolectric.Robolectric.buildService(LiveService::class.java, i).create().startCommand(0, 1); val n = org.robolectric.Shadows.shadowOf(dienst.get()).lastForegroundNotification; assertTrue(n.extras.getCharSequence("android.title").toString().contains("bis Zürich HB"))
    val auf = org.robolectric.Shadows.shadowOf(n.contentIntent).savedIntent; assertEquals(MainActivity::class.java.name, auf.component!!.className); assertEquals("#/live/9", MainActivity.seite(auf)); dienst.destroy() }
  @Test fun reiseImFeed() { s.fill(false); s.reise(); start(); see("Deine Reise nach"); shot("feed-reise"); tap("Einchecken"); see("Wo steigst du aus?") }
  @Test fun ausstieg() { s.fill(); kern = Kern(ctx, s.client(), ort); k = kern; val x = JSONObject("""{"id":9,"kind":"early","i":1,"title":"Ausgestiegen in Meilen?","text":"Laut GPS bist du in Meilen ausgestiegen, nicht in Zürich HB."}""")
    c.setContent { Rahmen { androidx.compose.runtime.CompositionLocalProvider(LocalKern provides kern, LocalBlaetter provides Blaetter()) { androidx.compose.foundation.layout.Column { AusstiegKarte(x); AusstiegKarte(JSONObject(x.toString()).put("id", 8).put("kind", "later").put("title", "Weitergefahren?")) } } } }
    see("Ausgestiegen in Meilen?"); see("Ja, Fahrt anpassen"); see("Ziel ändern"); shot("lv-ausstieg"); c.onAllNodesWithText("Nein, stimmt so").onFirst().performClick(); c.waitUntil(8_000) { ctx.getSharedPreferences("speicher", 0).all.values.any { it.toString().contains("9") } } }
  @Test fun laufruhe() { ctx.getSharedPreferences("speicher", 0).edit().putString("komp-ruhe", "1").commit(); live(); see("Laufruhe messen"); tap("Laufruhe messen"); see("Leg das Handy flach"); c.onNodeWithText("Abbrechen").performScrollTo(); shot("lv-ruhe"); tap("Abbrechen"); gone("Leg das Handy flach") }

  // ---- Etappe 6: Ich, Fahrzeuge, Rückblick, Kosten ----
  private fun ich(at: String, dark: Boolean = false) { s.ich(); daten("daten-ich"); start(at = at, dark = dark) }
  private fun rolle(t: String) { see(t); c.onAllNodesWithText(t, substring = true).onFirst().performScrollTo() }
  @Test fun ichUebersicht() { ich("#/ich"); see("Fährt gerne S7"); see("Das bist du"); see("Abos und Kosten"); see("Längste Fahrt"); see("+70'"); Thread.sleep(400); shot("ich-oben"); rolle("Abzeichen ·"); shot("ich-abzeichen"); tap("Alle Abzeichen"); rolle("Letzte Fahrten"); shot("ich-unten")
    c.onNode(hasText("Alle 1", substring = true) and hasText("→", substring = true)).performScrollTo().performClick(); gone("Letzte Fahrten") }
  @Test fun ichDunkel() { ich("#/ich", true); see("Fährt gerne S7"); see("Längste Fahrt"); Thread.sleep(400); shot("ich-oben-dunkel") }
  @Test fun ichStatistik() { ich("#/ich"); see("Fährt gerne S7"); tap("Statistik"); see("Unterwegs"); see("Pünktlichkeit"); shot("st-oben"); rolle("aktive Tage"); shot("st-kalender"); wahl("Anzeige", "Kilometer"); see(" km"); tap("Ranglisten"); see("Rapperswil → Zürich HB"); rolle("Bahnhöfe"); shot("st-rang") }
  @Test fun ichStatistikDunkel() { ich("#/ich", true); see("Fährt gerne S7"); tap("Statistik"); see("Pünktlichkeit"); shot("st-oben-dunkel"); rolle("aktive Tage"); shot("st-kalender-dunkel") }
  @Test fun ichFahrten() { ich("#/ich"); see("Fährt gerne S7"); tap("Fahrten"); see("Neuchâtel"); gone("Längste Fahrt") }
  @Test fun ichLeer() { start(at = "#/ich"); see("Erste Fahrt einchecken"); shot("ich-leer"); tap("oder eine Fahrt nachtragen"); see("Datum (leer = heute)") }
  @Test fun profilFremd() { ich("#/profil/$MIA"); see("Am liebsten im Oberdeck"); see("Schweiz freifahren"); shot("pr-mia"); tap("Folgen"); logged("POST /rest/v1/follows", MIA); see("Folge ich ✓"); tap("Folge ich ✓"); logged("DELETE /rest/v1/follows"); see("Folgen"); c.onNodeWithText("Profil bearbeiten").assertDoesNotExist() }
  @Test fun profilBearbeitenTest() { ich("#/ich"); see("Fährt gerne S7"); tap("Profil bearbeiten"); see("Bild wählen"); shot("pr-form"); type("Bio", "Neu hier"); tap("Speichern"); logged("POST /rest/v1/profiles", "Neu hier"); gone("Bild wählen"); see("Neu hier")
    val jpg = byteArrayOf(-1, -40, -1, -32, 0, 16, -128, 127); val r = runBlocking { kern.call("meSave", JSONObject().put("bio", "Mit Bild").put("img", java.util.Base64.getEncoder().encodeToString(jpg))) }; assertTrue(r.toString(), r.optBoolean("ok")); assertArrayEquals(jpg, s.bild); logged("POST /rest/v1/profiles", "avatar-", "Mit Bild")
    runBlocking { kern.call("meSave", JSONObject().put("drop", true)) }; logged("DELETE /storage/v1/object/avatars", "avatar-"); assertTrue(s.profiles.getJSONObject(1).isNull("avatar_path")) }
  @Test fun fahrzeuge() { ich("#/fahrzeuge"); see("Meine (3)"); see("514 041"); shot("fz-meine"); type("Fahrzeug oder Typ suchen", "502"); gone("514 041"); tap("Sammelalbum"); see("Baureihen gesammelt"); see("Letzte Chance"); shot("fz-album"); rolle("von Hand erfassen"); type("Bahn oder Fahrzeug suchen", "gibtsnicht"); see("Nichts gefunden.") }
  @Test fun fahrzeugeDunkel() { ich("#/fahrzeuge", true); see("Meine (3)"); tap("Sammelalbum"); see("Letzte Chance"); shot("fz-album-dunkel"); rolle("SBB ·"); shot("fz-karten-dunkel") }
  @Test fun baureihe() { ich("#/fahrzeuge"); see("Meine (3)"); tap("Sammelalbum"); see("Letzte Chance"); type("Bahn oder Fahrzeug suchen", "Dosto"); see("FV-Dosto"); tap("FV-Dosto"); see("Zum ersten Mal am"); see("Alle Nummern"); shot("al-reihe"); c.onNodeWithContentDescription("502 015, gefahren").performScrollTo().performClick(); see("Wer ist damit gefahren") }
  @Test fun fahrzeugSeite() { ich("#/fahrzeug/514%20041"); see("Du bist einmal mitgefahren"); see("Wer ist damit gefahren"); shot("fz-eins"); rolle("Fahrten"); c.onAllNodes(hasClickAction() and hasAnyDescendant(hasText("Mia")) or (hasClickAction() and hasText("Mia"))).onFirst().performClick(); see("Am liebsten im Oberdeck") }
  @Test fun rueckblick() { val y = s.day(4).take(4); ich("#/rueckblick/$y"); see("Dein $y"); shot("rb-eins"); c.onNodeWithContentDescription("Nächste Karte").performClick(); see("Kilometer"); shot("rb-zwei"); repeat(9) { c.onNodeWithContentDescription("Nächste Karte").performClick(); c.waitForIdle() }; see("Als Bild teilen"); shot("rb-ende")
    val d = runBlocking { kern.call("reviewShare", JSONObject().put("year", y).put("uid", "")) }; assertTrue(d.getString("share").contains(y)); val b = rueckBild(ctx, d); assertEquals(1350, b.height); if (bilder.isNotEmpty()) File(bilder, "rueck.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    tap("Zum Profil") }
  @Test fun kosten() { ich("#/kosten"); see("Meine Abos"); see("Testpass"); see("von 2 Reisetagen"); see("CHF"); c.waitUntil(20_000) { c.onAllNodesWithText("Wird ausgerechnet", substring = true).fetchSemanticsNodes().isEmpty() }; shot("ko-oben"); tap("Meine Abos"); see("GA Night"); tap("Halbtax"); see("Halbtax · 2. Klasse"); rolle("Strecken-Abo"); shot("ko-abo") }
  @Test fun kostenDunkel() { ich("#/kosten", true); see("Testpass"); c.waitUntil(20_000) { c.onAllNodesWithText("Wird ausgerechnet", substring = true).fetchSemanticsNodes().isEmpty() }; shot("ko-oben-dunkel") }
  @Test fun kostenViele() { ich("#/kosten"); see("Billette zuordnen"); tap("Billette zuordnen"); see("Nur Fahrten ohne Billett"); see("Fahrten setzen"); shot("ko-viele"); c.onNode(hasText("Fahrten setzen", substring = true) and hasClickAction()).performClick(); logged("set_trip_tickets", "\"p_ticket\":\"GA\""); gone("Nur Fahrten ohne Billett") }
  @Test fun passAendern() { ich("#/kosten"); see("Testpass"); c.onAllNodesWithText("Ändern", useUnmergedTree = true).onLast().performScrollTo().performClick(); see("Billett ändern"); type("Preis", "80"); tap("Speichern"); logged("PATCH /rest/v1/passes", "80"); gone("Billett ändern"); see("CHF\u00a080") }
  @Test fun passTage() { ich("#/kosten"); see("Fahrten auswählen"); tap("Fahrten auswählen"); see("von 2 Reisetagen"); see("Mit welchen Fahrten"); shot("ko-tage"); tap("Zürich HB → Chur"); see("Billett für die abgewählten"); tap("Speichern"); logged("set_trip_tickets", "Einzelbillett"); gone("Mit welchen Fahrten") }
  @Test fun passLoeschen() { ich("#/kosten"); see("Testpass"); val r = runBlocking { kern.view("pass", JSONObject().put("day", "").put("id", 1)) }; assertEquals("Testpass", JSONObject(r).getJSONObject("f").getString("name")); assertEquals("60", JSONObject(r).getJSONObject("f").getString("price"))
    c.onAllNodesWithText("Ändern", useUnmergedTree = true).onLast().performScrollTo().performClick(); see("Billett ändern"); tap("Löschen"); see("Die Fahrten und ihre Billette bleiben."); tap("Löschen"); logged("DELETE /rest/v1/passes", "id=eq.1"); gone("Testpass") }

  // ---- Etappe 7: Einstellungen, Träwelling, Umzug, Reisen, Einführung ----
  private fun verbunden() { s.link = JSONObject().put("user_id", ME).put("access", "tok-1").put("refresh", "ref-1").put("exp", 4102444800000).put("username", "testperson").put("mirror", true) }
  private fun ruf(n: String, a: JSONObject = JSONObject()) = runBlocking { kern.call(n, a) }
  private fun web(v: android.view.View): android.webkit.WebView? = v as? android.webkit.WebView ?: (v as? android.view.ViewGroup)?.let { g -> (0 until g.childCount).firstNotNullOfOrNull { web(g.getChildAt(it)) } }
  @Test fun einstellungen() { ich("#/einstellungen"); see("Angemeldet als"); see("Mit Träwelling verbinden"); shot("se-oben"); c.onNodeWithText("Konto löschen").performScrollTo(); shot("se-mitte"); rolle("Einladungslink erstellen"); shot("se-unten"); rolle("Bahnhöfe und Kürzel"); shot("se-ende")
    rolle("Standort während"); val an = JSONObject(view("einstellungen")).getBoolean("share"); tap("Standort während der Fahrt teilen"); c.waitUntil(8_000) { JSONObject(view("einstellungen")).getBoolean("share") != an }; tap("Mehr erfahren"); see("kein Verlauf")
    type("Neues Passwort", "kurz"); tap("Speichern"); see("Mindestens 8 Zeichen."); type("Neues Passwort", "lang-genug-9"); tap("Speichern"); logged("PUT /auth/v1/user", "lang-genug-9"); see("Passwort gespeichert") }
  @Test fun einstellungenDunkel() { ich("#/einstellungen", true); see("Mit Träwelling verbinden"); shot("se-oben-dunkel"); rolle("Einladungslink erstellen"); shot("se-unten-dunkel") }
  @Test fun datenschutz() { ich("#/einstellungen"); see("Angemeldet als"); tap("Datenschutz"); see("Was gespeichert wird"); see("zug474@gmail.com"); shot("se-datenschutz") }
  @Test fun viaductDatei() { s.ich(); s.find(4)!!.put("details", JSONObject().put("viaduct", "77")); daten("daten-ich"); start(at = "#/einstellungen"); see("Neue Fahrten für Viaduct"); c.onNodeWithText("Neue Fahrten für Viaduct").performScrollTo(); shot("set-viaduct"); val r = ruf("viaFile", JSONObject().put("again", false)); val t = r.getString("text"); assertTrue(t, t.startsWith("departure_date,departure_time,") && Regex("""\n\d{4}-\d\d-\d\d,\d\d:\d\d,\d{4}-\d\d-\d\d,\d\d:\d\d,Zürich HB,Chur,CH,CH,563,IC,""").containsMatchIn(t)); see("Import bei Viaduct öffnen"); c.onNodeWithText("Import bei Viaduct öffnen").performScrollTo(); shot("set-viaduct-2"); see("Letzte Datei nochmals") }
  @Test fun export() { ich("#/einstellungen"); see("Angemeldet als"); val r = ruf("setExport"); assertEquals("komposition-fahrten.csv", r.getString("name")); val t = r.getString("text"); assertTrue(t.startsWith("\uFEFF\"Datum\";\"Von\";\"Nach\";\"Abfahrt\";\"Ankunft\"")); assertTrue(t.contains("\"Rapperswil\";\"Zürich HB\"")); assertFalse(t.contains("Oberdeck")) }
  @Test fun kontoLoeschen() { ich("#/einstellungen"); see("Angemeldet als"); tap("Konto löschen"); see("Alle deine Fahrten"); c.onNodeWithText("Endgültig löschen").assertIsNotEnabled(); shot("se-loeschen"); type("Zum Bestätigen deinen Namen eintippen: Dilan", "Mia"); c.onNodeWithText("Endgültig löschen").assertIsNotEnabled(); assertTrue(ruf("setDelete", JSONObject().put("name", "Mia")).has("msg")); assertFalse(s.log.any { "delete_my_account" in it })
    type("Zum Bestätigen deinen Namen eintippen: Dilan", "dilan"); tap("Endgültig löschen"); logged("delete_my_account"); see("Jede Fahrt festhalten."); assertNull(ctx.getSharedPreferences("speicher", 0).getString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", null)) }
  @Test fun traewellingVerbinden() { ich("#/einstellungen"); see("Mit Träwelling verbinden"); tap("Mit Träwelling verbinden"); see("Bei Träwelling anmelden"); see("traewelling.de"); val w = c.runOnUiThread<android.webkit.WebView?> { web(c.activity.window.decorView) }!!; val u = android.net.Uri.parse(org.robolectric.Shadows.shadowOf(w).lastLoadedUrl)
    assertEquals("/oauth/authorize", u.path); assertEquals("https://jao101.github.io/komposition/", u.getQueryParameter("redirect_uri")); assertEquals("S256", u.getQueryParameter("code_challenge_method")); val state = u.getQueryParameter("state")!!
    c.runOnUiThread { w.webViewClient.onPageStarted(w, "https://traewelling.de/login", null) }; assertEquals(0, s.tokens.size); c.runOnUiThread { w.webViewClient.onPageStarted(w, "https://jao101.github.io/komposition/?code=abc&state=$state", null) }
    see("Mit Träwelling verbunden als @testperson"); see("Neue Check-ins auch bei Träwelling"); assertTrue(s.tokens.single().let { "code=abc" in it && "code_verifier=" in it && "grant_type=authorization_code" in it }); c.waitUntil(8_000) { s.link?.optString("username") == "testperson" }; gone("Bei Träwelling anmelden") }
  @Test fun traewellingFremdeAntwort() { ich("#/einstellungen"); see("Mit Träwelling verbinden"); ruf("trwlConnect"); assertFalse(ruf("trwlBack", JSONObject().put("url", "https://jao101.github.io/komposition/?code=abc&state=falsch")).getBoolean("ok")); assertEquals(0, s.tokens.size)
    val z = { x: String -> zurueck(android.net.Uri.parse(x)) }; assertTrue(z("https://jao101.github.io/komposition/?error=access_denied&state=1")); assertFalse(z("https://jao101.github.io.boese.example/komposition/?state=1")); assertFalse(z("http://jao101.github.io/komposition/?state=1")); assertFalse(z("https://jao101.github.io/komposition/")) }
  @Test fun traewellingTrennen() { verbunden(); ich("#/einstellungen/trwlcard"); see("Verbunden als @testperson"); see("Alle Fahrten zu Träwelling senden"); shot("se-trwl"); tap("Neue Check-ins auch bei Träwelling"); logged("PATCH /rest/v1/trwl_link", "\"mirror\":false"); tap("Trennen"); logged("DELETE /rest/v1/trwl_link"); see("Mit Träwelling verbinden") }
  @Test fun senden() { verbunden(); ich("#/zu-traewelling"); see("Gesendet wird erst"); tap("Abgleichen"); see("Fahrten fehlen bei @testperson"); shot("se-senden"); assertEquals(0, s.status.size); c.onNode(hasText("Fahrten senden", substring = true) and hasClickAction()).performClick(); see("Sende zu Träwelling"); c.waitUntil(20_000) { s.status.size > 1 }; tap("Anhalten"); see("Angehalten"); logged("PATCH /rest/v1/trips", "\"trwl\":901"); see("Nochmals abgleichen") }
  @Test fun umzugTraewelling() { ich("#/umzug"); see("Deine Fahrten mitnehmen"); shot("mv-start"); type("Benutzername bei Träwelling", "niemand"); tap("Fahrten holen"); see("gibt es bei Träwelling nicht"); type("Benutzername bei Träwelling", "testperson"); tap("Fahrten holen"); see("3 Fahrten gefunden"); see("Ziegelbrücke → Chur"); shot("mv-vorschau")
    c.onNode(hasText("Fahrten übernehmen", substring = true) and hasText("3 ", substring = true) and hasClickAction()).performClick(); see("Willkommen in Komposition"); see("3 Fahrten von Träwelling übernommen."); logged("POST /rest/v1/trips", "\"trwl\":9001", "\"rider\":\"Dilan\""); tap("Zu meinem Profil"); see("Fährt gerne S7") }
  @Test fun umzugViaduct() { ich("#/umzug/viaduct"); see("Viaduct-Datei wählen"); shot("mv-viaduct"); ruf("mvFile", JSONObject().put("text", "Datum;Von\n1;2")); see("Das ist keine Viaduct-Datei"); kern.send("mvFile", JSONObject().put("text", s.csvViaduct)); c.waitUntil(30_000) { c.onAllNodesWithText("Fahrten gefunden", substring = true).fetchSemanticsNodes().isNotEmpty() }; see("Für alle sichtbar"); tap("Abbrechen"); see("Viaduct-Datei wählen") }
  @Test fun umzugCsv() { ich("#/umzug"); see("Deine Fahrten mitnehmen"); tap("CSV-Datei"); see("Eigene Liste mitnehmen"); ruf("csvFile", JSONObject().put("name", "liste.csv").put("text", "Datum;Von;Nach;Zug\n01.02.2026;Rapperswil SG;Zürich HB;S 7\nkaputt;A;B;C\n02.02.2026;Zürich HB;Rapperswil SG;S 7")); see("3 Zeilen gefunden"); see("liste.csv"); shot("mv-csv"); wahl("Notiz", "– nicht importieren –"); c.onNodeWithText("Importieren").performScrollTo(); tap("Importieren"); see("2 Fahrten importiert, 1 Zeilen übersprungen"); logged("POST /rest/v1/trips", "\"is_private\":true", "2026-02-01") }
  @Test fun dateiLesen() { val f = File(ctx.cacheDir, "x.csv").apply { writeText("Datum;Von\nZürich;1") }; assertEquals("Datum;Von\nZürich;1", lesen(ctx, android.net.Uri.fromFile(f))!!.second); assertNull(lesen(ctx, android.net.Uri.fromFile(File(ctx.cacheDir, "fehlt.csv")))) }
  @Test fun reise() { ich("#/reise"); see("Meine Abos"); shot("re-leer"); tap("Verbindungen suchen"); see("Von und Nach ausfüllen."); type("Von", "Rapperswil"); type("Nach", "Zürich HB"); c.onNodeWithText("An").performClick(); c.onNodeWithText("Ab").performClick(); c.onNodeWithText("Verbindungen suchen").performScrollTo(); tap("Verbindungen suchen"); see("1 Umstieg"); see("CHF"); rolle("Preise für eine"); shot("re-treffer")
    c.onAllNodesWithText("1 Umstieg", substring = true).onFirst().performScrollTo().performClick(); see("Richtung Genève-Aéroport"); c.onAllNodesWithText("Reise speichern").onFirst().performScrollTo(); shot("re-offen"); tap("Reise speichern"); logged("POST /rest/v1/plans", "\"to_station\":\"Bern\""); see("Gespeicherte Reisen"); see("0/2 eingecheckt"); see("Deine Reise nach"); rolle("Gespeicherte Reisen"); shot("re-gespeichert"); tap("Züge"); see("Richtung")
    tap("Löschen"); see("Deine Fahrten bleiben."); tap("Löschen"); logged("DELETE /rest/v1/plans"); gone("Gespeicherte Reisen") }
  @Test fun reiseNaeheUndFrueher() { code = 1; ich("#/reise"); see("Start in der Nähe"); shot("re-start"); code = 0; tap("Start in der Nähe"); gone("Start in der Nähe"); see("Rapperswil"); type("Nach", "Zürich HB"); c.onNodeWithText("Verbindungen suchen").performScrollTo(); tap("Verbindungen suchen"); see("1 Umstieg"); rolle("Frühere"); tap("Frühere"); see("Anschluss in Zürich HB klappt wohl nicht"); see("+4"); rolle("Anschluss in Zürich HB"); shot("re-verspaetung") }
  @Test fun reiseMitteilungEinchecken() { s.fill(false); s.reise(); start(at = "#/reise/einchecken/300/0"); see("In welchem Wagen sitzt du?"); see("Nur für mich sichtbar"); see("Winterthur") }
  @Test fun reiseMitteilungErsatz() { s.fill(false); s.reise(); s.plans.getJSONObject(0).put("to_station", "Zürich HB"); start(at = "#/reise/ersatz/300/0"); see("Ersatz für"); see("Reise ersetzen"); rolle("Reise ersetzen"); shot("re-ersatz"); tap("Reise ersetzen"); logged("POST /rest/v1/plans", "to_station"); logged("DELETE /rest/v1/plans", "300"); gone("Ersatz für") }
  @Test fun reiseMitteilungAlt() { s.fill(false); start(at = "#/reise/ersatz/999/0"); see("Diese Reise gibt es nicht mehr."); see("Verbindungen suchen") }
  /** Link zu einer Verbindung des nachgebauten Fahrplans */
  private fun geteilt(nr: String? = null): String { val x = s.verbindungen.getJSONArray("connections").getJSONObject(0).getJSONArray("sections"); val z = (0 until x.length()).map { x.getJSONObject(it) }.filter { !it.isNull("journey") }
    val ab = java.time.OffsetDateTime.parse(z[0].getJSONObject("departure").getString("departure"), java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssZ")).toEpochSecond() / 60
    return "#/reise/geteilt/8503110/8503000/$ab/" + (nr ?: z.joinToString("-") { it.getJSONObject("journey").getString("name").trimStart('0') }) }
  @Test fun reiseGeteilt() { s.fill(false); start(at = geteilt()); see("Geteilte Reise nach Bern"); see("Abfahrt heute um", true); see("Reise speichern"); assertTrue(c.onAllNodesWithText("Verbindungen suchen").fetchSemanticsNodes().isEmpty()); shot("re-geteilt"); tap("Reise speichern"); logged("POST /rest/v1/plans", "\"to_station\":\"Bern\""); gone("Geteilte Reise nach"); see("Gespeicherte Reisen")
    c.waitUntil(8_000) { kern.reisen.value.contains("\"to\":\"Zürich HB\"") } }
  @Test fun reiseUeber() { s.fill(false); start(at = "#/reise"); see("Zwischenhalt"); type("Von", "Rapperswil SG"); type("Nach", "Zürich HB"); tap("Zwischenhalt"); see("Über"); type("Über", "Zürich HB"); shot("re-ueber"); tap("Verbindungen suchen"); logged("/connections", "via=8503000") }
  @Test fun reiseKalender() { s.fill(false); s.reise(); start(at = "#/reise"); see("Gespeicherte Reisen"); rolle("Löschen"); shot("re-kalender"); tap("Kalender")
    c.waitUntil(8_000) { org.robolectric.Shadows.shadowOf(ctx as android.app.Application).peekNextStartedActivity() != null }; val i = org.robolectric.Shadows.shadowOf(ctx as android.app.Application).nextStartedActivity
    assertEquals(android.content.Intent.ACTION_INSERT, i.action); assertEquals("Rapperswil SG → Winterthur", i.getStringExtra("title")); assertTrue(i.getStringExtra("description")!!.contains("(Gleis 3)")); assertTrue(i.getLongExtra("endTime", 0) > i.getLongExtra("beginTime", 0)) }
  @Test fun reiseGeteiltAnders() { s.fill(false); start(at = geteilt("1-2")); see("fährt so nicht mehr"); tap("Andere Verbindung suchen"); gone("Geteilte Reise nach"); see("Verbindungen suchen"); see("Rapperswil SG") }
  @Test fun reiseRueckUndTeilen() { s.fill(false); s.reise(); start(at = "#/reise"); see("Gespeicherte Reisen"); rolle("Löschen"); shot("re-knoepfe"); tap("Teilen")
    c.waitUntil(8_000) { org.robolectric.Shadows.shadowOf(ctx as android.app.Application).peekNextStartedActivity() != null }; val i = org.robolectric.Shadows.shadowOf(ctx as android.app.Application).nextStartedActivity.getParcelableExtra<android.content.Intent>(android.content.Intent.EXTRA_INTENT)!!; val t = i.getStringExtra(android.content.Intent.EXTRA_TEXT)!!
    assertTrue(t, t.startsWith("Rapperswil SG → Winterthur") && t.contains("(Gleis 3)") && t.contains("https://jao101.github.io/komposition/#/reise/geteilt/Rapperswil%20SG/Winterthur/"))
    tap("Rückreise"); c.waitUntil(8_000) { runBlocking { JSONObject(kern.view("reise")).getString("from") } == "Winterthur" }; c.waitForIdle(); shot("re-rueck"); see("Winterthur") }
  @Test fun reiseUmschalter() { code = 1; ich("#/"); see("Reise planen"); shot("re-feed"); tap("Reise planen"); see("Verbindungen suchen"); shot("re-umschalter")
    c.onNode(hasText("Einchecken") and hasClickAction()).performClick(); see("Bahnhof suchen"); shot("re-einchecken"); c.onNode(hasText("Reise planen") and hasClickAction()).performClick(); see("Verbindungen suchen")
    c.runOnUiThread { c.activity.onBackPressedDispatcher.onBackPressed() }; see("Nur meine") }
  @Test fun reiseDunkel() { ich("#/reise", true); see("Meine Abos"); shot("re-leer-dunkel") }
  @Test fun einfuehrung() { s.tourSeen = false; ich("#/"); see("Willkommen bei Komposition"); shot("to-0"); tap("Zeig mir die App"); see("Mit dem Plus einchecken"); shot("to-1"); for (n in 2..6) { tap("Weiter"); see(listOf("Unterwegs live dabei", "Fahrzeuge sammeln", "Die Schweiz freifahren", "Mit deinen Kollegen", "Und noch mehr")[n - 2]); shot("to-$n") }; c.onNodeWithContentDescription("Schritt zurück").performClick(); see("Mit deinen Kollegen"); tap("Weiter"); see("Und noch mehr"); tap("Weiter"); see("Jetzt bist du dran"); shot("to-7"); assertFalse(s.tourSeen)
    tap("Träwelling verbinden"); see("Angemeldet als"); logged("POST /rest/v1/tour_seen"); gone("Jetzt bist du dran") }
  @Test fun einfuehrungNochmals() { ich("#/einstellungen", true); see("Angemeldet als"); tap("Einführung ansehen"); see("Willkommen bei Komposition"); tap("Zeig mir die App"); see("Mit dem Plus einchecken"); shot("to-1-dunkel"); tap("Überspringen"); gone("Mit dem Plus einchecken"); see("Angemeldet als") }
  @Test fun nachholen() { verbunden(); s.fill(false); s.find(6)!!.getJSONObject("details").put("trwlredo", "777"); start(); see("Check-in bei Träwelling nachgeholt"); assertEquals(1, s.status.size) }
  @Test fun traewellingImKontoSpeichern() { ctx.getSharedPreferences("speicher", 0).edit().putString("komposition-trwl", """{"access":"tok-1","refresh":"ref-1","exp":4102444800000,"user":"testperson"}""").commit(); s.fill(false); start(); see("Träwelling im Konto speichern"); shot("feed-trwl"); tap("Speichern"); logged("POST /rest/v1/trwl_link", "testperson"); gone("Träwelling im Konto speichern") }

  /** Seitenwechsel mit Bewegung: Bilder mittendrin, danach muss alles stimmen */
  private fun film(name: String, vararg ms: Long) { var t = 0L; ms.forEach { c.mainClock.advanceTimeBy(it - t); t = it; if (bilder.isNotEmpty()) { File(bilder).mkdirs(); File(bilder, "$name-$it.png").outputStream().use { o -> val v = c.activity.window.decorView; val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); c.runOnUiThread { v.draw(android.graphics.Canvas(b)) }; b.compress(Bitmap.CompressFormat.PNG, 100, o) } } } }
  private fun bis(t: String) { val end = System.currentTimeMillis() + 15_000; while (c.onAllNodesWithText(t, substring = true).fetchSemanticsNodes().isEmpty()) { if (System.currentTimeMillis() > end) error("fehlt: $t"); c.mainClock.advanceTimeBy(50); Thread.sleep(20) } }
  private fun klick(m: SemanticsMatcher) { c.onAllNodes(m).onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick) }
  @Test fun bewegung() { Settings.Global.putFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f); s.fill(); c.mainClock.autoAdvance = false; start(); bis("Oberdeck!"); c.mainClock.advanceTimeBy(1500)
    klick(hasClickAction() and hasText("Rapperswil", substring = true)); film("bw-auf", 32, 120, 240, 400, 900); bis("Kommentare"); c.mainClock.advanceTimeBy(800); film("bw-auf-fertig", 16)
    // an der Kopfzeile ziehen: Seite bleibt, zurück geht es mit dem Knopf
    c.onNodeWithText("Fahrt").performTouchInput { down(center); repeat(20) { moveBy(Offset(0f, 30f), 30) }; up() }; c.mainClock.advanceTimeBy(1000); c.onNodeWithText("Fahrt").assertExists(); assertTrue(c.onAllNodesWithText("Kommentare").fetchSemanticsNodes().isNotEmpty())
    klick(hasContentDescription("Zurück")); film("bw-zu", 32, 120, 240, 900); bis("Oberdeck!"); assertTrue(c.onAllNodesWithText("Kommentare").fetchSemanticsNodes().isEmpty())
    klick(hasClickAction() and hasText("Ich")); film("bw-tab", 32, 100, 200, 400); bis("Ich"); c.mainClock.advanceTimeBy(400); film("bw-ich", 100, 500, 2000) }
  /** Seite wächst aus der angetippten Karte und kehrt dorthin zurück */
  @Test fun bewegungKarte() { Settings.Global.putFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f); s.fill(); c.mainClock.autoAdvance = false; start(); bis("Oberdeck!"); c.mainClock.advanceTimeBy(1500)
    c.onAllNodes(hasClickAction() and hasText("vor 12 Min", substring = true)).onFirst().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); film("bk-auf", 32, 80, 140, 220, 320, 600); bis("Kommentare"); c.mainClock.advanceTimeBy(900)
    klick(hasContentDescription("Zurück")); film("bk-zu", 32, 80, 140, 220, 320, 420, 700); bis("Oberdeck!"); assertTrue(c.onAllNodesWithText("Kommentare").fetchSemanticsNodes().isEmpty())
    klick(hasText("Rangliste") and hasClickAction()); film("bk-rang", 32, 120, 240); bis("30 Tage") }

  /** Kleines Handy mit grosser Schrift und Querformat: alle Hauptseiten gehen auf */
  private fun rundgang(n: String) { s.fill(); start(); see("Deine Fahrt läuft"); shot("$n-feed"); val weg = mutableListOf("Rangliste" to "30 Tage", "Fahrzeuge" to "Meine (", "Ich" to "Profil bearbeiten"); weg.forEach { (t, x) -> tap(t); see(x); shot("$n-" + t.lowercase()) }
    c.onAllNodesWithContentDescription("Einstellungen").onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); see("Angemeldet als"); shot("$n-einstellungen"); c.onNodeWithContentDescription("Live: deine Fahrt läuft").performClick(); see("Nächster Halt"); shot("$n-live") }
  @Config(qualifiers = "w320dp-h640dp-xhdpi") @Test fun kleinUndGross() { org.robolectric.RuntimeEnvironment.setFontScale(1.5f); rundgang("gr") }
  /** Vorlesefunktion: Jeder Knopf und jedes Feld auf der Seite sagt, was es ist (Links im Fliesstext nennt der Text selbst) */
  private fun stumm(wo: String): List<String> { c.waitForIdle(); val K = androidx.compose.ui.semantics.SemanticsProperties; val A = androidx.compose.ui.semantics.SemanticsActions
    fun sagt(n: androidx.compose.ui.semantics.SemanticsNode): Boolean = listOf(K.Text, K.ContentDescription).any { k -> n.config.getOrElseNullable(k) { null }?.any { it.toString().isNotBlank() } == true } || n.config.getOrElseNullable(K.EditableText) { null }?.isNotBlank() == true || n.children.any { sagt(it) }
    return c.onAllNodes(hasClickAction()).fetchSemanticsNodes().filter { !sagt(it) && it.config.none { x -> x.key.name == "LinkTestMarker" } }.map { "$wo: ohne Beschriftung ${it.size} bei ${it.positionInRoot} ${it.config.map { x -> x.key.name }}, darüber: ${it.parent?.config?.getOrElseNullable(K.Text) { null }}, daneben: ${it.parent?.children?.flatMap { x -> x.config.getOrElseNullable(K.Text) { null } ?: emptyList() }?.joinToString()?.take(200)}" } }
  @Test fun vorlesen() { val M = mutableListOf<String>(); s.fill(); start(); see("Deine Fahrt läuft"); M += stumm("Feed")
    listOf("Rangliste" to "30 Tage", "Karte" to "Unterwegs", "Fahrzeuge" to "Meine (", "Ich" to "Profil bearbeiten").forEach { (t, x) -> tap(t); see(x); M += stumm(t) }
    c.onAllNodesWithContentDescription("Einstellungen").onLast().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); see("Angemeldet als"); M += stumm("Einstellungen")
    c.onNodeWithContentDescription("Live: deine Fahrt läuft").performClick(); see("Nächster Halt"); M += stumm("Live"); assertTrue(M.joinToString("\n"), M.isEmpty()) }
  @Test fun vorlesenFahrt() { s.fill(); start(at = "#/fahrt/6"); see("Mit Mia"); val M = stumm("Fahrt").toMutableList(); tap("Bearbeiten"); see("Baureihe"); M += stumm("Bearbeiten"); assertTrue(M.joinToString("\n"), M.isEmpty()) }
  @Test fun vorlesenTafel() { tafel(); val M = stumm("Abfahrten"); assertTrue(M.joinToString("\n"), M.isEmpty()) }
  @Config(qualifiers = "w800dp-h360dp-land-xhdpi") @Test fun quer() = rundgang("qu")
  @Config(qualifiers = "w320dp-h640dp-xhdpi") @Test fun kleinMehr() { org.robolectric.RuntimeEnvironment.setFontScale(1.5f); ich("#/ich"); see("Profil bearbeiten"); tap("Statistik"); see("Überblick"); shot("gm-stat"); k?.close(); }
  @Config(qualifiers = "w320dp-h640dp-xhdpi") @Test fun kleinKosten() { org.robolectric.RuntimeEnvironment.setFontScale(1.5f); ich("#/kosten"); see("Abos"); shot("gm-kosten"); rolle("Billett"); shot("gm-kosten2") }
  @Config(qualifiers = "w320dp-h640dp-xhdpi") @Test fun kleinFahrt() { org.robolectric.RuntimeEnvironment.setFontScale(1.5f); s.fill(); start(at = "#/fahrt/3"); see("Kommentare"); shot("gm-fahrt") }

  // ---- Update der bisherigen App (bis 2.5) auf 3.0 ----
  private val token = "sb-yxqvgmqafgfdzpvdlvhe-auth-token"
  @Test fun uebernahme() { s.fill(false); val alt = JSONObject().put("l", JSONObject().put(token, s.session.toString()).put("gibts", "alt")).put("k", JSONObject().put("probe", "{\"a\":1}"))
    val p = ctx.getSharedPreferences("speicher", 0); p.edit().putString("gibts", "neu").commit(); assertTrue(Uebernahme.ablegen(ctx, alt)); assertEquals("neu", p.getString("gibts", "")); assertEquals("{\"a\":1}", Kern.datei(ctx, "probe").readText())
    start(login = false); see("Oberdeck!") }
  @Test fun uebernahmeFrisch() = runBlocking { Uebernahme.wennNoetig(ctx); assertTrue(ctx.getSharedPreferences("app", 0).getBoolean("uebernommen", false)) }
  /** Ohne Antwort aus dem alten Speicher geht es trotzdem weiter, der nächste Start versucht es nochmals */
  @Test fun uebernahmeOhneAntwort() { File(ctx.applicationInfo.dataDir, "app_webview").mkdirs(); s.fill(false); kern = Kern(ctx, s.client(), ort) { Uebernahme.wennNoetig(ctx) }; k = kern; c.setContent { Rahmen(false) { App(kern, null) } }
    c.waitUntilAtLeastOneExists(hasText("Jede Fahrt festhalten."), 25_000); val p = ctx.getSharedPreferences("app", 0); assertFalse(p.getBoolean("uebernommen", false)); assertEquals(1, p.getInt("versuche", 0)) }
  @Test fun linkEinladung() { start(login = false); see("Jede Fahrt festhalten."); kern.send("link", JSONObject().put("url", WEB + "?einladung=abc-1")); see("Du bist eingeladen") }
  @Test fun linkMitglied() { s.fill(false); start(); see("Oberdeck!"); kern.send("link", JSONObject().put("url", WEB + "?einladung=abc-1#access_token=x&refresh_token=y")); view("shell"); see("Oberdeck!"); assertNull(ctx.getSharedPreferences("speicher", 0).getString("einladung", null)) }
  /** Links: Startseite gehört der App, die Datei zum Laden und Seiten für den Browser nicht */
  @Test fun linksAnDieApp() { val pm = ctx.packageManager; val u = { x: String -> pm.queryIntentActivities(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(x)).addCategory(android.content.Intent.CATEGORY_BROWSABLE), 0).any { it.activityInfo.packageName == ctx.packageName } }
    listOf(WEB, WEB + "#/fahrt/3", WEB + "?einladung=x", WEB + "index.html#/", WEB.dropLast(1)).forEach { assertTrue(it, u(it)) }; listOf(WEB + "app/komposition.apk", "https://jao101.github.io/", "https://example.org/komposition/").forEach { assertFalse(it, u(it)) }
    assertEquals("https", imBrowser(android.net.Uri.parse(WEB + "#/datenschutz")).selector!!.data!!.scheme); assertNull(imBrowser(android.net.Uri.parse("https://transitous.org/")).selector) }
  @Test fun linkSeite() { val u = { x: String -> android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(x)) }; assertEquals("#/fahrt/3", MainActivity.seite(u(WEB + "#/fahrt/3"))); assertNull(MainActivity.seite(u(WEB + "?einladung=x"))); assertNull(MainActivity.seite(u("https://example.org/#/fahrt/3"))) }
  private fun version(json: String) = okhttp3.OkHttpClient.Builder().addInterceptor { okhttp3.Response.Builder().request(it.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("OK").body(okhttp3.ResponseBody.create(null, json)).build() }.build()
  /** Knopf «Nach Update suchen»: ohne Netz, nichts Neues, neue Version */
  @Test fun updateSuchen() { var json: String? = null; val http = okhttp3.OkHttpClient.Builder().addInterceptor { okhttp3.Response.Builder().request(it.request()).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("OK").body(okhttp3.ResponseBody.create(null, json ?: throw java.io.IOException("Kein Netz"))).build() }.build(); val neu = Neu(ctx, http, 8)
    s.fill(false); ctx.getSharedPreferences("speicher", 0).edit().putString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s.session.toString()).commit(); kern = Kern(ctx, s.client(), ort); k = kern
    c.setContent { Rahmen(false) { androidx.compose.runtime.CompositionLocalProvider(LocalNeu provides neu) { App(kern, null, Kacheln(s.client()), "#/einstellungen") } } }
    see("Nach Update suchen"); rolle("Nach Update suchen"); tap("Nach Update suchen"); see("Suche hat nicht geklappt"); json = """{"code":8,"name":"3.0"}"""; tap("Nach Update suchen"); see("Du hast die neuste Version."); shot("ei-update")
    json = """{"code":9,"name":"3.1"}"""; tap("Nach Update suchen"); see("Version 3.1 ist da."); see("Aktualisieren"); gone("Nach Update suchen") }
  /** Nach 10 Minuten wird wieder gefragt, die Meldung kommt aber höchstens einmal pro Stunde */
  @Test fun updateAlleZehnMinuten() { var fragen = 0; val l = ArrayList<Toast>(); val h = version("""{"code":9,"name":"3.1"}"""); val n = Neu(ctx, okhttp3.OkHttpClient.Builder().addInterceptor { fragen++; h.newCall(it.request()).execute() }.build(), 8)
    fun min(m: Long) = org.robolectric.shadows.ShadowSystemClock.advanceBy(java.time.Duration.ofMinutes(m))
    fun los() = runBlocking { n.pruefen { l += it } }
    los(); min(9); los(); assertEquals(1, fragen); min(2); los(); assertEquals(2, fragen); assertEquals(1, l.size); min(60); los(); assertEquals(3, fragen); assertEquals(2, l.size) }
  @Test fun neueVersion() { val l = ArrayList<Toast>(); val n = Neu(ctx, version("""{"code":9,"name":"3.1","news":"Neues"}"""), 8); runBlocking { n.pruefen { l += it }; n.pruefen { l += it } }; assertEquals(1, l.size); assertEquals("App-Version 3.1 ist da.", l[0].text); assertEquals("3.1", n.da.value)
    s.fill(false); ctx.getSharedPreferences("speicher", 0).edit().putString(token, s.session.toString()).commit(); kern = Kern(ctx, s.client(), ort); k = kern; c.setContent { Rahmen(false) { androidx.compose.runtime.CompositionLocalProvider(LocalNeu provides n) { App(kern, null, null, "#/einstellungen") } } }; see("Version 3.1 ist da."); c.onNodeWithText("Aktualisieren").assertExists() }
  @Test fun aktualisiert() { ctx.getSharedPreferences("app", 0).edit().putInt("version", 7).commit(); val l = ArrayList<Toast>(); val n = Neu(ctx, version("""{"code":8,"name":"3.0","news":"Neues"}"""), 8); runBlocking { n.pruefen { l += it }; n.pruefen { l += it } }; assertEquals(1, l.size); assertTrue(l[0].text.startsWith("Aktualisiert auf")); assertTrue(l[0].text.endsWith(": Neues")); assertEquals("", n.da.value) }

  // ---- Flackern: jedes Bild der Seitenwechsel aufnehmen; keines darf stark von seinen beiden Nachbarn abweichen, wenn diese gleich sind ----
  private fun blitzer(name: String): List<String> { val v = c.activity.window.decorView; val b = Bitmap.createBitmap(v.width / 6, v.height / 6, Bitmap.Config.ARGB_8888); val cv = android.graphics.Canvas(b).apply { scale(1 / 6f, 1 / 6f) }
    val l = List(48) { val t = System.nanoTime(); c.mainClock.advanceTimeBy(16); c.runOnUiThread { v.draw(cv) }; val r = 16 - (System.nanoTime() - t) / 1_000_000; if (r > 0) Thread.sleep(r); IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) } }
    val fern = { p: Int, q: Int -> maxOf(kotlin.math.abs((p shr 16 and 255) - (q shr 16 and 255)), kotlin.math.abs((p shr 8 and 255) - (q shr 8 and 255)), kotlin.math.abs((p and 255) - (q and 255))) }
    return (1 until l.size - 1).mapNotNull { i -> val n = l[i].indices.count { fern(l[i - 1][it], l[i + 1][it]) <= 8 && fern(l[i][it], l[i - 1][it]) > 16 }; val k = n * 100 / l[i].size; if (k >= 5) "$name Bild $i: $k %" else null } }
  @Test fun flackern() { Settings.Global.putFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f); s.fill(); c.mainClock.autoAdvance = false; start(); bis("Oberdeck!"); val f = ArrayList<String>(); val zu = { t: String -> klick(hasClickAction() and hasText(t)); f += blitzer(t) }
    c.onAllNodes(hasClickAction() and hasText("vor 12 Min", substring = true)).onFirst().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); f += blitzer("Fahrt"); klick(hasContentDescription("Zurück")); f += blitzer("Zurück")
    zu("Rangliste"); zu("Karte"); zu("Fahrzeuge"); zu("Ich"); zu("Karte"); zu("Feed"); assertTrue(f.joinToString(), f.isEmpty()) }
  @Test fun symbol() { val b = Bitmap.createBitmap(432, 432, Bitmap.Config.ARGB_8888); val i = ctx.getDrawable(R.mipmap.ic_launcher) as android.graphics.drawable.AdaptiveIconDrawable; val cv = android.graphics.Canvas(b); listOf(i.background, i.foreground).forEach { it.setBounds(0, 0, 432, 432); it.draw(cv) }
    if (bilder.isNotEmpty()) File(bilder, "symbol.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    assertEquals("Logo weiss", 0xFFFFFFFF.toInt(), b.getPixel(163, 230)); assertEquals("Grund nachtblau", 0xFF2B3C60.toInt(), b.getPixel(330, 216)) }

  // ---- Mitteilungen von anderen ----
  private fun warte(t: String, f: () -> Boolean) = try { c.waitUntil(8_000) { f() } } catch (e: ComposeTimeoutException) { fail(t + " " + s.geraete + " " + s.log.takeLast(4)) }
  private fun erlaubt() = org.robolectric.Shadows.shadowOf(ctx.getSystemService(android.app.NotificationManager::class.java)).setNotificationsEnabled(true)
  private fun prefs() = s.geraete.getJSONObject(0).getJSONObject("prefs")
  private fun speichern(e: String) = kern.send("pushSave", JSONObject().put("endpoint", e).put("p256dh", "p").put("auth", "a"))
  @Test fun mitteilungenVonSelbst() { s.fill(false); val l = ArrayList<String>(); start(at = "#/einstellungen"); val j = kotlinx.coroutines.GlobalScope.launch(kotlinx.coroutines.Dispatchers.Unconfined) { kern.push.collect { l += it } }; see("Angemeldet als"); erlaubt()
    runBlocking { repeat(3) { launch { kern.call("pushCheck") } } }; warte("anmelden") { l.isNotEmpty() }; runBlocking { kern.call("pushCheck") }; Thread.sleep(300); assertEquals("nur einmal pro Start, auch gleichzeitig", listOf("ein:" + s.VAPID), l)
    speichern("https://fcm/1"); warte("gespeichert") { s.geraete.length() == 1 }; prefs().let { assertTrue(it.getBoolean("checkin") && it.getBoolean("social") && it.getBoolean("sx") && it.getBoolean("plan")); assertFalse("die eigene Fahrt zeigt die App selbst", it.getBoolean("live") || it.getBoolean("ticker")) }
    see("Kollegen"); shot("mitteilungen"); c.onNode(hasText("Kollegen") and hasClickAction()).performScrollTo().performClick(); warte("Kollegen aus") { !prefs().getBoolean("checkin") && !prefs().getBoolean("social") && prefs().getBoolean("sx") }
    speichern("https://fcm/2"); warte("neue Adresse ersetzt die alte") { s.geraete.length() == 1 && s.geraete.getJSONObject(0).getString("endpoint") == "https://fcm/2" }
    c.onNode(hasText("Störungen") and hasClickAction()).performScrollTo().performClick(); warte("Störungen aus") { !prefs().getBoolean("sx") && prefs().getBoolean("plan") }
    c.onNode(hasText("Gespeicherte Reisen") and hasClickAction()).performScrollTo().performClick(); warte("alles aus") { s.geraete.length() == 0 && l.last() == "aus" }; j.cancel() }
  @Test fun mitteilungenAnderesGeraet() { s.fill(false); s.geraete.put(JSONObject().put("endpoint", "https://browser")); val l = ArrayList<String>(); start(at = "#/einstellungen"); val j = kotlinx.coroutines.GlobalScope.launch(kotlinx.coroutines.Dispatchers.Unconfined) { kern.push.collect { l += it } }; see("Angemeldet als"); erlaubt()
    runBlocking { kern.call("pushCheck") }; assertTrue("nicht ungefragt doppelt", l.isEmpty()); see("Sonst kommt alles doppelt"); c.onNode(hasText("Kollegen") and hasClickAction()).performScrollTo().performClick(); warte("eingeschaltet") { l.size == 1 && l[0].startsWith("ein:") }
    speichern("https://fcm/1"); warte("beide") { s.geraete.length() == 2 }; tap("Abmelden"); see("bleibst du angemeldet."); tap("Abmelden"); warte("nur das eigene Gerät weg") { s.geraete.length() == 1 && s.geraete.getJSONObject(0).getString("endpoint") == "https://browser" }; j.cancel() }
  // Von selbst fragen (kern/mitteilungen.js): höchstens eine Frage aufs Mal, zwei insgesamt
  private fun horch(f: kotlinx.coroutines.flow.Flow<String>) = java.util.concurrent.CopyOnWriteArrayList<String>().also { l -> kotlinx.coroutines.GlobalScope.launch(kotlinx.coroutines.Dispatchers.Unconfined) { f.collect { l += it } } }
  private fun perm(ok: Boolean, asked: Boolean) = runBlocking { kern.call("notePerm", JSONObject().put("ok", ok).put("asked", asked)) }
  private fun einsteigen() { tap("Winterthur"); see("Wo steigst du aus?"); tap("Meilen"); see("Nur für mich sichtbar"); tap("Einchecken"); logged("POST /rest/v1/trips", "Meilen") }
  @Test fun fragenErst() { s.fill(false); start(); val e = horch(kern.erlaubnis); perm(false, false); warte("Android-Frage") { e.toList() == listOf("erste") }; perm(false, true); Thread.sleep(1500); c.waitForIdle(); assertEquals("nur einmal", listOf("erste"), e.toList()) }
  @Test fun fragenNachEinfuehrung() { s.fill(false); s.tourSeen = false; start(); val e = horch(kern.erlaubnis); perm(false, false); see("Willkommen bei Komposition"); Thread.sleep(1500); c.waitForIdle(); assertTrue("nicht über der Einführung", e.isEmpty()); tap("Überspringen"); warte("danach") { e.toList() == listOf("erste") } }
  @Test fun fragenNachCheckin() { ctx.getSharedPreferences("speicher", 0).edit().putString("komp-loc", "0").commit(); tafel(); val e = horch(kern.erlaubnis); perm(false, true); einsteigen(); see("Fahrt auf dem Sperrbildschirm?"); c.onNodeWithText("Eingecheckt", substring = true).assertDoesNotExist(); shot("frage-checkin"); tap("Erlauben"); warte("nochmals") { e.toList() == listOf("nochmals") }; assertEquals("1", ctx.getSharedPreferences("speicher", 0).getString("komp-app-frage", "")) }
  @Test fun fragenNieMehr() { ctx.getSharedPreferences("speicher", 0).edit().putString("komp-loc", "0").putString("komp-app-frage", "1").commit(); tafel(); perm(false, true); einsteigen(); see("Fahrt-Details"); Thread.sleep(5500); c.waitForIdle(); c.onNodeWithText("Fahrt auf dem Sperrbildschirm?").assertDoesNotExist() }
  @Test fun fragenNurEine() { tafel(); perm(false, true); einsteigen(); see("Standort während der Fahrt teilen?"); tap("Nein"); Thread.sleep(5500); c.waitForIdle(); c.onNodeWithText("Fahrt auf dem Sperrbildschirm?").assertDoesNotExist() }
  @Test fun wechselnInDieApp() { s.fill(false); listOf("https://fcm.googleapis.com/alt", "https://web.push.apple.com/x").forEach { s.geraete.put(JSONObject().put("endpoint", it)) }; start(); val l = horch(kern.push); perm(true, true); see("Mitteilungen neu in der App empfangen?"); shot("frage-wechseln"); assertTrue(l.isEmpty()); tap("Wechseln"); warte("anmelden") { l.size == 1 }
    assertEquals("alte erst weg, wenn die App angemeldet ist", 2, s.geraete.length()); speichern("https://fcm.googleapis.com/neu"); warte("Chrome weg, iPhone bleibt") { (0 until s.geraete.length()).map { s.geraete.getJSONObject(it).getString("endpoint") }.toSet() == setOf("https://web.push.apple.com/x", "https://fcm.googleapis.com/neu") }; see("Mitteilungen kommen jetzt in der App") }
  @Test fun soLassen() { s.fill(false); s.geraete.put(JSONObject().put("endpoint", "https://fcm.googleapis.com/alt")); start(); val l = horch(kern.push); perm(true, true); see("Mitteilungen neu in der App empfangen?"); tap("So lassen"); Thread.sleep(400); perm(true, true); runBlocking { kern.call("noteStart") }; Thread.sleep(600); c.waitForIdle(); c.onNodeWithText("Mitteilungen neu in der App empfangen?").assertDoesNotExist(); assertTrue(l.isEmpty()); assertEquals(1, s.geraete.length()) }
  @Test fun nurIphone() { s.fill(false); s.geraete.put(JSONObject().put("endpoint", "https://web.push.apple.com/x")); start(); val l = horch(kern.push); perm(true, true); warte("ohne Frage an") { l.size == 1 }; c.onNodeWithText("Mitteilungen neu in der App empfangen?").assertDoesNotExist() }
  // Abos, Preise und Merker im Konto (js/konto.js)
  private fun abos(kl: String, ga: Boolean) = JSONObject().put("kl", kl).put("ga", ga).put("ht", !ga).put("night", false).put("routes", JSONArray())
  @Test fun kontoNeuesGeraet() { s.fill(false); s.konto = JSONObject().put("abos", abos("1", true)); start(at = "#/kosten"); see("GA · 1. Klasse") }
  @Test fun kontoFragt() { ctx.getSharedPreferences("speicher", 0).edit().putString("komp-abos", abos("2", false).toString()).commit(); s.fill(false); s.konto = JSONObject().put("abos", abos("1", true)); start(); perm(false, false); val e = horch(kern.erlaubnis); see("Welche Abos stimmen?"); shot("frage-abos"); assertTrue("nur eine Frage aufs Mal", e.isEmpty()); tap("Die aus dem Konto"); see("Gespeichert")
    warte("danach Android") { e.toList() == listOf("erste") }; assertTrue(s.konto!!.getJSONObject("abos").getBoolean("ga")); c.waitUntil(8_000) { JSONObject(ctx.getSharedPreferences("speicher", 0).getString("komp-abos", "{}")!!).optBoolean("ga") } }
  @Test fun aktualisieren() { s.fill(false); start(); see("Oberdeck!"); shot("feed-aktualisieren"); s.find(3)!!.let { it.put("note", "Ganz neu"); it.getJSONObject("details").put("note", "Ganz neu"); s.touch(it) }; c.onNodeWithContentDescription("Aktualisieren").performClick(); see("Aktualisiert"); see("Ganz neu") }
  @Test fun mitteilungZeigen() { erlaubt(); Mitteilung.zeigen(ctx, JSONObject("""{"title":"Mia hat kommentiert","body":"«Oberdeck!»\nBern → Zürich HB","url":"./#/fahrt/3","tag":"comment-3","av":"Mia","acts":[["Antworten","./#/fahrt/3"]]}"""))
    Mitteilung.zeigen(ctx, JSONObject("""{"title":"Morgen: Einschränkung","body":"Ab 22:00.","url":"./#/stoerungen","tag":"sxp-1","tile":["ab","22:00","warn"]}"""))
    val l = ctx.getSystemService(android.app.NotificationManager::class.java).activeNotifications.associateBy { it.tag }; assertEquals(setOf("comment-3", "sxp-1"), l.keys); val n = l["comment-3"]!!.notification; assertEquals("kollegen", n.channelId); assertEquals("Antworten", n.actions[0].title); assertEquals("stoerung", l["sxp-1"]!!.notification.channelId)
    assertEquals("#/fahrt/3", MainActivity.seite(org.robolectric.Shadows.shadowOf(n.contentIntent).savedIntent)); if (bilder.isNotEmpty()) l.forEach { (k, x) -> val i = x.notification.getLargeIcon().loadDrawable(ctx) as android.graphics.drawable.BitmapDrawable; File(bilder, "kachel-$k.png").outputStream().use { i.bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) } } }
  @Test fun absturz() { assertNull(Absturz.holen(ctx)); val alt = Thread.getDefaultUncaughtExceptionHandler(); var weiter = false; Thread.setDefaultUncaughtExceptionHandler { _, _ -> weiter = true }; Absturz.merken(ctx); Thread.getDefaultUncaughtExceptionHandler()!!.uncaughtException(Thread.currentThread(), IllegalStateException("kaputt", RuntimeException("tief"))); Thread.setDefaultUncaughtExceptionHandler(alt); assertTrue(weiter)
    s.fill(false); start(); see("Die App ist abgestürzt"); shot("absturz"); tap("Bericht teilen"); c.waitForIdle(); val i = org.robolectric.Shadows.shadowOf(ctx as Application).nextStartedActivity.getParcelableExtra<android.content.Intent>(android.content.Intent.EXTRA_INTENT)!!; val t = i.getStringExtra(android.content.Intent.EXTRA_TEXT)!!
    assertTrue(t, t.contains("IllegalStateException: kaputt") && t.contains("Ursache: java.lang.RuntimeException: tief")); assertNull("nur einmal", Absturz.holen(ctx)) }
}
