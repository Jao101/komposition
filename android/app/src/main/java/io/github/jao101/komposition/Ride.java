package io.github.jao101.komposition;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/** Eine eingecheckte Fahrt und was die Live-Mitteilung zu einem Zeitpunkt zeigt. Reines Rechnen, getestet in RideTest. */
final class Ride {
  static final long MIN = 60_000L;

  static final class Stop {
    String name, quay = "";
    long arrPlan, arr, depPlan, dep; // ms, 0 = unbekannt; arr/dep mit Echtzeit

    long at() { return arr > 0 ? arr : dep; }
    int late() { return arrPlan > 0 ? diff(arrPlan, arr) : diff(depPlan, dep); }
  }

  /** Inhalt der Mitteilung. */
  static final class Look {
    String title, text, tileSmall, tileBig;
    int progress;       // 0 bis 1000
    boolean cancelled, arrived;
    List<Integer> points = new ArrayList<>(); // Zwischenhalte auf dem Balken
    String chip = "";   // Kurztext für die Statusleiste
  }

  long id;
  String line, from, to, key;
  boolean cancelled;
  JSONObject live; // letzter Stand vom Server
  List<Stop> stops = new ArrayList<>();

  static int diff(long plan, long real) { return plan > 0 && real > 0 ? (int) Math.max(0, real / MIN - plan / MIN) : 0; } // ganze Minuten wie auf der Uhr

  /** Aus der Web-App (js/native.js tripsForApp): Fahrplan mit bekannter Verspätung. */
  static Ride fromPage(JSONObject o) {
    Ride r = new Ride();
    r.id = o.optLong("id"); r.line = o.optString("l", "Zug"); r.from = o.optString("a"); r.to = o.optString("b"); r.key = o.optString("k");
    long dep = o.optLong("dep"), arr = o.optLong("arr"), d = Math.max(0, o.optLong("d")) * MIN;
    JSONArray s = o.optJSONArray("s");
    int n = s == null ? 0 : s.length();
    r.stops.add(plan(r.from, 0, dep, d));
    for (int i = 1; i < n - 1; i++) { JSONObject x = s.optJSONObject(i); long t = x.optLong("t"); if (t > dep && t < arr) r.stops.add(plan(x.optString("n"), t, t, d)); }
    r.stops.add(plan(r.to, arr, 0, d));
    return r;
  }

  private static Stop plan(String name, long arr, long dep, long late) {
    Stop s = new Stop(); s.name = name; s.arrPlan = arr; s.depPlan = dep; s.arr = arr > 0 ? arr + late : 0; s.dep = dep > 0 ? dep + late : 0; return s;
  }

  /** Echtzeit vom Server (live-push appView) übernehmen; unbrauchbare Antworten ändern nichts. */
  void apply(JSONObject v) {
    JSONArray s = v == null ? null : v.optJSONArray("s");
    if (s == null || s.length() < 2) return;
    List<Stop> l = new ArrayList<>();
    for (int i = 0; i < s.length(); i++) {
      JSONObject x = s.optJSONObject(i); Stop p = new Stop();
      p.name = x.optString("n"); p.quay = x.optString("q"); p.arrPlan = x.optLong("ap"); p.arr = x.optLong("ae"); p.depPlan = x.optLong("dp"); p.dep = x.optLong("de"); l.add(p);
    }
    Stop a = l.get(0), b = l.get(l.size() - 1);
    if ((a.dep <= 0 && a.arr <= 0) || b.at() <= 0) return;
    stops = l; cancelled = v.optBoolean("x");
  }

  long departure() { Stop s = stops.get(0); return s.dep > 0 ? s.dep : s.arr; }
  long arrival() { return stops.get(stops.size() - 1).at(); }

  private static String hm(long ms) { return String.format(Locale.ROOT, "%1$tH:%1$tM", cal(ms)); }
  private static java.util.Calendar cal(long ms) { java.util.Calendar c = java.util.Calendar.getInstance(TimeZone.getTimeZone("Europe/Zurich")); c.setTimeInMillis(ms); return c; }
  private static String plus(int d) { return d > 0 ? " (+" + d + ")" : ""; }
  private static String quay(String q) { return q.isEmpty() ? "" : ", Gleis " + q; }
  static String span(long m) { return m < 60 ? m + " Min." : m / 60 + " Std." + (m % 60 > 0 ? " " + m % 60 + " Min." : ""); }
  private static long left(long until, long now) { return Math.max(0, until / MIN - now / MIN); }

  Look look(long now) {
    Look k = new Look();
    Stop a = stops.get(0), b = stops.get(stops.size() - 1);
    long dep = departure(), arr = arrival();
    if (cancelled) { k.cancelled = true; k.title = line + " fällt aus"; k.text = from + " → " + to; k.tileSmall = "fällt aus"; k.tileBig = line; k.chip = "Ausfall"; return k; }
    if (now >= arr) { k.arrived = true; k.title = "Angekommen in " + b.name; k.text = "Um " + hm(arr) + (b.late() > 0 ? ", " + span(b.late()) + " später als geplant" : ""); k.progress = 1000; k.tileSmall = "Ankunft"; k.tileBig = hm(arr); k.chip = "Da"; return k; }
    for (int i = 1; i < stops.size() - 1; i++) { long t = stops.get(i).at(); if (t > dep && t < arr) k.points.add((int) ((t - dep) * 1000 / (arr - dep))); }
    if (now < dep) {
      long m = left(dep, now);
      k.title = (m > 0 ? "Abfahrt in " + span(m) : "Abfahrt jetzt") + quay(a.quay);
      k.text = line + " ab " + a.name + " um " + hm(dep) + plus(diff(a.depPlan, a.dep)) + ", Ankunft in " + b.name + " um " + hm(arr);
      if (a.quay.isEmpty()) { k.tileSmall = "Abfahrt"; k.tileBig = hm(dep); } else { k.tileSmall = "Gleis"; k.tileBig = a.quay; }
      k.chip = "ab " + hm(dep); return k;
    }
    Stop n = b; for (int i = 1; i < stops.size(); i++) if (stops.get(i).at() > now) { n = stops.get(i); break; }
    long m = left(arr, now);
    k.progress = arr > dep ? (int) Math.min(1000, (now - dep) * 1000 / (arr - dep)) : 0;
    k.title = m > 0 ? "Noch " + span(m) + " bis " + b.name : "Gleich in " + b.name;
    k.text = n == b ? "Nächster Halt, Ankunft um " + hm(arr) + plus(b.late()) + quay(b.quay) : "Nächster Halt " + n.name + " um " + hm(n.at()) + plus(n.late());
    if (n == b && !b.quay.isEmpty()) { k.tileSmall = "Gleis"; k.tileBig = b.quay; } else { k.tileSmall = "Ankunft"; k.tileBig = hm(arr); }
    k.chip = m < 60 ? m + " Min." : hm(arr);
    return k;
  }

  /** Kurz vor der Ankunft einmal melden (auch ohne Netz, z. B. im Tunnel). */
  boolean nearEnd(long now) { return !cancelled && now >= departure() && arrival() > now && arrival() - now <= 3 * MIN; }

  /** So oft neu rechnen: bei dunklem Bildschirm sieht es niemand */
  static long tick(boolean screen) { return screen ? 10_000 : 30_000; }
  /** So oft den Server fragen: jede Minute. Bei dunklem Bildschirm alle 2 Min., ausser Abfahrt oder Ankunft sind nah (Gleis, Anschluss). */
  long ask(long now, boolean screen) { return screen || Math.abs(departure() - now) <= 10 * MIN || Math.abs(arrival() - now) <= 10 * MIN ? 55_000 : 115_000; }

  static List<Ride> list(String json) {
    List<Ride> l = new ArrayList<>();
    try { JSONArray a = new JSONArray(json); for (int i = 0; i < a.length(); i++) { Ride r = fromPage(a.getJSONObject(i)); if (r.id > 0 && r.arrival() > r.departure()) l.add(r); } } catch (org.json.JSONException e) { /* leer */ }
    return l;
  }

  static final long EARLY = 30 * MIN, AFTER = 2 * MIN;
  /** Fahrt, die jetzt dran ist: die früheste, die noch nicht (seit 2 Min.) vorbei ist. Ausgefallene nur bis zur geplanten Abfahrt. */
  static Ride current(List<Ride> l, long now) {
    for (Ride r : l) if (now < (r.cancelled ? r.departure() : r.arrival() + AFTER)) return r;
    return null;
  }
}
