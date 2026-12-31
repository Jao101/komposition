// Eine Fahrt bei Träwelling einchecken: Halte und Zug dort suchen, sonst eine eigene Fahrt anlegen. Ohne Browser, denn auch der Server benutzt es
// (supabase/functions/live-push/trwl.js, für automatisch eingecheckte Fahrten).
import { sureStops } from "./wings.js";
import { TRWL, departuresFor, legOnTrip, trwlCheckinBody, manualTripBody, midStops, kmBetween, sameStation } from "./trwl.js";

export const CLIENT_ID = "498"; // öffentliche Client-ID der bei Träwelling registrierten App «Komposition»
export const SITE = "https://traewelling.de";
export const SCOPES = "read-statuses write-statuses";

/** Zugang holen oder erneuern. Fehler mit gone: Zugang gilt nicht mehr */
export async function token(body) {
  const r = await fetch(`${SITE}/oauth/token`, { signal: AbortSignal.timeout(2e4), method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ client_id: CLIENT_ID, ...body }) });
  if (!r.ok) { const e = new Error("token " + r.status); e.gone = r.status >= 400 && r.status < 500 && r.status !== 429; throw e; } // gone: Zugang gilt nicht mehr
  const j = await r.json();
  return { access: j.access_token, refresh: j.refresh_token || null, exp: Date.now() + (j.expires_in || 0) * 1000 };
}

/** Eine Anfrage mit dem Zugang access. Fehler tragen status. */
export async function call(access, path, { method = "GET", body, fetch: f = fetch, headers = {}, signal } = {}) {
  const r = await f(TRWL + path, { signal: signal || AbortSignal.timeout(2e4), method, headers: { Authorization: "Bearer " + access, Accept: "application/json", ...headers, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error(j?.message || "http " + r.status); e.status = r.status; throw e; }
  return j;
}

/** api(path, { method, body }): Anfrage im Namen der Person. → { stationFor, pushTrip } */
export function pusher(api) {
  const nearest = async (c) => {
    if (!Array.isArray(c) || c[0] == null) return null;
    const j = await api(`/trains/station/nearby?latitude=${c[0]}&longitude=${c[1]}`);
    return j?.data?.id ? j.data : Array.isArray(j?.data) ? j.data[0] || null : null;
  };

  /** Träwelling-Halt zu einem Halt der App: über Koordinaten, sonst über den Namen. Mit Zwischenspeicher. */
  async function stationFor(stop, cache = new Map()) {
    const k = stop?.n || JSON.stringify(stop?.c);
    if (cache.has(k)) return cache.get(k);
    let near = null, s = null;
    try { near = await nearest(stop?.c); } catch { /* weiter mit Name */ }
    // Der nächste Halt zählt nur, wenn er zum Namen passt (sonst waren die Koordinaten falsch, z. B. Frankfurt Flughafen → Zürich Flughafen)
    if (near && (!stop?.n || sameStation(stop.n, near.name))) s = near;
    else if (stop?.n) {
      try { const A = (await api(`/trains/station/autocomplete/${encodeURIComponent(stop.n)}`))?.data || []; s = A.find((x) => sameStation(stop.n, x.name)) || near || A[0] || null; } catch { s = near; }
    }
    cache.set(k, s);
    return s;
  }

  /** Zwischenhalte mit ihrer Träwelling-Nummer. Halte, die dort weiter als 800 m weg liegen oder fehlen, fallen weg. */
  async function midStations(t, from, to, cache) {
    const out = [], seen = new Set([from.id, to.id]);
    for (const m of midStops(t).slice(0, 60)) {
      const s = await stationFor(m, cache);
      if (!s?.id || seen.has(s.id) || s.latitude == null || kmBetween(m.c, [+s.latitude, +s.longitude]) > 0.8) continue;
      seen.add(s.id); out.push({ id: s.id, t: m.t });
    }
    return out;
  }

  /** Züge zur Abfahrt der Fahrt; findet sich am Halt keiner, auch an den Halten bis 300 m daneben (Bahnhof und Bushof sind dort getrennt). */
  async function realTrains(t, from) {
    const when = encodeURIComponent(new Date(Date.parse(t.dep) - 5 * 6e4).toISOString());
    for (const r of ["", "&radius=300"]) {
      const L = departuresFor((await api(`/station/${from.id}/departures?when=${when}${r}`))?.data, t);
      if (L.length) return L.slice(0, 3);
    }
    return [];
  }

  /**
   * Am Einstieg kein passender Zug (Flügelzug, neue Zugnummer unterwegs): an einem späteren Halt suchen, wo der Zug sicher zu finden ist.
   * Seine Halte reichen zurück bis zum Einstieg. Alle Abfahrten zur gleichen Zeit nehmen; welche passt, entscheiden die Halte (legOnTrip).
   */
  async function laterTrains(s, cache) {
    const at = await stationFor(s, cache), dep = Date.parse(s.ab); if (!at) return [];
    const L = (await api(`/station/${at.id}/departures?when=${encodeURIComponent(new Date(dep - 5 * 6e4).toISOString())}`))?.data || [];
    return L.filter((d) => !d.cancelled && Math.abs(Date.parse(d.plannedWhen || d.when) - dep) <= 60e3).slice(0, 5).map((d) => ({ ...d, later: true }));
  }

  /**
   * Eine gespeicherte Fahrt bei Träwelling einchecken: erst den echten Zug suchen, sonst dort eine eigene Fahrt anlegen.
   * @returns { ok: true, id, how: "zug" | "eigen", note } (note: warum es kein echter Zug wurde) oder { ok: false, why: "there" | "nostation" | "logout" | "error", msg }
   */
  async function pushTrip(t, cache, tries = 3) {
    const stop = (e) => e.status === 409 || e.status === 429 || e.message === "abgemeldet"; // hilft auch mit einer eigenen Fahrt nicht
    try {
      const from = await stationFor(t.stops?.[0], cache); let to = null;
      if (!from || !t.dep) return { ok: false, why: "nostation" };
      const checkin = async (d, a, b, arrival) => (await api("/trains/checkin", { method: "POST", body: { ...trwlCheckinBody(t, d, a, b), arrival: arrival || new Date(t.arr).toISOString() } }))?.data?.status?.id || null;
      let D = [], note = "kein Zug zur Abfahrtszeit";
      try { D = await realTrains(t, from); } catch (e) { if (stop(e)) throw e; note = "Abfahrten: " + e.message; } // Abfahrten nicht verfügbar: eigene Fahrt
      const late = sureStops(t), one = D.length === 1, tried = new Set();
      for (let i = 0; i < D.length || late.length; i++) {
        if (i >= D.length) { // am Einstieg nichts gefunden: am nächsten sicheren Halt weitersuchen
          try { D.push(...(await laterTrains(late.shift(), cache))); } catch (e) { if (stop(e)) throw e; }
          i--; continue;
        }
        const d = D[i]; if (tried.has(d.tripId)) continue; tried.add(d.tripId);
        try {
          let S = null;
          note = "keine Halte zum Zug";
          try { S = (await api(`/trains/trip?hafasTripId=${encodeURIComponent(d.tripId)}&lineName=${encodeURIComponent(d.line?.name || "")}`))?.data?.stopovers; } catch (e) { if (stop(e)) throw e; note = "Halte: " + e.message; }
          if (S?.length) {
            const leg = legOnTrip(S, t); note = "Halte oder Zeiten passen nicht";
            if (leg) return { ok: true, id: await checkin({ ...d, plannedWhen: leg.departure }, leg.from, leg.to, leg.arrival), how: "zug" };
          } else if (one && !d.later && (to = await stationFor(t.stops?.at(-1), cache))) return { ok: true, id: await checkin(d, from, to), how: "zug" }; // Halte nicht verfügbar
        } catch (e) { if (stop(e)) throw e; note = "Einchecken: " + e.message; } // Ziel nicht auf dem Zug o. ä.: nächster Zug, sonst eigene Fahrt
      }
      to ||= await stationFor(t.stops?.at(-1), cache);
      if (!to || !t.arr) return { ok: false, why: "nostation" };
      const mids = await midStations(t, from, to, cache), create = async (M) => (await api("/trips", { method: "POST", body: manualTripBody(t, from, to, M) }))?.data;
      let m;
      try { m = await create(mids); } catch (e) { if (stop(e) || !mids.length) throw e; m = await create([]); } // Zwischenhalte abgelehnt: ohne
      if (!m?.tripId) return { ok: false, why: "error", msg: "Fahrt nicht angelegt" };
      return { ok: true, id: await checkin({ tripId: m.tripId, line: { name: m.lineName }, plannedWhen: new Date(t.dep).toISOString() }, from, to), how: "eigen", note: String(note).slice(0, 120) };
    } catch (e) {
      if (e.status === 429 && tries > 0) { await new Promise((r) => setTimeout(r, 20e3)); return pushTrip(t, cache, tries - 1); }
      return { ok: false, why: e.status === 409 ? "there" : e.message === "abgemeldet" ? "logout" : "error", msg: e.message };
    }
  }
  return { stationFor, pushTrip };
}
