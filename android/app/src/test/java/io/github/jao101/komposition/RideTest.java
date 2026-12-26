package io.github.jao101.komposition;

import static org.junit.Assert.*;

import java.util.List;
import org.json.JSONObject;
import org.junit.Test;

public class RideTest {
  static final long T = 1798106400000L; // 24.12.2026 11:00 Schweizer Zeit
  static long m(double x) { return T + (long) (x * 60_000); }

  static String trip(int id, double dep, double arr) {
    return "{\"id\":" + id + ",\"l\":\"Bus 591\",\"a\":\"Goppenstein\",\"b\":\"Gampel\",\"dep\":" + m(dep) + ",\"arr\":" + m(arr) + ",\"d\":0,\"k\":\"x\",\"s\":[{\"n\":\"Goppenstein\",\"t\":" + m(dep) + "},{\"n\":\"Steg\",\"t\":" + m((dep + arr) / 2) + "},{\"n\":\"Gampel\",\"t\":" + m(arr) + "}]}";
  }

  @Test public void fahrplan() {
    Ride r = Ride.list("[" + trip(1, 0, 20) + "]").get(0);
    Ride.Look k = r.look(m(-5)); assertEquals("Abfahrt in 5 Min.", k.title); assertEquals(0, k.progress); assertEquals("Bus 591 ab Goppenstein um 11:00, Ankunft in Gampel um 11:20", k.text);
    k = r.look(m(5)); assertEquals("Noch 15 Min. bis Gampel", k.title); assertEquals("Nächster Halt Steg um 11:10", k.text); assertEquals(250, k.progress); assertEquals(List.of(500), k.points); assertEquals("15 Min.", k.chip);
    assertTrue(r.look(m(5.25)).progress > k.progress);
    k = r.look(m(12)); assertEquals("Nächster Halt, Ankunft um 11:20", k.text);
    assertFalse(r.nearEnd(m(16))); assertTrue(r.nearEnd(m(17.5)));
    k = r.look(m(20.5)); assertTrue(k.arrived); assertEquals("Angekommen in Gampel", k.title); assertEquals(1000, k.progress);
  }

  @Test public void echtzeit() throws Exception {
    Ride r = Ride.list("[" + trip(1, 0, 20) + "]").get(0);
    r.apply(new JSONObject("{\"x\":false,\"s\":[{\"n\":\"Goppenstein\",\"ap\":0,\"ae\":0,\"dp\":" + m(0) + ",\"de\":" + m(2) + ",\"q\":\"3\"},{\"n\":\"Gampel\",\"ap\":" + m(20) + ",\"ae\":" + m(24.7) + ",\"dp\":0,\"de\":0,\"q\":\"1\"}]}"));
    Ride.Look k = r.look(m(1)); assertEquals("Abfahrt in 1 Min., Gleis 3", k.title); assertEquals("3", k.tileBig);
    k = r.look(m(10)); assertEquals("Noch 14 Min. bis Gampel", k.title); assertEquals("Nächster Halt, Ankunft um 11:24 (+4), Gleis 1", k.text);
    r.apply(null); r.apply(new JSONObject("{}")); r.apply(new JSONObject("{\"s\":[{},{}]}")); assertEquals("Noch 14 Min. bis Gampel", r.look(m(10)).title);
    r.cancelled = true; assertEquals("Bus 591 fällt aus", r.look(m(10)).title);
  }

  /** Akku: bei dunklem Bildschirm seltener, ausser Abfahrt oder Ankunft sind nah */
  @Test public void takt() {
    Ride r = Ride.list("[" + trip(1, 0, 60) + "]").get(0);
    assertEquals(55_000, r.ask(m(30), true)); assertEquals(115_000, r.ask(m(30), false)); assertEquals(55_000, r.ask(m(-5), false)); assertEquals(55_000, r.ask(m(55), false)); assertEquals(115_000, r.ask(m(-25), false));
  }

  @Test public void reihenfolge() {
    List<Ride> l = Ride.list("[" + trip(1, 0, 20) + "," + trip(2, 18, 40) + "]");
    assertEquals(1, Ride.current(l, m(19)).id); assertEquals(1, Ride.current(l, m(21)).id); assertEquals(2, Ride.current(l, m(22.5)).id); assertNull(Ride.current(l, m(43)));
    l.get(0).cancelled = true; assertEquals(2, Ride.current(l, m(1)).id);
    assertTrue(Ride.list("kaputt").isEmpty()); assertTrue(Ride.list("[{}]").isEmpty());
    assertEquals("1 Std. 5 Min.", Ride.span(65)); assertEquals("2 Std.", Ride.span(120));
  }
}
