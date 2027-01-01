// Live-Seite einer laufenden Fahrt ohne Oberfläche: Zustand, Laden im Hintergrund und alles, was man zum Zeichnen braucht.
// Gemeinsam für die Website (js/views/live.js) und die native App (android/app/kern/live.js).
import { S, tripById, mine } from "./store.js";
import { albumNeu } from "./lib/album.js";
import { herz } from "./views/cards.js";
import { count } from "./lib/util.js";
import { hm, arrTz, localInput, lineNo, num, duration, minutes } from "./lib/format.js";
import { searchStations, stationboard, formation } from "./api.js";
import { coachLayout, coachOf, sectorOrder, vonVorne, sectorSpan, trainParts, fzStops } from "./lib/coaches.js";
import { stripSummary, clsText } from "./views/formation.js";
import { connectionsAt, nextTrip, connStatus, needMin, needTrip, walkTo } from "./lib/connections.js";
import { umData, umLoad } from "./umsteig.js";
import { isActive, progressOf, refreshDelay, liveStops, liveInfo, saveRealDelay, liveChecked, liveState } from "./live.js";
import { livePositions, ownPos, onOwnPos, subscribeLive, speedOf } from "./locshare.js";
import { keepAwake } from "./wakelock.js";
import { infoOf } from "./lib/modes.js";
import { ruheStart, ruheStop, ruheRest, ruheSenden } from "./laufruhe.js";
import { sameStop } from "./lib/types.js";
import { nummerFeld, nummerSuchen, teilFeld, wagenSpeichern } from "./nummer.js";
import { ridesWith } from "./lib/together.js";
import { sxForTrip } from "./lib/sx.js";
import { sxNow, sxLoad } from "./sx.js";
import { accessAt, accInfo } from "./lib/access.js";
import { occAt } from "./lib/occ.js";
import { occData, occLoad } from "./occ.js";
import { accData, accLoad } from "./access.js";
import { activePlan } from "./lib/plans.js";
import { myPlans } from "./plans.js";

/** Abschluss nach der Ankunft: Zahlen der Fahrt, was neu im Album ist und wer mitgefahren ist */
export const abschluss = (x) => ({ big: [x.km > 0 && [num(x.km, x.km < 10 ? 1 : 0), "km"], x.dep && x.arr && [duration(minutes(x)), "unterwegs"], x.points > 0 && [String(x.points), x.points === 1 ? "Punkt" : "Punkte"]].filter(Boolean),
  album: albumNeu(mine(), x.id), mates: ridesWith(x, S.trips).filter((o) => !o.is_private && !o.wait).map(herz) });

/** Zugnummer und Betriebstag für die Prognose: aus der Wagenreihung oder der Fahrt-Nummer des Fahrplans («ch:1:sjyid:100001:1727-001») */
export const occKey = (d) => { const no = d?.fz?.no || /:(\d+)-\d+$/.exec(d?.ojp?.j || "")?.[1]; return no ? [d?.ojp?.d || d?.fz?.date, no] : null; };

export const inMin = (ms, now) => { const m = Math.round((ms - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`; };
/** Countdown zum nächsten Halt: unter 10 Min. sekundengenau */
export const countdown = (ms, now) => {
  if (!Number.isFinite(ms)) return "";
  const s = Math.round((ms - now) / 1e3);
  if (s <= 0) return "jetzt";
  if (s >= 600) return inMin(ms, now);
  return `in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** Angaben zu einem Wagen als Liste */
export const carFacts = (c, stop) => [c.declass && "1.-Klass-Wagen, fährt heute als 2. Klasse", c.modul && "gehört zum Modul", c.seats1 && `${c.seats1} Plätze${c.declass ? "" : " 1. Klasse"}`, c.seats2 && `${c.seats2} Plätze 2. Klasse`, c.bikes > 0 ? `${c.bikes} Velohaken` : c.bikes && "Velo-Plätze", c.bikeRes && "Velo mit Reservation", c.wheelchair && "Rollstuhlplätze",
  c.family && "Familienzone", c.business && "Businesszone", c.lowFloor && "Niederflur-Einstieg (Kinderwagen)", c.restaurant && (c.unserved ? "Speisewagen offen, aber unbedient" : "Speisewagen"), c.group && "teilweise für Gruppen reserviert", c.gapBefore && "kein Durchgang zum Nachbarwagen",
  c.to && (sameStop({ name: c.to }, { n: stop.n }) ? "endet hier" : `fährt bis ${c.to}`)].filter(Boolean);
export const carName = (c) => (c.nr ? `Wagen ${c.nr}` : `${c.pos}. Fahrzeug`);

const TAB_KEY = "komp-lv-tab";
/** want: Reiter aus der Adresse (#/live/12/conn), z. B. vom Knopf einer Mitteilung. */
export function liveSeite(id, want) {
  let locs = [], locsAt = 0, clockTz = "Europe/Zurich"; // Uhr in der Zeitzone der Strecke (im Ausland die dortige Ortszeit)
  const spd = new Map(); // Tempo der anderen aus ihren letzten zwei Standorten (Echtzeit)
  const clock = () => { const o = { hour: "2-digit", minute: "2-digit" }; try { return new Date().toLocaleTimeString("de-CH", { ...o, timeZone: clockTz }); } catch { return new Date().toLocaleTimeString("de-CH", o); } };
  // Anschlüsse am Ziel (nur eigene Fahrt): Abfahrtstafel ab der echten Ankunft, alle 2 Min. neu
  let connAll = false, conn = { board: null, at: 0, st: null, busy: false, arr: 0, fail: false };
  async function loadConn(x, arr) {
    if (conn.busy || (Date.now() - conn.at < 12e4 && Math.abs(arr - conn.arr) < 3 * 6e4)) return false;
    conn.busy = true; conn.at = Date.now(); conn.arr = arr;
    try {
      await umLoad();
      const w = walkTo(umData(), x.to_station); // Bus- oder Tramhaltestelle: Züge am Bahnhof daneben
      conn.walk = w; conn.st ||= w ? { id: w.id, name: w.name } : (await searchStations(x.to_station))[0] || null;
      if (conn.st) conn.board = await stationboard(conn.st.id, localInput(arr - 2 * 6e4, conn.st.tz || arrTz(x) || "Europe/Zurich"), "train", conn.st.tz || "");
      conn.fail = false;
    } catch { conn.fail = !conn.board; conn.at = Date.now() - 1e5; /* ohne Netz: alte Liste bleibt, in 20 s nochmals */ } finally { conn.busy = false; }
    return true;
  }
  // Gewählter Anschluss (eingecheckte Folgefahrt) mit echter Umsteigezeit
  const myConn = (x, arr, track) => {
    const n = nextTrip(x, S.trips, umData()); if (!n?.dep) return null;
    const r0 = liveStops[n.id]?.[0], d = Math.max(0, r0?.d ?? 0), dep = Date.parse(n.dep) + d * 6e4;
    const plan = Math.floor((Date.parse(n.dep) - Date.parse(x.arr)) / 6e4), buf = Math.floor((dep - arr) / 6e4), need = needTrip(umData(), x, n, track, r0?.pl), cancelled = !!liveInfo[n.id]?.cancelled, s = cancelled ? "weg" : connStatus(buf, Number.isFinite(plan) ? plan : 5, need);
    return { n, d, dep, buf, need, s, cancelled, pl: r0?.pl || null, plChg: r0?.pl && r0?.plPlan && r0.pl !== r0.plPlan ? r0.plPlan : null, z: arrTz(x),
      text: cancelled ? "fällt aus" : buf < 0 ? "fährt vor deiner Ankunft" : `${buf} Min. zum Umsteigen${s !== "ok" ? `, üblich sind ${need}` : ""}` };
  };
  // Anschlüsse am Ziel oder null: { busy } solange geladen wird
  const connInfo = (x, arr, now, track) => {
    if (!conn.board && conn.fail) return { text: "Ohne Netz gibt es keine Anschlüsse. Die App versucht es weiter.", favs: [], shown: [], more: 0 };
    if (!conn.board) return conn.st === null && conn.at ? null : { busy: true };
    const w = conn.walk, at = w ? w.name : x.to_station;
    const usual = count(S.trips.filter((o) => o.user_id === x.user_id && o.id !== x.id && o.from_station === at && o.to_station !== x.from_station).map((o) => o.to_station)).map(([n]) => n).slice(0, 5);
    const L = connectionsAt(conn.board, { arr, train: w ? "" : x.train, now, usual, data: umData(), station: at, track, walk: w?.min }); if (!L.length) return null;
    const favs = L.filter((c) => c.fav).slice(0, 3), others = L.filter((c) => !favs.includes(c)), safe = others.map((c, i) => (c.state === "ok" ? i + 1 : 0)).filter(Boolean),
      shown = connAll ? others : others.slice(0, Math.max(8, safe[2] || safe.at(-1) || 0)), need = needMin(umData(), at); // mindestens 8, und so weit, dass drei sicher erreichbare dabei sind
    return { favs, shown, more: others.length - shown.length, z: arrTz(x),
      text: w ? `Züge ab ${at}, etwa ${w.min} Min. zu Fuss von deiner Haltestelle.` : `Ab ${at}. Umsteigen dauert hier etwa ${need} Min.${need > 2 ? ", am gleichen Perron 2" : ""}.` };
  };
  // Wagenreihung (Formationsdaten, einmal pro Seite): wo hält mein Wagen?
  let fz = { raw: null, state: "idle", sel: null, car: null, n: 0, at: 0 };
  async function loadFz(x) {
    const f = x.details?.fz; if (!f || !(fz.state === "idle" || (fz.state === "fail" && fz.n < 4 && Date.now() - fz.at > 2e4))) return false; // ohne Antwort: bis zu 4 Versuche
    fz.state = "busy";
    try { const r = await formation({ evu: f.evu, date: f.date, train: f.no }); fz.raw = r.raw; fz.stand = r.at || 0; fz.state = "ok"; } catch { fz.state = "fail"; fz.n++; fz.at = Date.now(); return false; }
    return true;
  }
  // Gleis laut Wagenreihung an einem Halt (oder leer)
  const fzTrack = (x, i) => { const s = x.stops?.[i]; if (fz.state !== "ok" || !s) return ""; return coachLayout(fz.raw, { n: s.n }).find((c) => c.track)?.track || ""; };
  // Wagen und Sektor an einem Halt (wählbar) oder null
  const fzInfo = (x, p) => {
    if (fz.state !== "ok") return null;
    const S0 = x.stops || [], last = S0.length - 1, avail = fzStops(fz.raw, S0); if (!avail.length) return null;
    const auto = p.status === "before" ? 0 : last;
    let si = fz.sel ?? auto; if (!avail.some((a) => a.i === si)) si = avail.some((a) => a.i === auto) ? auto : avail[0].i;
    const stop = S0[si], dest = S0[last];
    const L = sectorOrder(coachLayout(fz.raw, { n: stop.n }, { dest: si < last ? { n: dest.n } : null }));
    const mine = coachOf(L, x.details?.wagon, x.details?.wpos), track = L.find((c) => c.track)?.track || "";
    const reach = si < last ? L.filter((c) => c.kind !== "lok" && c.reaches) : [], short = si < last && reach.length && L.some((c) => c.kind !== "lok" && c.reaches === false);
    const off = si < last ? L.filter((c) => c.kind !== "lok" && c.endsHere) : [], sel = L.find((c) => c.pos === fz.car) || null, first = L.filter((c) => c.cls === "1" || c.cls === "1/2");
    const occK = occKey(x.details), chipName = (a) => (a.i === 0 ? `Einstieg ${a.n}` : a.i === last ? `Ziel ${a.n}` : a.n), sec = mine ? sectorSpan([mine]) || "?" : "";
    return { L, mine, sel, stop, track, parts: trainParts(L), info: [...stripSummary(L), ...(fz.stand ? [`Stand ${hm(fz.stand)}`] : [])], chips: avail.map((a) => ({ i: a.i, t: chipName(a), on: a.i === si })), isShort: (c) => si < last && (c.reaches === false || c.endsHere),
      where: si === 0 ? "beim Einstieg" : si === last ? "am Ziel" : `in ${stop.n}`, name: mine ? carName(mine) : "", sec, stay: !!mine && mine.reaches === false && si < last, first: first.length ? sectorSpan(first) : "",
      missing: !mine && x.details?.wagon ? `Wagen ${x.details.wagon} ist hier nicht in der Reihung.${track ? ` Gleis ${track}.` : ""}` : "",
      warn: mine && mine.reaches === false ? [`Dein Wagen fährt nur bis ${mine.to || "vor dein Ziel"}. Für ${dest.n} in Sektor ${sectorSpan(reach)} einsteigen.`] : !mine && short ? [`Nicht alle Wagen fahren bis ${dest.n}: Sektor `, sectorSpan(reach), " nehmen."] : null, // [Text, fett, Text]
      off: off.length ? `Endet hier: Sektor ${sectorSpan(off)}, nicht einsteigen` : "", acc: accInfo(accData(), stop, track || p.platforms?.[si], mine?.sectors), occ: occK && occAt(occData(...occK), stop.n, dest.n, !!first.length),
      car: sel && { name: sel.nr ? `Wagen ${sel.nr}` : clsText(sel), text: ` · ${sel.nr ? clsText(sel) + " · " : ""}Sektor ${sel.sector || "?"}`, closed: !!sel.closed, facts: carFacts(sel, stop), btn: x.user_id !== S.me?.id || sel.kind === "lok" ? "" : sel === mine ? "Doch nicht mein Wagen" : "Hier sitze ich" },
      hint: x.user_id === S.me?.id && !mine ? "Laut Plan, kann abweichen. Tippe auf deinen Wagen, um ihn zu wählen." : "laut Plan, kann abweichen · Wagen antippen für Details" };
  };
  const t = () => tripById(id);
  const gpsOf = (x) => {
    const r = (x.user_id === S.me.id && ownPos()?.trip_id === x.id && ownPos()) || locs.find((l) => l.trip_id === x.id);
    return r ? { lat: r.lat, lon: r.lon, acc: r.acc, at: Date.parse(r.updated_at), v: r.v ?? spd.get(r.user_id)?.v, r } : null;
  };
  const prog = (x, now = Date.now()) => progressOf(x, now, gpsOf(x));
  // Reiter: eigene Wahl gilt, solange man auf der Seite ist; sonst je nach Phase
  let tab = null, pastOpen = false;
  try { if (want) sessionStorage.setItem(TAB_KEY + id, want); tab = want || sessionStorage.getItem(TAB_KEY + id) || null; } catch { tab = want || null; }
  // Phase: vor der Abfahrt, unterwegs, kurz vor dem Ziel (15 Min.), angekommen
  const phaseOf = (p, arr, now) => (p.status === "before" ? "before" : p.status === "arrived" ? "arrived" : arr - now <= 15 * 6e4 ? "soon" : "run");
  const staleOf = (x, p, now) => {
    const gps = gpsOf(x), lc = liveChecked(x.id);
    const st = p.status === "arrived" ? "" : liveState(x.id, now);
    if (st === "slow") return "Live-Daten laden noch …";
    if (st === "net") return "Live-Daten nicht erreichbar, neuer Versuch folgt";
    const ages = [p.src === "gps" && gps ? now - gps.at : 0, lc ? now - lc : 0].filter((a) => a > 6e4);
    return ages.length ? `Daten veraltet (vor ${Math.max(1, Math.round(Math.max(...ages) / 6e4))} Min.)` : "";
  };
  // Halt, auf den der Countdown zählt: der nächste, ausser er fällt aus (dann der nächste, an dem der Zug hält)
  const target = (p) => {
    if (p.status === "before") return 0;
    if (!p.gone[p.next]) return p.next;
    const k = p.gone.findIndex((g, i) => i > p.next && !g);
    return k > 0 ? k : p.next;
  };
  // Werte, die sich jede Sekunde ändern (werden ohne Neuaufbau direkt gesetzt)
  const dyn = (x, p, now) => {
    const S0 = x.stops || [], arr = p.eta.at(-1), gps = gpsOf(x), nEta = p.eta[target(p)];
    const v = p.src === "gps" && gps?.v != null && now - gps.at < 6e4 ? Math.round(gps.v * 3.6) : null;
    return {
      in: p.status === "arrived" ? "" : countdown(nEta, now),
      km: `${p.status === "running" ? p.km.toFixed(1) : Math.round(p.km)} von ${Math.round(p.total)} km`,
      left: p.status === "arrived" ? "–" : inMin(arr, now).replace("in ", ""),
      fresh: v != null ? `${v} km/h` : "",
      stale: staleOf(x, p, now), ruhe: ruheRest(),
      bar: `${(p.f * 100).toFixed(1)}%`, key: `${p.status}|${p.next}|${p.src}|${S0.length}|${phaseOf(p, arr, now)}`,
    };
  };
  // Halte mit geplanter und erwarteter Zeit
  const stopRows = (x, p, z) => {
    const S0 = x.stops || [], last = S0.length - 1, before = p.status === "before";
    return S0.map((s, i) => {
      const plan = i === 0 && x.dep ? +new Date(x.dep) : i === last && x.arr ? +new Date(x.arr) : s.t ? +new Date(s.t) : NaN, d = Number.isFinite(plan) ? Math.round((p.eta[i] - plan) / 6e4) : 0, ab = i && i < last && p.stops[i].ab ? +new Date(p.stops[i].ab) : null, T = Number.isFinite(plan) ? plan : null;
      return { n: s.n, z: z(i), gone: !!p.gone[i], passed: p.status === "arrived" || (!before && i < p.next), here: !before && p.status !== "arrived" && i === p.next,
        ...(i ? { an: T, ab, ran: d > 0 ? p.eta[i] : 0, rab: ab && p.etd[i] - ab >= 6e4 ? p.etd[i] : 0 } : { an: null, ab: T, ran: 0, rab: d > 0 ? p.eta[0] : 0 }),
        pl: p.gone[i] ? "" : p.platforms[i] || "", plOld: p.platforms[i] && p.platformPlan[i] && p.platformPlan[i] !== p.platforms[i] ? p.platformPlan[i] : "" };
    });
  };

  /** Alles zum Zeichnen oder null (Fahrt fehlt noch) */
  function data() {
    const x = t(), now = Date.now(); if (!x) return null;
    const S0 = x.stops || [], p = prog(x, now), arr = p.eta.at(-1), last = S0.length - 1;
    const late = Math.round((arr - +new Date(x.arr)) / 6e4) || 0, z = (i) => S0[i]?.z || (i === last ? arrTz(x) : undefined);
    const before = p.status === "before", arrived = p.status === "arrived", nI = before ? 0 : p.next, ns = S0[nI], tI = target(p), nEta = p.eta[tI], nPl = p.platforms[tI] || "", nChg = nPl && p.platformPlan[tI] && p.platformPlan[tI] !== nPl;
    const own = x.user_id === S.me.id, running = isActive(x, now), phase = phaseOf(p, arr, now);
    clockTz = z(nI) || arrTz(x) || "Europe/Zurich";
    const gone = !before && !arrived && !!p.gone[nI]; // Fällt der nächste Halt aus: Name durchgestrichen, Hinweis, und wo der Zug als Nächstes hält
    const next = arrived ? { small: "Angekommen", name: x.to_station, time: hm(arr, arrTz(x)), gone: false, alert: "", then: "", pl: "", plOld: "" }
      : { small: before ? `Abfahrt ab ${S0[0]?.n || x.from_station}` : "Nächster Halt", name: before ? hm(nEta, z(0)) : ns?.n || x.to_station, gone, alert: gone ? `Zug hält nicht in ${ns?.n}` : "", then: gone && tI !== nI ? S0[tI].n : "",
        time: !before && Number.isFinite(nEta) && (!gone || tI !== nI) ? hm(nEta, z(tI)) : "", pl: !gone || tI !== nI ? nPl : "", plOld: nChg ? p.platformPlan[tI] : "" };
    // Meldungen zum Zug (Fahrplandienst) und Störungen auf der Strecke (SIRI-SX), ohne Doppelte, ohne Lifte unterwegs
    const sxs = !arrived ? sxForTrip(sxNow(Math.max(Date.now(), Date.parse(x.dep) || 0)), x, lineNo(x)) : [];
    const M = [...(p.info?.situations || []).map((m) => ({ t: m.summary, d: m.detail })), ...sxs.map((m) => ({ t: m.title, d: [m.consequence, m.duration].filter(Boolean).join(" ") || m.text, lift: m.lift }))]
      .filter((m, i, a) => m.t && a.findIndex((o) => o.t === m.t) === i);
    const F = !arrived || own ? fzInfo(x, p) : null; // nach der Ankunft nur noch, um den eigenen Wagen zu wählen
    const c = own && !arrived ? myConn(x, arr, p.platforms[last]) : null, near = arr - now < 90 * 6e4;
    const I = own && !arrived && near && (!c || c.s !== "ok") ? connInfo(x, arr, now, p.platforms[last]) : null;
    // Kurz vor dem Ziel: wo sind Treppe und Lift am Ankunftsgleis?
    const dTrack = F ? fzTrack(x, last) || p.platforms[last] : p.platforms[last], dAcc = phase === "soon" && S0[last] ? accessAt(accData(), S0[last], dTrack) : null;
    // Reiter (nur die, die etwas zeigen)
    const T = [["stops", "Halte"], ["map", "Karte"], F && ["fz", "Wagen"], (c || I) && ["conn", c ? "Anschluss" : "Anschlüsse"], M.length && ["msg", `Meldungen ${M.length}`]].filter(Boolean);
    const cur = T.some(([k]) => k === tab) ? tab : phase === "before" && F ? "fz" : phase === "soon" && (c || I) ? "conn" : "stops";
    const nPast = p.status === "running" && p.next >= 3 ? p.next - 1 : 0; // vorbeigefahrene bis auf den letzten einklappen, erst ab zwei früheren Halten
    const nx = own && activePlan(myPlans(), now), w = own ? walkTo(umData(), x.to_station) : null;
    return { x, now, p, own, arr, late, plan: late <= 0 && !arrived && liveState(x.id) !== "ok", phase, // plan: noch keine Live-Daten, die Zeit ist die vom Fahrplan
      running, arrived, gps: p.src === "gps", next, D: dyn(x, p, now), clock: clock(), arrText: hm(arr, arrTz(x)), mates: ridesWith(x, S.trips).map((o) => o.rider),
      banners: [p.info?.cancelled && { k: "bad", t: "Dieser Zug fällt aus. Prüfe deine Verbindung." }, !running && !arrived && !before && { k: "warn", t: "Diese Fahrt läuft gerade nicht." }, want === "fz" && !F && fz.state === "fail" && { k: "warn", t: "Die Wagenreihung ist gerade nicht abrufbar." }].filter(Boolean),
      M, bigM: M.filter((m) => !m.lift), sx: sxs.length > 0, F, c, I, dTrack, dAcc, T, cur,
      stopsSum: arrived || before ? `${S0.length} Halte` : p.next < last ? `noch ${last - p.next} bis zum Ziel` : "Ziel ist der nächste Halt",
      nPast, hidePast: nPast > 0 && !pastOpen, rows: cur === "stops" ? stopRows(x, p, z) : [],
      planHere: !!nx && sameStop({ name: nx.leg.from.n }, { n: x.to_station }), // Gespeicherte Reise: nächster Zug ab diesem Ziel gleich hier einchecken
      fertig: own && arrived ? abschluss(x) : null, herz: !own && !x.wait ? herz(x) : null,
      nummer: own ? nummerFeld(x) : null, teil: own && fz.state === "ok" && S0.length ? teilFeld(x, sectorOrder(coachLayout(fz.raw, { n: S0[0].n })), now) : null, ruhe: own && infoOf(x).route === "rail", walk: w ? w.name : "" }; // ruhe: Versuch Laufruhe messen (nur für ein Konto, siehe laufruhe.js)
  }

  // Check-in vorbereiten (Umsteigen: gleiche Kette) → Adresse der Check-in-Seite
  const prepare = (st, o) => { try { sessionStorage.setItem("komp-ck", JSON.stringify({ st, ...o })); } catch { /* privat */ } return "#/checkin/" + encodeURIComponent(st); };
  return {
    data, trip: t, gpsOf, clock,
    /** Sekundenwerte { x, p, D } oder null */
    now() { const x = t(); if (!x) return null; const n = Date.now(), p = prog(x, n); return { x, p, D: dyn(x, p, n) }; },
    setTab(k) { tab = k; try { sessionStorage.setItem(TAB_KEY + id, k); } catch { /* privat */ } },
    moreConn() { connAll = true; }, togglePast() { pastOpen = !pastOpen; },
    setStop(i) { fz.sel = i; fz.car = null; }, setCar(pos) { fz.car = fz.car === pos ? null : pos; },
    /** Angetippter Wagen ist meiner (oder doch nicht mehr) → Text für die Meldung */
    async sitHere() {
      const x = t(), F = x && fzInfo(x, prog(x)), c = F?.sel; if (!c || !F.car.btn) return "";
      const off = c === F.mine; if (!(await wagenSpeichern(x.id, off ? null : c, F.L, off ? 0 : vonVorne(sectorOrder(coachLayout(fz.raw, { n: x.stops[0].n })), c.pos)))) return "Nicht gespeichert, kein Netz?";
      fz.car = null; return off ? "Kein Wagen mehr gewählt" : `${carName(c)} ist dein Wagen`;
    },
    /** Weiter ab dem Ziel, Abfahrten ab der (echten) Ankunft; train: mit dem Zug ab dem Bahnhof neben der Haltestelle */
    goOn(train) {
      const x = t(); if (!x) return "";
      const arr = prog(x).eta.at(-1), w = train ? walkTo(umData(), x.to_station) : null;
      return prepare(w?.name || x.to_station, { prev: x.id, ...(w ? { mode: "rail" } : {}), when: localInput(Number.isFinite(arr) ? arr : Date.parse(x.arr), arrTz(x) || "Europe/Zurich") });
    },
    /** Anschluss antippen: Check-in mit dieser Abfahrt */
    take(key) {
      const x = t(); if (!x || !conn.board) return "";
      const p = prog(x), c = connectionsAt(conn.board, { arr: p.eta.at(-1), train: conn.walk ? "" : x.train, data: umData(), station: conn.walk?.name || x.to_station, track: p.platforms.at(-1), walk: conn.walk?.min }).find((c) => c.key === key); if (!c) return "";
      return prepare(conn.walk?.name || x.to_station, { prev: x.id, ...(conn.walk ? { mode: "rail" } : {}), when: localInput(c.j.stop.departure, conn.st?.tz || arrTz(x) || "Europe/Zurich"), dep: c.j.stop.departure, name: c.j.name, to: c.j.to });
    },
    ruhe(changed) { const x = t(); if (x) ruheStart(x.id, () => { const g = gpsOf(x); return g?.v != null && Date.now() - g.at < 2e4 ? g.v * 3.6 : null; }, changed); },
    /** Laden im Hintergrund. paint: neu zeichnen, fast: nur Sekundenwerte. Gibt eine Funktion zum Beenden zurück. */
    start(paint, fast) {
      let stop = false, begun = false;
      const again = (ch) => ch && !stop && paint(), redraw = () => again(true);
      const tick = async (gap = 3e4) => {
        const x = t(); if (stop || document.hidden || !x) return;
        begun = true;
        keepAwake(isActive(x));
        refreshDelay(x, redraw, gap); saveRealDelay(x); ruheSenden().then(again);
        if (x.user_id === S.me.id) nummerSuchen().then(redraw); // fehlt die Fahrzeugnummer: nochmals suchen
        const p = prog(x), arr = p.eta.at(-1);
        loadFz(x).then(again); umLoad().then(again); accLoad().then(again);
        const ok = occKey(x.details); if (ok) occLoad(...ok).then(again);
        const nx = x.user_id === S.me.id && nextTrip(x, S.trips, umData()); if (nx) refreshDelay(nx, redraw, gap); // Live-Daten des Anschlusses
        if (x.user_id === S.me.id && p.status !== "arrived" && arr - Date.now() < 90 * 6e4) loadConn(x, arr).then(again);
        if (Date.now() - locsAt > 3e4) { locsAt = Date.now(); locs = await livePositions().catch(() => locs); } // Echtzeit unten; das hier nur zur Sicherheit
        redraw();
      };
      // Standorte der anderen in Echtzeit (sobald gesendet), mit Tempo aus den letzten zwei Punkten
      const offRt = subscribeLive((r) => {
        const old = locs.find((l) => l.user_id === r.user_id), at = Date.parse(r.updated_at);
        if (old) { const o = spd.get(r.user_id), prev = { lat: old.lat, lon: old.lon, acc: old.acc, at: Date.parse(old.updated_at) }; spd.set(r.user_id, { v: speedOf(prev, { lat: r.lat, lon: r.lon, acc: r.acc, at }, o?.v ?? null) }); }
        locs = [...locs.filter((l) => l.user_id !== r.user_id), r];
        if (!stop) fast();
      }, (uid) => { locs = locs.filter((l) => l.user_id !== uid); });
      const offOwn = onOwnPos(() => { if (!stop && !document.hidden) fast(); }); // eigener GPS-Punkt: sofort
      const sxTick = () => { if (!document.hidden) sxLoad().then(redraw); };
      // Bildschirm wieder an: gleich weiterrücken und sofort neue Live-Daten holen, nicht erst beim nächsten Takt
      const wake = () => { if (stop || document.hidden) return; fast(); locsAt = 0; tick(3e3); sxTick(); };
      document.addEventListener("visibilitychange", wake);
      tick(); sxTick();
      // Fahrt beim Öffnen noch nicht geladen (z. B. aus einer Mitteilung): loslegen, sobald sie da ist, nicht erst beim nächsten Takt
      const early = setInterval(() => { if (begun || stop) clearInterval(early); else tick(); }, 200);
      const ivs = [early, setInterval(() => tick(), 5000), setInterval(sxTick, 60e3), setInterval(() => { if (!stop && !document.hidden) fast(); }, 1000)];
      return () => { stop = true; document.removeEventListener("visibilitychange", wake); ruheStop(); ivs.forEach(clearInterval); offRt(); offOwn(); keepAwake(false); };
    },
  };
}
