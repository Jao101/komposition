package io.github.jao101.komposition.beta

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
  val trips = JSONArray(); val likes = JSONArray(); val comments = JSONArray(); val follows = JSONArray()
  fun iso(min: Int) = Instant.ofEpochMilli(now + min * 60_000L).toString()
  val prices = JSONArray(); val passes = JSONArray(); private val changed = HashSet<Int>(); private var tickNr = 0
  fun find(id: Int) = (0 until trips.length()).map { trips.getJSONObject(it) }.firstOrNull { it.getInt("id") == id }
  private fun JSONArray.drop(test: (JSONObject) -> Boolean) { for (i in length() - 1 downTo 0) if (test(getJSONObject(i))) remove(i) }
  private fun touch(t: JSONObject) { changed += t.getInt("id"); t.put("updated_at", Instant.ofEpochMilli(now + 1000L * ++tickNr).toString()) }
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
  fun daten() = JSONObject().put("now", now).put("trips", trips).put("likes", likes).put("comments", comments).put("follows", follows).put("kachel", java.util.Base64.getEncoder().encodeToString(kachel))

  val session get() = JSONObject().put("access_token", token()).put("refresh_token", "r").put("token_type", "bearer").put("expires_in", 3600).put("expires_at", 4102444800).put("user", JSONObject("""{"id":"$ME","aud":"authenticated","role":"authenticated","email":"test@example.invalid","app_metadata":{},"user_metadata":{},"created_at":"2026-01-01T00:00:00Z"}"""))
  private fun token(): String {
    fun b(s: String) = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(s.toByteArray())
   return listOf(b("{\"alg\":\"HS256\",\"typ\":\"JWT\"}"), b("{\"sub\":\"$ME\",\"role\":\"authenticated\",\"exp\":4102444800}"), "sig").joinToString(".")
  }

  override fun intercept(chain: Interceptor.Chain): Response {
    val r = chain.request(); val p = r.url.encodedPath; val m = r.method; hosts += r.url.host
    if (down) throw java.io.IOException("Kein Netz")
    val body = r.body?.let { Buffer().also { b -> it.writeTo(b) }.readUtf8() } ?: ""
    fun json(x: Any?, code: Int = 200) = Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(code).message("").body((x?.toString() ?: "null").toResponseBody("application/json".toMediaType())).build()
    if (r.url.host == "tile.openstreetmap.org") return Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("").body(kachel.toResponseBody("image/png".toMediaType())).build()
    fun eq(k: String) = r.url.queryParameter(k)?.removePrefix("eq.")
    if (!r.url.host.endsWith("supabase.co")) return json("{}", 404)
    if (m != "GET") log += "$m $p ${r.url.encodedQuery ?: ""} $body"
    return when {
      p == "/auth/v1/token" && r.url.queryParameter("grant_type") == "password" -> if (JSONObject(body).getString("password") == password) json(session) else json("""{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}""", 400)
      p == "/auth/v1/logout" -> json("", 204)
      p.startsWith("/auth/v1") -> json(if (p.contains("user")) session.getJSONObject("user") else session)
      p == "/rest/v1/members" -> json(if (!member) null else if (r.header("accept").orEmpty().contains("vnd.pgrst.object")) """{"display_name":"Dilan"}""" else """[{"display_name":"Dilan"}]""")
      p == "/rest/v1/rpc/redeem_invite" -> { member = true; json("null") }
      p == "/rest/v1/trips" && m == "PATCH" -> { val t = find(eq("id")!!.toInt())!!; JSONObject(body).let { o -> o.keys().forEach { t.put(it, o.get(it)) } }; touch(t); json("", 204) }
      p == "/rest/v1/trips" && m == "DELETE" -> { val id = eq("id")!!.toInt(); trips.drop { it.getInt("id") == id }; json("", 204) }
      p == "/rest/v1/trips" -> json(if (r.url.queryParameter("updated_at") != null) JSONArray((0 until trips.length()).map { trips.getJSONObject(it) }.filter { it.getInt("id") in changed }) else trips)
      p == "/rest/v1/rpc/set_trip_tickets" -> { val o = JSONObject(body); val ids = o.getJSONArray("p_ids"); for (i in 0 until ids.length()) find(ids.getInt(i))!!.let { t -> t.getJSONObject("details").put("ticket", o.getString("p_ticket")).also { d -> if (!o.isNull("p_class")) d.put("class", o.getString("p_class")) }; touch(t) }; json("null") }
      p == "/rest/v1/trip_prices" -> { if (m == "POST") { val o = JSONObject(body); prices.drop { it.getInt("trip_id") == o.getInt("trip_id") }; prices.put(o.put("user_id", ME)); json("", 201) } else json(prices) }
      p == "/rest/v1/passes" -> json(passes)
      p == "/rest/v1/likes" -> { if (m == "POST") { likes.put(JSONObject(body).put("user_id", ME)); json("", 201) } else if (m == "DELETE") json("", 204) else json(likes) }
      p == "/rest/v1/comments" && m == "POST" -> { val o = JSONObject(body).put("id", 50 + comments.length()).put("user_id", ME).put("created_at", iso(0)); comments.put(o); json(JSONArray().put(JSONObject().put("id", o.getInt("id"))), 201) }
      p == "/rest/v1/comments" && m == "DELETE" -> { val id = eq("id")!!.toInt(); comments.drop { it.getInt("id") == id }; json("", 204) }
      p == "/rest/v1/comments" -> json(comments)
      p == "/rest/v1/follows" -> json(follows)
      p == "/rest/v1/profiles" -> json("[]")
      p.startsWith("/rest/v1/") -> json("[]")
      else -> json("""{"error":"x"}""", 502)
    }
  }
  fun client(): OkHttpClient = OkHttpClient.Builder().addInterceptor(this).build()
}
