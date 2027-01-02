package io.github.jao101.komposition

import java.time.Instant
import java.util.concurrent.CopyOnWriteArrayList
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject

const val ME = "11111111-1111-4111-8111-111111111111"
const val MIA = "22222222-2222-4222-8222-222222222222"
const val TIM = "33333333-3333-4333-8333-333333333333"

/** Nachgebildete Datenbank wie in tests/e2e/run.mjs, alle Personen und Fahrten erfunden */
class Server(val now: Long = System.currentTimeMillis()) : Interceptor {
  @Volatile var down = false; @Volatile var member = true; @Volatile var password = "richtig-lang"
  val log = CopyOnWriteArrayList<String>(); val hosts = CopyOnWriteArrayList<String>()
  val trips = JSONArray(); val likes = JSONArray(); val comments = JSONArray(); val follows = JSONArray(); val marken = java.util.Collections.synchronizedList(ArrayList<String>())
  fun iso(min: Int) = Instant.ofEpochMilli(now + min * 60_000L).toString()
  val prices = JSONArray(); val passes = JSONArray(); private val changed = HashSet<Int>(); private var tickNr = 0
  fun find(id: Int) = (0 until trips.length()).map { trips.getJSONObject(it) }.firstOrNull { it.getInt("id") == id }
  private fun JSONArray.drop(test: (JSONObject) -> Boolean) { for (i in length() - 1 downTo 0) if (test(getJSONObject(i))) remove(i) }
  @Volatile var konto: JSONObject? = null; val geraete = JSONArray(); val VAPID = "B" + "A".repeat(86)
  fun touch(t: JSONObject) { changed += t.getInt("id"); t.put("updated_at", Instant.ofEpochMilli(now + 1000L * ++tickNr).toString()) }
  /** Erfundene Kartenkachel */
  val kachel: ByteArray by lazy { val b = android.graphics.Bitmap.createBitmap(256, 256, android.graphics.Bitmap.Config.ARGB_8888); val c = android.graphics.Canvas(b); c.drawColor(0xFFF2EFE9.toInt()); val p = android.graphics.Paint(); p.color = 0xFFAAD3DF.toInt(); c.drawRect(0f, 150f, 256f, 200f, p); p.color = 0xFFCDEBB0.toInt(); c.drawRect(30f, 20f, 120f, 100f, p); p.color = 0xFFBBBBBB.toInt(); c.drawLine(0f, 0f, 256f, 0f, p); c.drawLine(0f, 0f, 0f, 256f, p); java.io.ByteArrayOutputStream().also { b.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() }
  fun day(d: Int) = Instant.ofEpochMilli(now - d * 86_400_000L).atZone(java.time.ZoneId.of("Europe/Zurich")).toLocalDate().toString()
  private fun stop(n: String, la: Double, lo: Double, t: Int) = JSONObject().put("n", n).put("c", JSONArray(listOf(la, lo))).put("t", iso(t))
  fun trip(id: Int, uid: String, who: String, from: String, to: String, cat: String, nr: String, dep: Int, arr: Int, more: String = "{}", days: Int = 0): JSONObject {
    val m = -days * 1440
    val t = JSONObject("""{"vehicle_type":"","vehicle_numbers":[],"delay_min":0,"km":33,"operator":"SBB","note":"","is_private":false,"event_id":null,"route":null,"points":9,"details":{},"previous_id":null}""")
      .put("id", id).put("user_id", uid).put("rider", who).put("from_station", from).put("to_station", to).put("category", cat).put("train", nr).put("dep", iso(dep + m)).put("arr", iso(arr + m)).put("traveled_on", day(days)).put("created_at", iso(dep + m)).put("updated_at", iso(dep + m))
      .put("stops", JSONArray(listOf(stop(from, 47.2249, 8.8167, dep + m), stop("Meilen", 47.2699, 8.6436, (dep + arr) / 2 + m), stop(to, 47.3779, 8.5403, arr + m))))
    JSONObject(more).let { o -> o.keys().forEach { t.put(it, o.get(it)) } }; trips.put(t); return t
  }
  /** Gespeicherte Reise Rapperswil SG → Winterthur, erster Zug in 4 Min. */
  fun reise() { fun p(n: String, la: Double, lo: Double) = JSONObject().put("n", n).put("c", JSONArray(listOf(la, lo)))
    plans.put(JSONObject().put("id", 300).put("user_id", ME).put("from_station", "Rapperswil SG").put("to_station", "Winterthur").put("dep", iso(4)).put("arr", iso(66)).put("created_at", iso(-90)).put("legs", JSONArray().put(JSONObject().put("cat", "S").put("num", "7").put("name", "7").put("from", p("Rapperswil SG", 47.2249, 8.8167)).put("to", p("Winterthur", 47.5003, 8.7238)).put("dep", iso(4)).put("arr", iso(66)).put("pl", "3")))) }
  /** Reise mit Umstieg: S 7 (in 4 Min., +2, neues Gleis) nach Winterthur, 5 Min. später weiter; dazu eine in 5 Tagen */
  fun reiseLang() { fun leg(a: String, ai: String, b: String, bi: String, d: Int, e: Int, more: String) = JSONObject(more).put("from", JSONObject().put("n", a).put("id", ai)).put("to", JSONObject().put("n", b).put("id", bi)).put("dep", iso(d)).put("arr", iso(e)).put("operator", "SBB")
    fun plan(id: Int, a: String, b: String, d: Int, e: Int, vararg l: JSONObject) = plans.put(JSONObject().put("id", id).put("user_id", ME).put("from_station", a).put("to_station", b).put("dep", iso(d)).put("arr", iso(e)).put("created_at", iso(-90)).put("legs", JSONArray(l.toList())))
    plan(310, "Rapperswil SG", "St. Gallen", 4, 110, leg("Rapperswil SG", "8503110", "Winterthur", "8506000", 4, 66, """{"category":"S","number":"7","line":"7","name":"018731","dir":"Winterthur","pl":"1","plArr":"5"}"""), leg("Winterthur", "8506000", "St. Gallen", "8506302", 69, 110, """{"category":"IC","number":"1","line":"1","name":"000729","dir":"St. Gallen","pl":"3"}"""))
    plan(311, "St. Gallen", "Bern", 7200, 7330, leg("St. Gallen", "8506302", "Bern", "8507000", 7200, 7330, """{"category":"IC","number":"1","line":"1","name":"000730","dir":"Genève-Aéroport"}""")) }
  /** Wie auf der Website: laufende Fahrt, zwei Kollegen unterwegs, ältere Fahrten */
  fun fill(live: Boolean = true) = apply {
    if (live) { trip(9, ME, "Dilan", "Rapperswil", "Zürich HB", "S", "18566", -12, 28, """{"vehicle_numbers":["514 041"],"delay_min":2}"""); trip(8, MIA, "Mia", "Bern", "Zürich HB", "IC", "1021", -20, 36, """{"vehicle_numbers":["502 015"],"km":95,"delay_min":4}""") }
    trip(3, MIA, "Mia", "Bern", "Zürich HB", "IC", "1021", 0, 58, """{"vehicle_numbers":["502 015"],"vehicle_type":"FV-Dosto","km":95,"points":14,"delay_min":4,"note":"Oberdeck!"}""", 2)
    trip(2, ME, "Dilan", "Zürich HB", "Chur", "IC", "563", 0, 90, """{"vehicle_numbers":["502 015","502 004"],"vehicle_type":"FV-Dosto","km":118,"points":18,"details":{"wagon":"7","class":"2. Klasse"}}""", 3)
    trip(5, TIM, "Tim", "Wetzikon ZH", "Hinwil", "BUS", "850", 0, 15, """{"operator":"VZO","km":6,"points":3}""", 4)
    trip(4, ME, "Dilan", "Neuchâtel, Gare Nord Süd-Eingang", "Lausanne-Flon Metro Ouchy-Richtung", "RE", "33", 0, 180, """{"km":400,"points":20,"delay_min":70}""", 6)
    for (i in 0 until 22) trip(100 + i, if (i % 2 == 0) TIM else ME, if (i % 2 == 0) "Tim" else "Dilan", "Rapperswil", "Zürich HB", "S", "18566", i, 40 + i, days = 12 + i)
    trip(6, ME, "Dilan", "Rapperswil", "Zürich HB", "S", "18566", 0, 40, """{"vehicle_numbers":["514 041"],"vehicle_type":"DTZ","delay_min":3,"note":"Mit Mia","previous_id":5,"details":{"wagon":"3","class":"2. Klasse","checked":true,"tags":["Feierabend"]}}""", 5)
    trip(7, MIA, "Mia", "Rapperswil", "Zürich HB", "S", "18566", 0, 40, """{"vehicle_numbers":["514 041"]}""", 5)
    comments.put(JSONObject().put("id", 2).put("trip_id", 6).put("user_id", ME).put("author", "Dilan").put("body", "Voll heute").put("created_at", iso(-90)))
    likes.put(JSONObject().put("trip_id", 3).put("user_id", TIM)); comments.put(JSONObject().put("id", 1).put("trip_id", 3).put("user_id", TIM).put("author", "Tim").put("body", "Schön").put("created_at", iso(-60)))
  }
  // ---- Live-Seite: Fahrt 9 mit Echtzeit, Gleisen, ausgefallenem Halt, Meldung, Wagen und Anschluss (Fahrt 10, knapp) ----
  val plans = JSONArray()
  @Volatile var echt = JSONObject()
  private fun ruf(n: String, min: Int, late: Int, q: String, qp: String = q, aus: Boolean = false) = JSONObject().put("name", n).put("ref", "x").put("order", 0).put("arr", iso(min)).put("arrEst", iso(min + late)).put("dep", iso(min)).put("depEst", iso(min + late)).put("quay", q).put("quayPlan", qp).put("notServiced", aus)
  private fun lauf(aus: Boolean, vararg c: JSONObject) = JSONObject().put("cancelled", aus).put("deviation", false).put("calls", JSONArray(c.toList())).put("situations", JSONArray())
  fun live(anschluss: Boolean = true, ausfall: Boolean = false, halt: Boolean = false) = apply { fill()
    val t = find(9)!!; t.put("details", JSONObject().put("ojp", JSONObject().put("j", "J9").put("d", day(0))).put("fz", JSONObject().put("evu", "SBBP").put("date", day(0)).put("no", "18566")).put("wpos", 3))
    t.put("stops", JSONArray(listOf(stop("Rapperswil SG", 47.2249, 8.8167, -12), stop("Stäfa", 47.2396, 8.7232, -6), stop("Männedorf", 47.2540, 8.6910, -2), stop("Meilen", 47.2699, 8.6436, 8), stop("Stadelhofen", 47.3664, 8.5485, 22), stop("Zürich HB", 47.3779, 8.5403, 28))))
    val c = lauf(ausfall, ruf("Rapperswil SG", -12, 2, "3"), ruf("Stäfa", -6, 2, "1"), ruf("Männedorf", -2, 2, "1"), ruf("Meilen", 8, 3, "3", "2", halt), ruf("Stadelhofen", 22, 4, "2"), ruf("Zürich HB", 28, 4, "32")); c.getJSONArray("situations").put(JSONObject().put("summary", "Bauarbeiten Zürich HB").put("detail", "Gleisänderungen möglich."))
    echt = JSONObject().put("J9", c).put("J10", lauf(false, ruf("Zürich HB", 36, 0, "7", "5"), ruf("Basel SBB", 90, 0, "4")))
    if (anschluss) trip(10, ME, "Dilan", "Zürich HB", "Basel SBB", "IR", "36", 36, 90, """{"previous_id":9,"details":{"ojp":{"j":"J10","d":"${day(0)}"}}}""").put("stops", JSONArray(listOf(stop("Zürich HB", 47.3779, 8.5403, 36), stop("Basel SBB", 47.5476, 7.5897, 90)))) }
  val hb by lazy { JSONObject().put("stationboard", JSONArray(listOf(ab("IC 3", "IC", "3", "Chur", 38, "7"), ab("S 9", "S", "9", "Uster", 40, "32"), ab("IC 5", "IC", "5", "Lausanne", 47, "16", 2)))) }
  private fun ab(name: String, cat: String, nr: String, to: String, min: Int, pl: String, late: Int = 0) = JSONObject().put("name", name).put("category", cat).put("number", nr).put("operator", "11").put("to", to).put("stop", JSONObject().put("departure", iso(min)).put("platform", pl).put("delay", late).put("prognosis", JSONObject()))
    .put("passList", JSONArray().put(JSONObject().put("station", JSONObject().put("name", "Zürich HB")).put("departure", iso(min)).put("platform", pl)).put(JSONObject().put("station", JSONObject().put("name", to).put("coordinate", JSONObject().put("x", 46.8534).put("y", 9.5290))).put("arrival", iso(min + 50))))
  val hbOrt = JSONObject().put("stations", JSONArray().put(ort("8503000", "Zürich HB", 47.3779, 8.5403, 0)))
  // ---- Fahrplan (erfunden): Rapperswil SG und die Bushaltestelle daneben ----
  private fun ort(id: String, n: String, la: Double, lo: Double, m: Int) = JSONObject().put("id", id).put("name", n).put("coordinate", JSONObject().put("type", "WGS84").put("x", la).put("y", lo)).put("distance", m).put("icon", "train")
  val orte = JSONObject().put("stations", JSONArray().put(ort("8503110", "Rapperswil SG", 47.2249, 8.8167, 40)).put(ort("8576175", "Rapperswil SG, Bahnhof", 47.2252, 8.8171, 120)))
  private fun zug(name: String, cat: String, line: String, no: String, to: String, min: Int, pl: String, vararg halte: Any, more: String = "{}"): JSONObject {
    val P = JSONArray().put(JSONObject().put("station", ort("8503110", "Rapperswil SG", 47.2249, 8.8167, 0)).put("departure", iso(min))); var i = 0
    while (i < halte.size) { val last = i + 4 >= halte.size; P.put(JSONObject().put("station", ort("85${1000 + i}", halte[i] as String, halte[i + 2] as Double, halte[i + 3] as Double, 0)).put("arrival", iso(min + halte[i + 1] as Int)).put("departure", if (last) JSONObject.NULL else iso(min + halte[i + 1] as Int + 1))); i += 4 }
    return JSONObject().put("name", name).put("category", cat).put("number", line).put("trainNumber", no).put("operator", "11").put("to", to).put("passList", P).put("stop", JSONObject().put("departure", iso(min)).put("platform", pl).put("delay", 0).put("prognosis", JSONObject())).also { z -> JSONObject(more).let { o -> o.keys().forEach { k -> if (k == "cancelled") z.put(k, true) else z.getJSONObject("stop").put(k, o.get(k)) } } }
  }
  val fahrplan by lazy { JSONObject().put("stationboard", JSONArray(listOf(
    zug("S 15", "S", "15", "18530", "Niederweningen", -6, "4", "Rüti ZH", 9, 47.2572, 8.8561, "Zürich HB", 36, 47.3779, 8.5403),
    zug("S 7", "S", "7", "18731", "Winterthur", 4, "3", "Jona", 3, 47.2297, 8.8366, "Meilen", 19, 47.2699, 8.6436, "Zürich HB", 36, 47.3779, 8.5403, "Winterthur", 62, 47.5003, 8.7238, more = """{"platformPlan":"1","delay":2}"""),
    zug("S 5", "S", "5", "18545", "Zug", 8, "2", "Uster", 20, 47.3507, 8.7183, "Zug", 70, 47.1736, 8.5151, more = """{"cancelled":true}"""),
    zug("B 991", "B", "991", "", "Jona, Bahnhof", 10, "", "Jona, Bahnhof", 8, 47.2297, 8.8366),
    zug("S 40", "S", "40", "20431", "Einsiedeln", 14, "6", "Pfäffikon SZ", 6, 47.2031, 8.7785, "Einsiedeln", 28, 47.1331, 8.7457))))}
  private fun wagen(pos: Int, nr: Int, typ: String, sec: String, more: String = "{}") = JSONObject("""{"position":$pos,"number":$nr,"vehicleIdentifier":{"typeCodeName":"$typ","evn":"94 85 0 511 0${10 + pos}-0"},"formationVehicleAtScheduledStops":[{"sectors":"$sec","stopPoint":{"name":"Rapperswil SG","uic":8503110},"track":"3","accessToPreviousVehicle":true},{"sectors":"$sec","stopPoint":{"name":"Zürich HB","uic":8503000},"track":"32","accessToPreviousVehicle":true}]}""").put("vehicleProperties", JSONObject(more).put("length", 25))
  @Volatile var formation = JSONObject().put("formations", JSONArray().put(JSONObject().put("formationVehicles", JSONArray(listOf(wagen(1, 0, "Bt", "D", """{"number2class":60}"""), wagen(2, 0, "B", "D,C", """{"numberBikeHooks":8}"""), wagen(3, 0, "AB", "C,B", """{"number1class":30,"number2class":40}"""), wagen(4, 0, "B", "B,A", """{"accessibilityProperties":{"disabledCompartment":true}}"""))))))
  @Volatile var nextId = 500
  // Transitous: die S15, die gerade am Bahnhof Rapperswil vorbeifährt (West nach Ost)
  private fun poly(vararg p: Double): String { val o = StringBuilder(); val last = intArrayOf(0, 0); p.forEachIndexed { i, x -> val n = Math.round(x * 1e5).toInt(); val d = n - last[i % 2]; last[i % 2] = n; var v = if (d < 0) (d shl 1).inv() else d shl 1; while (v >= 0x20) { o.append(((v and 0x1f or 0x20) + 63).toChar()); v = v shr 5 }; o.append((v + 63).toChar()) }; return o.toString() }
  private fun halt(n: String, id: Int, min: Int) = JSONObject().put("name", n).put("stopId", "x_ch:1:sloid:$id:1:1").put("lat", 47.2249).put("lon", 8.8167).put("tz", "Europe/Zurich").put("departure", iso(min)).put("scheduledDeparture", iso(min))
  @Volatile var leer = false
  private fun unterwegs() = if (leer) JSONArray() else JSONArray().put(JSONObject().put("trips", JSONArray().put(JSONObject().put("tripId", "t15").put("routeShortName", "S15"))).put("mode", "METRO").put("from", halt("Rapperswil SG", 3110, -6)).put("to", halt("Rüti ZH", 3111, 6)).put("departure", iso(-6)).put("arrival", iso(6)).put("scheduledDeparture", iso(-6)).put("scheduledArrival", iso(6)).put("realTime", true).put("polyline", poly(47.2249, 8.8067, 47.2249, 8.8267)))
  private fun ganzeFahrt() = JSONObject().put("legs", JSONArray().put(JSONObject().put("from", halt("Schmerikon", 3112, -20)).put("intermediateStops", JSONArray().put(halt("Rapperswil SG", 3110, -6))).put("to", halt("Rüti ZH", 3111, 6))))
  // ---- Karte: Züge (erfundener Fahrplan), Verspätungen, Störungen, geteilter Standort ----
  /** Züge im Ausland (Karte «Züge»): Antwort von map/trips, «voll» = zu viele Fahrten */
  @Volatile var ausland: String? = null
  fun imRuhrgebiet(b: Double = 51.45, l: Double = 7.05) { fun zug(id: String, name: String, mode: String, lat: Double, lon: Double, spaet: Int?) = JSONObject().put("trips", JSONArray().put(JSONObject().put("tripId", id).put("routeShortName", name))).put("mode", mode).put("from", JSONObject().put("name", "Bochum Hbf")).put("to", JSONObject().put("name", "Dortmund Hbf").put("tz", "Europe/Berlin")).put("departure", iso(-10)).put("arrival", iso(10)).put("scheduledDeparture", iso(-10 - (spaet ?: 0))).put("scheduledArrival", iso(10 - (spaet ?: 0))).put("realTime", spaet != null).put("polyline", poly(lat, lon - .1, lat, lon + .1))
    ausland = JSONArray().put(zug("a", "ICE 1541", "HIGHSPEED_RAIL", b, l, 23)).put(zug("b", "RE19 (20000)", "REGIONAL_RAIL", b + .05, l, null)).put(zug("c", "U35", "SUBWAY", b - .05, l, 0)).toString() }
  @Volatile var zuege: String? = null; @Volatile var spaet: String? = null; @Volatile var standorte = JSONArray()
  private val heute = java.time.Instant.ofEpochMilli(now).atZone(java.time.ZoneId.of("Europe/Zurich"))
  /** Seelinie Stäfa – Küsnacht aus dem Bahnnetz (data/netz.json) */
  private fun see(): JSONArray { val a = listOf("Männedorf|Stäfa", "Uetikon|Männedorf", "Meilen|Uetikon", "Feldmeilen Wendeanlage|Meilen", "Herrliberg-Feldmeilen|Feldmeilen Wendeanlage", "Winkel am Zürichsee|Herrliberg-Feldmeilen", "Erlenbach ZH|Winkel am Zürichsee", "Küsnacht ZH|Erlenbach ZH")
    val s = JSONObject(java.io.File("../../data/netz.json").readText()).getJSONArray("s"); val by = (0 until s.length()).map { s.getJSONArray(it) }.associateBy { it.getString(2) + "|" + it.getString(3) }; val out = JSONArray()
    a.forEach { k -> val t = by.getValue(k).getString(4); val p = ArrayList<JSONArray>(); var i = 0; val v = IntArray(2); while (i < t.length) { for (n in 0..1) { var r = 0; var sh = 0; do { val c = t[i++].code - 63; r = r or ((c and 31) shl sh); sh += 5 } while (c >= 32); v[n] += if (r and 1 == 1) (r shr 1).inv() else r shr 1 }; p += JSONArray(listOf(v[0] / 1e5, v[1] / 1e5)) }; p.reversed().forEach { out.put(it) } }; return out }
  /** Drei Züge ab Mitte: IC nach Chur (7 Min. zu spät), S-Bahn, einer fällt aus */
  fun karte() = apply { find(8)?.put("stops", JSONArray(listOf(stop("Bern", 46.949, 7.439, -20), stop("Olten", 47.352, 7.908, 6), stop("Zürich HB", 47.378, 8.540, 36))))
    find(6)!!.put("route", see()); val m = heute.hour * 60 + heute.minute; val mitten = if (m < 60) m + 1440 else m; val tag = if (m < 60) heute.toLocalDate().minusDays(1) else heute.toLocalDate()
    fun z(id: String, nr: String, line: String, cat: Int, to: Int, ziel: String, vor: Int, dauer: Int) = """["$id","$nr","$line",$cat,0,"$ziel",1,${mitten - vor},[0,$to,$dauer,0],"t$nr"]"""
    zuege = """{"v":"1","days":["$tag"],"ops":["SBB"],"cats":["IC","S"],"stops":[["Mitte",46.81,8.225],["Bern",46.949,7.439],["Chur",46.853,9.529]],"geo":{},"trips":[${z("sj:1", "1", "3", 0, 2, "Chur", 20, 60)},${z("sj:2", "2", "7", 1, 1, "Bern", 10, 40)},${z("sj:3", "3", "8", 1, 1, "Bern", 10, 40)}]}"""
    val d = tag.toString().replace("-", ""); spaet = """{"at":1,"v":"1","t":[["$d","sj:1","t1",0,[1,420]],["$d","sj:3","t3",1,[]]]}"""
    standorte = JSONArray().put(JSONObject().put("user_id", MIA).put("trip_id", 8).put("lat", 47.17).put("lon", 7.9).put("acc", 80).put("updated_at", iso(0))) }
  /** Geplante Störungen im Format der stündlichen Datei */
  val geplant by lazy { fun p(id: String, t: String, h: String, lift: Boolean) = JSONObject().put("id", id).put("title", t).put("planned", true).put("resolved", false).put("lift", lift).put("operator", "SBB").put("causeText", if (lift) "" else "Bauarbeiten").put("consequence", if (lift) "" else "Ersatzbusse zwischen Rapperswil und Uster.").put("lines", JSONArray(if (lift) emptyList<String>() else if (id == "a") listOf("S5", "S15") else listOf("RE1"))).put("journeys", JSONArray()).put("from", now - 3_600_000L).put("to", now + 7_200_000L).put("link", if (lift) "" else "https://www.sbb.ch/x")
      .put("stops", JSONArray(listOf(JSONObject().put("n", h).put("u", "")))).put("periods", JSONArray(listOf(JSONArray(listOf(now - 3_600_000L, now + 7_200_000L)))))
    JSONObject().put("list", JSONArray(listOf(p("a", "Einschränkung Rapperswil – Uster", "Rapperswil", false), p("b", "Baustelle Brig", "Brig", false), p("c", "Lift in Brig", "Brig", true)))) }

  // ---- Ich, Fahrzeuge, Kosten: Profile, Pässe und Preise (erfunden) ----
  val fotos = JSONArray(); @Volatile var pruefer = false
  val profiles = JSONArray(); @Volatile var bild = ByteArray(0)
  fun ich() = apply { fill(false); find(6)!!.put("route", see())
    profiles.put(JSONObject().put("user_id", ME).put("bio", "Fährt gerne S7").put("avatar_path", JSONObject.NULL)).put(JSONObject().put("user_id", MIA).put("bio", "Am liebsten im Oberdeck").put("avatar_path", JSONObject.NULL))
    passes.put(JSONObject().put("id", 1).put("user_id", ME).put("name", "Testpass").put("kind", "pass").put("area", "ch").put("price", 60).put("currency", "CHF").put("class", "2. Klasse").put("days", 2).put("starts_on", day(6)).put("ends_on", day(2)))
    find(2)!!.getJSONObject("details").put("ticket", "Testpass"); find(6)!!.getJSONObject("details").put("ticket", "Testpass") }
  /** Direkte Verbindung zwischen Start und Ziel einer Fahrt */
  private fun verbindung(a: String, b: String): JSONObject { val t = (0 until trips.length()).map { trips.getJSONObject(it) }.firstOrNull { it.getString("from_station") == a && it.getString("to_station") == b }; val l = JSONArray(); if (t != null) { val st = t.getJSONArray("stops"); fun o(i: Int, n: String) = st.getJSONObject(i).getJSONArray("c").let { ort("85", n, it.getDouble(0), it.getDouble(1), 0) }
      val von = JSONObject().put("station", o(0, a)).put("departure", iso(30)); val nach = JSONObject().put("station", o(st.length() - 1, b)).put("arrival", iso(70)); l.put(JSONObject().put("from", von).put("to", nach).put("sections", JSONArray().put(JSONObject().put("departure", von).put("arrival", nach).put("journey", JSONObject().put("category", t.getString("category")).put("number", "7").put("name", "7").put("operator", "SBB").put("passList", JSONArray().put(von).put(nach)))))) }
    return JSONObject().put("connections", l) }

  // ---- Einstellungen, Träwelling, Umzug, Reisen: aufgezeichnete Antworten aus tests/fixtures ----
  @Volatile var tourSeen = true; @Volatile var link: JSONObject? = null; val tokens = CopyOnWriteArrayList<String>(); val status = CopyOnWriteArrayList<String>()
  private fun fix(n: String) = java.io.File("../../tests/fixtures/$n").readText()
  val csvViaduct get() = fix("viaduct-trips.csv")
  /** Rapperswil SG → Bern, erste Abfahrt in 20 Min. */
  val verbindungen by lazy { val t = fix("conn-rapperswil-bern.json"); val z = Regex("\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d[+-]\\d{4}"); val f = java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssZ"); fun ms(x: String) = java.time.OffsetDateTime.parse(x, f).toInstant().toEpochMilli()
    val weg = (now + 20 * 60_000L) / 60_000L * 60_000L - ms(JSONObject(t).getJSONArray("connections").getJSONObject(0).getJSONObject("from").getString("departure")); JSONObject(z.replace(t) { Instant.ofEpochMilli(ms(it.value) + weg).atZone(java.time.ZoneId.of("Europe/Zurich")).format(f) }) }
  /** Die gleichen Verbindungen zwei Stunden früher; die erste mit Verspätung und verpasstem Anschluss */
  val frueher by lazy { val z = Regex("\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d[+-]\\d{4}"); val f = java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssZ")
    JSONObject(z.replace(verbindungen.toString()) { java.time.OffsetDateTime.parse(it.value, f).minusHours(2).format(f) }).also { v -> val x = v.getJSONArray("connections").getJSONObject(0).getJSONArray("sections"); val l = (0 until x.length()).map { i -> x.getJSONObject(i) }.filter { !it.isNull("journey") }
      l[0].getJSONObject("departure").put("delay", 4); l[0].getJSONObject("arrival").put("delay", 11); l[1].getJSONObject("departure").put("delay", 0); l[1].getJSONObject("arrival").put("delay", 0) } }
  private val statuses by lazy { JSONObject(fix("trwl-statuses.json")) }
  private fun traewelling(p: String, m: String, seite: String?, body: String): Pair<Any?, Int> = when {
    p == "/oauth/token" -> { tokens += body; JSONObject().put("access_token", "tok-neu").put("refresh_token", "ref-neu").put("expires_in", 3600) to 200 }
    p == "/api/v1/auth/user" -> """{"data":{"username":"testperson"}}""" to 200
    p.startsWith("/api/v1/polyline/") -> """{"data":{"type":"FeatureCollection","features":[]}}""" to 200
    p == "/api/v1/user/testperson/statuses" -> statuses.getJSONArray("pages").getJSONObject((seite ?: "1").toInt() - 1) to 200
    p == "/api/v1/trains/station/nearby" -> """{"data":{"id":1,"name":"X"}}""" to 200
    p.startsWith("/api/v1/trains/station/autocomplete/") -> JSONObject().put("data", JSONArray().put(JSONObject().put("id", 1 + Math.abs(p.hashCode() % 9999)).put("name", r(p)))) to 200
    p.endsWith("/departures") -> """{"data":[]}""" to 200
    p == "/api/v1/trips" && m == "POST" -> """{"data":{"tripId":"m1","lineName":"S 7"}}""" to 201
    p == "/api/v1/trains/checkin" -> { status += body; """{"data":{"status":{"id":${900 + status.size}}}}""" to 201 }
    else -> """{"message":"not found"}""" to 404
  }
  private fun r(p: String) = java.net.URLDecoder.decode(p.substringAfterLast('/'), "UTF-8")

  fun daten() = JSONObject().put("plans", plans).put("verbindungen", verbindungen).put("profiles", profiles).put("passes", passes).put("trip_prices", prices).put("zuege", zuege).put("spaet", spaet).put("standorte", standorte).put("geplant", geplant).put("orte", orte).put("fahrplan", fahrplan).put("formation", formation).put("echt", echt).put("hb", hb).put("hbOrt", hbOrt).put("now", now).put("trips", trips).put("likes", likes).put("comments", comments).put("follows", follows).put("kachel", java.util.Base64.getEncoder().encodeToString(kachel))

  val session get() = JSONObject().put("access_token", token()).put("refresh_token", "r").put("token_type", "bearer").put("expires_in", 3600).put("expires_at", 4102444800).put("user", JSONObject("""{"id":"$ME","aud":"authenticated","role":"authenticated","email":"test@example.invalid","app_metadata":{},"user_metadata":{},"created_at":"2026-01-01T00:00:00Z"}"""))
  private fun token(): String {
    fun b(s: String) = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(s.toByteArray())
   return listOf(b("{\"alg\":\"HS256\",\"typ\":\"JWT\"}"), b("{\"sub\":\"$ME\",\"role\":\"authenticated\",\"exp\":4102444800}"), "sig").joinToString(".")
  }

  /** Alle Anfragen der Reihe nach, für die Meldung bei einem Fehler */
  val wege = mutableListOf<String>()
  override fun intercept(chain: Interceptor.Chain): Response {
    synchronized(wege) { wege += chain.request().let { "${it.method} ${it.url.encodedPath}" } }
    val r = chain.request(); val p = r.url.encodedPath; val m = r.method; hosts += r.url.host
    if (down) throw java.io.IOException("Kein Netz")
    val roh = r.body?.let { Buffer().also { b -> it.writeTo(b) }.readByteArray() } ?: ByteArray(0); val body = roh.decodeToString()
    fun json(x: Any?, code: Int = 200) = Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(code).message("").body((x?.toString() ?: "null").toResponseBody("application/json".toMediaType())).build()
    if (r.url.encodedPath.startsWith("/komposition/img/fz/")) { val f = generateSequence(java.io.File(System.getProperty("user.dir")!!)) { it.parentFile }.map { java.io.File(it, r.url.encodedPath.removePrefix("/komposition/")) }.firstOrNull { it.exists() }
      return Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(if (f == null) 404 else 200).message("").body((f?.readBytes() ?: ByteArray(0)).toResponseBody("image/webp".toMediaType())).build() }
    if (r.url.host == "tile.openstreetmap.org") return Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("").body(kachel.toResponseBody("image/png".toMediaType())).build()
    fun eq(k: String) = r.url.queryParameter(k)?.removePrefix("eq.")
    if (r.url.host == "transport.opendata.ch" && p.endsWith("/locations")) return json(if (r.url.queryParameter("query") == "Zürich HB") hbOrt else orte)
    if (r.url.host == "traewelling.de") return traewelling(p, m, r.url.queryParameter("page"), body).let { (x, k) -> json(x, k) }
    if (r.url.queryParameter("live") == "1") log += "GET $p live=1"
    if (r.url.host == "transport.opendata.ch" && p.endsWith("/connections")) log += "GET $p ${r.url.query}"
    if (r.url.host == "transport.opendata.ch" && p.endsWith("/connections") && (r.url.queryParameter("to") == "8503000" || r.url.queryParameter("to") == "8507000" && r.url.queryParameter("from") == "8503110")) return json(if (r.url.queryParameter("page") == "-1") frueher else verbindungen)
    if (r.url.host == "transport.opendata.ch" && p.endsWith("/connections")) return json(verbindung(r.url.queryParameter("from")!!, r.url.queryParameter("to")!!))
    if (r.url.host == "transport.opendata.ch" && p.endsWith("/fare")) return json("""{"currency":"CHF","product":"Streckenbillett","fares":{"2nd":{"full":18,"halfFare":9},"1st":{"full":30,"halfFare":15}}}""")
    if (p == "/functions/v1/timetable" && r.url.queryParameter("live") == "1") return echt.optJSONObject(r.url.queryParameter("journey") ?: "")?.let { json(it) } ?: json("""{"error":"no_calls"}""", 502)
    if (p == "/functions/v1/live-push") return json(JSONObject().put("k", JSONObject(r.url.queryParameter("open")!!.split(",").associateWith { "k$it" })))
    if (p == "/functions/v1/timetable" && r.url.queryParameter("stop") != null) return json(if (r.url.queryParameter("stop") == "8503110") fahrplan else if (r.url.queryParameter("stop") == "8503000") hb else """{"stationboard":[]}""")
    if (r.url.host == "api.transitous.org" && p.endsWith("/map/trips") && ausland != null) return if (ausland == "voll") json("""{"error":"too many trips"}""", 422) else if (ausland == "hier") { val q = (r.url.queryParameter("min") + "," + r.url.queryParameter("max")).split(",").map { it.toDouble() }; imRuhrgebiet((q[0] + q[2]) / 2, (q[1] + q[3]) / 2); json(ausland!!).also { ausland = "hier" } } else json(ausland!!)
    if (r.url.host == "api.transitous.org" && p.endsWith("/map/trips")) return json(unterwegs())
    if (r.url.host == "api.transitous.org" && p.endsWith("/v5/trip")) return json(ganzeFahrt())
    if (p == "/functions/v1/push") return json("""{"key":"$VAPID"}""")
    if (p == "/functions/v1/formation") return json(formation)
    if (p.endsWith("/access-data/access.json")) return json("""{"at":1,"st":{"8503000":{"n":"Zürich HB","c":[47.3779,8.5403],"g":{"32":{"A":"T","B":"LETR","D":"E"}}},"8503110":{"n":"Rapperswil SG","c":[47.2248,8.8168],"g":{"3":{"A":"TR","E":"T"}}}}}""")
    if (p.endsWith("/occ-data/${day(0)}/6.json")) return json("""{"n":["Rapperswil SG","Meilen","Zürich HB"],"r":["0 1 2"],"t":{"18566":[0,"1213"]}}""")
    if (p.endsWith("/trains-data/trains.json")) return zuege?.let { json(it) } ?: json("", 404)
    if (p.endsWith("/sx-data/sx-planned.json")) return json(geplant)
    if (p.endsWith("/siri_sx-unplanned-latest-prod.xml")) return json("""<?xml version="1.0"?><Siri xmlns="http://www.siri.org.uk/siri"></Siri>""")
    if (p == "/functions/v1/trains") return spaet?.let { json(it) } ?: json("""{"error":"x"}""", 503)
    if (!r.url.host.endsWith("supabase.co")) return json("{}", 404)
    if (m != "GET") log += "$m $p ${r.url.encodedQuery ?: ""} $body"
    return when {
      p == "/auth/v1/token" && r.url.queryParameter("grant_type") == "password" -> if (JSONObject(body).getString("password") == password) json(session) else json("""{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}""", 400)
      p == "/auth/v1/logout" -> json("", 204)
      p.startsWith("/auth/v1") -> json(if (p.contains("user")) session.getJSONObject("user") else session)
      p == "/rest/v1/members" -> json(if (!member) null else if (r.header("accept").orEmpty().contains("vnd.pgrst.object")) """{"display_name":"Dilan"}""" else """[{"display_name":"Dilan"}]""")
      p == "/rest/v1/rpc/redeem_invite" -> { member = true; json("null") }
      p == "/rest/v1/trips" && m == "POST" && body.trim().startsWith("[") && JSONArray(body).length() != 1 -> { val a = JSONArray(body); for (i in 0 until a.length()) { val o = a.getJSONObject(i); o.put("id", nextId++).put("user_id", ME).put("points", 1).put("created_at", iso(0)).put("delay_min", o.optInt("delay_min")); listOf("vehicle_numbers" to JSONArray(), "details" to JSONObject(), "note" to "", "vehicle_type" to "").forEach { (k, x) -> if (!o.has(k)) o.put(k, x) }; trips.put(o); touch(o) }; json("", 201) }
      p == "/rest/v1/user_data" -> if (m == "POST") { konto = (konto ?: JSONObject()).also { k -> JSONObject(body).let { o -> o.keys().forEach { k.put(it, o.get(it)) } } }; json("", 201) } else json(JSONArray().also { l -> konto?.let { l.put(it) } })
      p == "/rest/v1/push_subscriptions" -> { if (m == "POST") { val o = JSONObject(body); geraete.drop { it.getString("endpoint") == o.getString("endpoint") }; geraete.put(o); json("", 201) } else if (m == "DELETE") { geraete.drop { it.getString("endpoint") == eq("endpoint") }; json("", 204) }
        else if (m == "PATCH") json(JSONArray().also { l -> for (i in 0 until geraete.length()) geraete.getJSONObject(i).let { if (it.getString("endpoint") == eq("endpoint")) { it.put("prefs", JSONObject(body).get("prefs")); l.put(it) } } }) else json(geraete) }
      p == "/rest/v1/tour_seen" -> if (m == "POST") { tourSeen = true; json("", 201) } else json(if (tourSeen) """[{"user_id":"$ME"}]""" else "[]")
      p == "/rest/v1/trwl_link" -> { if (m == "POST") { link = JSONObject(body); json("", 201) } else if (m == "DELETE") { link = null; json("", 204) } else if (m == "PATCH") json("", 204) else json(JSONArray().also { a -> link?.let { a.put(it) } }) }
      p == "/rest/v1/net_marks" -> { if (m == "POST") { val a = JSONArray(body); for (i in 0 until a.length()) marken += a.getJSONObject(i).getString("seg"); json("", 201) } else if (m == "DELETE") { val q = r.url.queryParameter("seg").orEmpty(); marken.removeAll { q.contains(it) }; json("", 204) } else json(JSONArray(marken.map { JSONObject().put("seg", it) })) }
      p == "/rest/v1/rpc/delete_my_account" -> json("null")
      p == "/rest/v1/plans" && m == "POST" -> { val o = JSONObject(body).put("id", 400 + plans.length()).put("user_id", ME); plans.put(o); json(JSONArray().put(o), 201) }
      p == "/rest/v1/plans" && m == "PATCH" -> { val o = JSONObject(body); (0 until plans.length()).map { plans.getJSONObject(it) }.filter { it.getInt("id") == eq("id")!!.toInt() }.forEach { x -> o.keys().forEach { x.put(it, o.get(it)) } }; json("", 204) }
      p == "/rest/v1/plans" && m == "DELETE" -> { plans.drop { it.getInt("id") == eq("id")!!.toInt() }; json("", 204) }
      p == "/rest/v1/trips" && m == "POST" -> { val o = JSONObject(body.trim().removePrefix("[").removeSuffix("]")); val id = nextId++; o.put("id", id).put("user_id", ME).put("points", 9).put("created_at", iso(0)); if (!o.has("details")) o.put("details", JSONObject()); trips.put(o); touch(o); json(JSONArray().put(JSONObject().put("id", id).put("points", 9)), 201) }
      p == "/rest/v1/trips" && m == "PATCH" -> { val t = find(eq("id")!!.toInt())!!; JSONObject(body).let { o -> o.keys().forEach { t.put(it, o.get(it)) } }; touch(t); json("", 204) }
      p == "/rest/v1/trips" && m == "DELETE" -> { val id = eq("id")!!.toInt(); trips.drop { it.getInt("id") == id }; json("", 204) }
      p == "/rest/v1/trips" && r.url.queryParameter("dep") != null -> json(JSONArray((0 until trips.length()).map { trips.getJSONObject(it) }.filter { it.optString("dep") == eq("dep") && it.getString("from_station") == eq("from_station") }))
      p == "/rest/v1/trips" && r.url.queryParameter("select") == "id" -> json(JSONArray(((r.url.queryParameter("offset")?.toInt() ?: 0) until trips.length()).take(1000).map { JSONObject().put("id", trips.getJSONObject(it).getInt("id")) }))
      p == "/rest/v1/trips" && eq("id") != null -> json(JSONArray(listOfNotNull(find(eq("id")!!.toInt())))) // eine einzelne Fahrt, wie die echte Datenbank
      p == "/rest/v1/trips" -> json(if (r.url.queryParameter("updated_at") != null) JSONArray((0 until trips.length()).map { trips.getJSONObject(it) }.filter { it.getInt("id") in changed }) else if (trips.length() < 1000) trips else (r.url.queryParameter("offset")?.toInt() ?: 0).let { o -> JSONArray((o until minOf(trips.length(), o + (r.url.queryParameter("limit")?.toInt() ?: 1000))).map { trips.getJSONObject(it) }) }) // wie der echte Server: höchstens 1000 auf einmal
      p == "/rest/v1/rpc/set_trip_tickets" -> { val o = JSONObject(body); val ids = o.getJSONArray("p_ids"); for (i in 0 until ids.length()) find(ids.getInt(i))!!.let { t -> t.getJSONObject("details").put("ticket", o.getString("p_ticket")).also { d -> if (!o.isNull("p_class")) d.put("class", o.getString("p_class")) }; touch(t) }; json("null") }
      p == "/rest/v1/trip_prices" -> { if (m == "POST") { val o = JSONObject(body); prices.drop { it.getInt("trip_id") == o.getInt("trip_id") }; prices.put(o.put("user_id", ME)); json("", 201) } else json(prices) }
      p == "/rest/v1/passes" && m == "POST" -> { val o = JSONObject(body).put("id", 1 + passes.length()); passes.put(o); json(JSONArray().put(o), 201) }
      p == "/rest/v1/passes" && m == "PATCH" -> { val t = (0 until passes.length()).map { passes.getJSONObject(it) }.first { it.getInt("id") == eq("id")!!.toInt() }; JSONObject(body).let { o -> o.keys().forEach { t.put(it, o.get(it)) } }; json(JSONArray().put(t)) }
      p == "/rest/v1/passes" && m == "DELETE" -> { passes.drop { it.getInt("id") == eq("id")!!.toInt() }; json("", 204) }
      p == "/rest/v1/passes" -> json(passes)
      p == "/rest/v1/likes" -> { if (m == "POST") { likes.put(JSONObject(body).put("user_id", ME)); json("", 201) } else if (m == "DELETE") json("", 204) else json(likes) }
      p == "/rest/v1/comments" && m == "POST" -> { val o = JSONObject(body).put("id", 50 + comments.length()).put("user_id", ME).put("created_at", iso(0)); comments.put(o); json(JSONArray().put(JSONObject().put("id", o.getInt("id"))), 201) }
      p == "/rest/v1/comments" && m == "DELETE" -> { val id = eq("id")!!.toInt(); comments.drop { it.getInt("id") == id }; json("", 204) }
      p == "/rest/v1/comments" -> json(comments)
      p == "/rest/v1/follows" && m == "POST" -> { follows.put(JSONObject(body).put("follower_id", ME)); json("", 201) }
      p == "/rest/v1/follows" && m == "DELETE" -> { follows.drop { it.getString("followee_id") == eq("followee_id") }; json("", 204) }
      p == "/rest/v1/follows" -> json(follows)
      p == "/rest/v1/profiles" && m == "POST" -> { val o = JSONObject(body); profiles.drop { it.getString("user_id") == ME }; profiles.put(o); json("", 201) }
      p.startsWith("/storage/v1/object/avatars") && m == "POST" -> { bild = roh; json("""{"Key":"avatars/x","Id":"1"}""") }
      p == "/storage/v1/object/sign/fahrzeugfotos" -> json(JSONArray().also { a -> JSONObject(body).getJSONArray("paths").let { l -> for (i in 0 until l.length()) a.put(JSONObject().put("path", l.getString(i)).put("signedURL", "/object/sign/fahrzeugfotos/${l.getString(i)}?token=t")) } })
      p.startsWith("/storage/v1/object/fahrzeugfotos") && m == "POST" -> { bild = roh; json("""{"Key":"f/x","Id":"1"}""") }
      p == "/rest/v1/photo_reviewers" -> json(if (pruefer) """[{"user_id":"$ME"}]""" else "[]")
      p == "/rest/v1/vehicle_photos" -> { if (m == "POST") { fotos.put(JSONObject(body.trim().removePrefix("[").removeSuffix("]")).put("id", 70).put("user_id", ME).put("rider", "Dilan").put("status", "neu")); json("", 201) } else if (m == "PATCH") { fotos.getJSONObject(0).put("status", JSONObject(body).getString("status")); json("", 204) } else if (m == "DELETE") { fotos.drop { it.getInt("id") == eq("id")!!.toInt() }; json("", 204) } else json(fotos) }
      p.startsWith("/storage/v1/") -> json("[]")
      p == "/rest/v1/profiles" -> json(profiles)
      p == "/rest/v1/plans" -> json(plans)
      p == "/rest/v1/live_positions" -> json(standorte)
      p.startsWith("/rest/v1/") -> json("[]")
      else -> json("""{"error":"x"}""", 502)
    }
  }
  fun client(): OkHttpClient = OkHttpClient.Builder().addInterceptor(this).build()
}
