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

  private fun start(login: Boolean = true, dark: Boolean = false, at: String = "#/") {
    if (login) ctx.getSharedPreferences("speicher", 0).edit().putString("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s.session.toString()).commit()
    kern = Kern(ctx, s.client()); k = kern; c.setContent { Rahmen(dark) { App(kern, null, Kacheln(s.client()), at) } }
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
}
