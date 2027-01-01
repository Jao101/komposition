// Wagenreihung an einem Halt aus den Formationsdaten (opentransportdata.swiss, formations_full).
// coachLayout(raw, stop, { dest }) → Wagen in der Reihenfolge der Formation (position), nur die, die dort halten:
//   { pos, nr, sector ("B,C"), sectors: ["B","C"], cls, kind, closed, track, len, seats1, seats2, bikes (-1 = ja, Anzahl unbekannt),
//     wheelchair, family, business, stroller, lowFloor, restaurant, unserved, group, declass (1. Klasse, fährt als 2.), modul, gapBefore, to, endsHere, putAway, reaches }
// stop = { n: Name, id: UIC (optional) }; dest = Ziel der Fahrt (dann sagt reaches, ob der Wagen bis dorthin fährt).
// Klasse aus dem Typ (A = 1., B = 2., AB = beide, WR = Speisewagen), sonst aus den Sitzplätzen.
import { findFormations, sameStop, unitOfVehicle } from "./types.js";

const clsOf = (t = "", s1 = 0, s2 = 0) => {
  t = String(t).replace(/-.*$/, "");
  if (/^WR|^ARm|^WRm/i.test(t)) return "WR";
  if (/^AB/.test(t)) return "1/2";
  if (/^A/.test(t)) return "1";
  if (/^B/.test(t)) return "2";
  return s1 && s2 ? "1/2" : s1 ? "1" : s2 ? "2" : "";
};
const n0 = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 0);

// Kurztext der Kundeninformation (formationShortString), z. B. «@A,[(LK,2:18#BHP;VH@B,FA:9#NF)],F»:
// @ Sektor · [ ] Zug (ausserhalb: abgestellte Fahrzeuge, F = Lücke) · ( ) kein Durchgang · Typ:Wagennummer#Angebote · «-» geschlossen, «%» Restaurant unbedient, «>» und «=» Gruppen.
// Er sagt, was am Zug angeschrieben ist, auch wenn ein 1.-Klass-Wagen als 2. Klasse fährt.
const TYPES = { 1: "1", 2: "2", 12: "1/2", FA: "2", W1: "1", W2: "2", WR: "WR" }, ART = { CC: "Liegewagen", WL: "Schlafwagen", D: "Gepäckwagen" };
export function parseShort(text) {
  const s = String(text || ""), out = [];
  let sec = "", inside = !s.includes("["), gap = false, vor = "";
  for (const m of s.matchAll(/@([A-Z])|([[\]()])|([^@,[\]()]+)/g)) {
    if (m[1]) { // Sektorwechsel direkt nach einem Wagen: Der Wagen steht in beiden
      const last = s[m.index - 1] !== "," && inside && out.at(-1); sec = m[1];
      if (last && !last.sectors.includes(sec)) last.sectors.push(sec);
    } else if (m[2] === "[") inside = true;
    else if (m[2] === "]") { inside = false; const n = s[m.index + 1] === "@" && s[m.index + 2]; if (n && out.length && !out.at(-1).sectors.includes(n)) out.at(-1).sectors.push(n); }
    else if (m[2]) gap = true;
    else {
      const c = /^([-%>=]*)([A-Z]?[A-Z]|W[12]|\d{1,2})?(?::(\d+))?(?:#(.*))?$/.exec(m[3]); if (!c) return null; // unbekannte Schreibweise: nicht raten
      if (!c[2] && c[1] && s[m.index + m[3].length] === "(") { vor = c[1]; continue; } // «-(2,-12»: Zeichen vor der Klammer gehört zum ersten Wagen
      if (!c[2]) { const l = inside && out.at(-1); if (l && c[3]) l.nr = String(+c[3]); if (l && c[4]) l.offers.push(...c[4].split(";")); continue; } // «2):20#NF»: Nummer und Angebote nach der Klammer
      const flags = vor + c[1]; vor = "";
      if (!inside || c[2] === "F" || c[2] === "X") continue;
      out.push({ type: c[2], nr: c[3] ? String(+c[3]) : "", flags, offers: c[4] ? c[4].split(";") : [], sectors: sec ? [sec] : [], gapBefore: out.length > 0 && gap }); gap = false;
    }
  }
  return out;
}

const evnOf = (v) => v.vehicleIdentifier?.evn || "";
const listOf = (v) => v.formationVehicleAtScheduledStops || [];
/** Fahrzeuge, die ab diesem Halt fahren. Wendet der Zug unterwegs (IC 8 in Bern), gibt es je Abschnitt eine eigene Reihung mit den gleichen Wagen. */
function activeAt(forms, stop) {
  const F = forms.map((f) => (f?.formationVehicles || []).filter((v) => listOf(v).some((x) => sameStop(x.stopPoint, stop)))).filter((V) => V.length);
  if (F.length < 2) return F.flat();
  const seen = new Set(), twice = F.flat().some((v) => evnOf(v) && (seen.has(evnOf(v)) || !seen.add(evnOf(v))));
  const fits = (v) => {
    const all = listOf(v), at = (q) => (q?.name || q?.uic ? all.findIndex((x) => sameStop(x.stopPoint, { n: q.name, id: q.uic })) : -1), k = all.findIndex((x) => sameStop(x.stopPoint, stop));
    const a = at(v.vehicleProperties?.fromStop), b = at(v.vehicleProperties?.toStop);
    return a >= 0 && b >= 0 ? a <= k && (k < b || (k === b && k === all.length - 1)) : null;
  };
  const hit = F.map((V) => V.filter((v) => fits(v))).filter((V) => V.length);
  return hit.length ? hit.flat() : twice ? F[0] : F.flat();
}
/** Endziel eines Wagens über die Abschnitte hinweg: { name, uic } */
function goalOf(v, forms) {
  let to = v.vehicleProperties?.toStop || {};
  for (let n = 0; evnOf(v) && n < 6; n++) {
    const next = forms.flatMap((f) => f?.formationVehicles || []).find((o) => evnOf(o) === evnOf(v) && o !== v && sameStop(o.vehicleProperties?.fromStop, { n: to.name, id: to.uic }) && !sameStop(o.vehicleProperties?.toStop, { n: to.name, id: to.uic }));
    if (!next) break;
    to = next.vehicleProperties.toStop || {}; v = next;
  }
  return to;
}

/** Modul: zusätzliche Wagen an einem Zug mit Lok, ohne Durchgang zum Rest. Der Teil mit Steuerwagen (Bt, ADt …) ist der eigentliche Zug. */
function markModul(out) {
  if (!out.some((c) => c.kind === "lok")) return; // zwei gekuppelte Triebzüge sind kein Modul
  const G = [];
  for (const c of out) (!G.length || c.gapBefore ? G[G.push([]) - 1] : G.at(-1)).push(c);
  const W = G.filter((g) => g.some((c) => c.kind !== "lok")), own = W.filter((g) => g.some((c) => /^[A-Z]+t/.test(c.type)));
  if (W.length !== 2 || own.length === 2) return;
  const add = own.length ? W.find((g) => g !== own[0]) : W[0].length === W[1].length ? null : W[0].length < W[1].length ? W[0] : W[1];
  add?.forEach((c) => (c.modul = true));
}

const shorts = (raw) => (Array.isArray(raw?.formationsAtScheduledStops) ? raw.formationsAtScheduledStops : []).map((x) => ({ x, K: parseShort(x?.formationShort?.formationShortString) || [] }));
/** Anzahl Wagen (ohne Lok) laut Kurztext. Für Antworten ohne Fahrzeugliste: Der Dienst liefert dann nur die Reihung pro Halt (Edge Function «formation», Ersatzweg). */
export const shortCars = (raw) => Math.max(0, ...shorts(raw).map(({ K }) => K.filter((c) => c.type !== "LK").length));
/** Ersatz für fehlende Fahrzeugdaten: aus dem Kurztext an diesem Halt. Position wie am ersten Halt, auch wenn der Zug unterwegs wendet. */
function fromShort(raw, stop) {
  const S = shorts(raw), h = S.find(({ x }) => sameStop(x.scheduledStop?.stopPoint, stop)); if (!h?.K.length) return [];
  const nrs = (K) => K.map((c) => c.nr).filter(Boolean), a = nrs(S.find(({ K }) => K.length)?.K || []), b = nrs(h.K), turned = b.length > 1 && a.length === b.length && a.join() !== b.join() && a.join() === [...b].reverse().join();
  const { stopPoint, track = "" } = h.x.scheduledStop;
  return h.K.map((c, i) => ({ position: turned ? h.K.length - i : i + 1, number: c.nr, formationVehicleAtScheduledStops: [{ stopPoint, track }] }));
}

export function coachLayout(raw, stop, { dest } = {}) {
  raw = typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
  const forms = findFormations(raw) || [];
  if (!stop) return [];
  const only = !forms.some((f) => f?.formationVehicles?.length); // nur der Kurztext pro Halt
  const V = only ? fromShort(raw, stop) : activeAt(forms, stop).sort((a, b) => (+a.position || 0) - (+b.position || 0));
  const halts = Array.isArray(raw?.formationsAtScheduledStops) ? raw.formationsAtScheduledStops : [], hi = halts.findIndex((x) => sameStop(x?.scheduledStop?.stopPoint, stop)), short = halts[hi]?.formationShort;
  // Kurztext nur nehmen, wenn er zu den Fahrzeugen passt; sonst zählen wie früher die Fahrzeugdaten allein
  let K = parseShort(short?.formationShortString); if (!K || K.length !== V.length || !K.length) K = null;
  const free = new Set(V), pick = (c, i) => { const v = (!only && c.nr && V.find((x) => String(x.number || "") === c.nr)) || V[i]; return free.delete(v) ? v : null; };
  const rows = K ? K.map((c, i) => [pick(c, i), c, i]) : V.map((v, i) => [v, null, i]);
  if (K) for (const r of rows) r[0] ||= [...free].find((x) => free.delete(x));
  // Position über den ganzen Lauf gleich halten (nach dem Wenden zählt der Dienst von der anderen Seite)
  const base = new Map((forms.find((f) => f?.formationVehicles?.length)?.formationVehicles || []).map((v) => [evnOf(v), +v.position || 0])), stable = forms.length > 1 && V.every((v) => evnOf(v) && base.has(evnOf(v)));
  const out = rows.map(([v, c, i]) => {
    const all = listOf(v), k = all.findIndex((x) => sameStop(x.stopPoint, stop)), at = all[k] || {}, t = v.vehicleIdentifier?.typeCodeName || "", P = v.vehicleProperties || {}, pic = P.pictoProperties || {}, acc = P.accessibilityProperties || {}, st = String(P.trolleyStatus || ""), has = (x) => !!c?.offers.includes(x);
    const seats1 = n0(P.number1class), seats2 = n0(P.number2class), built = clsOf(t, seats1, seats2);
    const lok = c ? c.type === "LK" : /^(Re|Ae|Ee|Am|Ge)\b|^(Re|Ae)\s?\d/i.test(t);
    let cls = lok ? "" : c && TYPES[c.type] ? TYPES[c.type] : c && ART[c.type] ? "" : built;
    if (!c && /Deklassiert/.test(st) && built !== "WR") cls = "2";
    const declass = !lok && cls === "2" && (built === "1" || built === "1/2" || /Deklassiert/.test(st));
    const sectors = c ? c.sectors : String(at.sectors || "").split(/[,\s]+/).map((s) => s.trim().toUpperCase()).filter((s) => s && s !== "N/A");
    const goal = (short?.vehicleGoals || []).find((g) => c && g.fromVehicleAtPosition <= i + 1 && i + 1 <= g.toVehicleAtPosition)?.destinationStopPoint, G = goal?.name || goal?.uic ? goal : goalOf(v, forms), toName = G.name || "";
    const idx = (q) => halts.findIndex((x) => sameStop(x?.scheduledStop?.stopPoint, q)), gi = dest && goal ? idx({ n: G.name, id: G.uic }) : -1, di = gi >= 0 ? idx(dest) : -1;
    return {
      pos: stable ? base.get(evnOf(v)) : +v.position || 0, nr: c?.nr || (v.number ? String(v.number) : ""), unit: unitOfVehicle(v).unit || "", type: t, sector: sectors.join(","), sectors, cls, kind: lok ? "lok" : "wagen", art: (c && ART[c.type]) || "",
      closed: c ? c.flags.includes("-") || /^Geschlossen/.test(st) : !!P.closed || /^Geschlossen/.test(st), declass, track: (at.track !== "N/A" && at.track) || "", len: n0(P.length) || (lok ? 19 : 26),
      seats1, seats2, bikes: n0(P.numberBikeHooks) || (pic.bikePicto || P.bikePlatform || has("VH") || has("VR") ? -1 : 0), bikeRes: has("VR"), // -1: Velo möglich, Anzahl unbekannt
      wheelchair: !!pic.wheelchairPicto || n0(acc.numberWheelchairSpaces) > 0 || !!acc.disabledCompartment || has("BHP"),
      family: !!pic.familyZonePicto || c?.type === "FA" || has("FZ"), business: !!pic.businessZonePicto || has("BZ"), stroller: !!pic.strollerPicto || !!P.lowFloorTrolley || has("KW"),
      lowFloor: !!P.lowFloorTrolley || has("NF"), restaurant: cls === "WR" || c?.type === "W1" || c?.type === "W2" || n0(P.numberRestaurantSpace) > 0, unserved: !!c?.flags.includes("%") || /^RestaurantUnbedient/.test(st),
      group: !!c && /[>=]/.test(c.flags), gapBefore: c ? c.gapBefore : at.accessToPreviousVehicle === false, modul: false,
      to: toName, endsHere: !!toName && sameStop({ name: toName, uic: G.uic }, stop),
      reaches: !dest || (only && di < 0) ? null : di >= 0 ? gi >= di : all.slice(k + 1).some((x) => sameStop(x.stopPoint, dest)) || sameStop(at.stopPoint, dest),
    };
  });
  for (const c of out) c.putAway = c.endsHere && rows.some(([v]) => (stable ? base.get(evnOf(v)) : +v.position || 0) === c.pos && v.vehicleProperties?.vehicleWillBePutAway);
  if (K) markModul(out);
  return out;
}
/** Eigener Wagen (Nummer wie im Check-in eingetragen) in der Reihung, oder null. */
export const coachOf = (layout, wagon, wpos) => { const w = String(wagon || "").replace(/\D/g, ""); return (w && layout.find((c) => c.nr === w)) || (wpos && layout.find((c) => c.pos === +wpos)) || null; };

/**
 * Reihung so drehen, dass Sektor A links ist (wie die Sektortafeln am Perron). Gibt eine neue Liste zurück;
 * gapLeft = kein Durchgang zum Wagen links davon (gapBefore gilt in Formations-Reihenfolge).
 * Sektoren pro Wagen kommen in den Daten von vorne nach hinten («C,B»); hier werden sie von links nach rechts sortiert.
 * Fahrtrichtung: Fahrzeug 1 (kleinste Position) ist vorne (geprüft mit echter Reihung und Perron-Anzeige, R1 Delémont).
 * Die Liste trägt dir = "right" | "left": wohin der Zug auf dem Bild fährt.
 */
export function sectorOrder(L) {
  const f = L.find((c) => c.sectors[0]), l = [...L].reverse().find((c) => c.sectors[0]);
  const mid = (c) => c.sectors.reduce((n, x) => n + x.charCodeAt(0), 0) / c.sectors.length; // Mitte der Sektoren eines Wagens
  const rev = !!(f && l && f !== l && mid(f) > mid(l)), D = rev ? [...L].reverse() : [...L];
  const out = D.map((c, i) => { const sectors = [...c.sectors].sort(); return { ...c, sectors, sector: sectors.join(","), gapLeft: i > 0 && (rev ? !!D[i - 1].gapBefore : !!c.gapBefore) }; });
  out.dir = L.length > 1 ? (rev ? "right" : "left") : null;
  return out;
}

/** Der wievielte Wagen von vorne (ohne Lok)? L aus sectorOrder, pos = Position in der Reihung. 0 = unbekannt */
export function vonVorne(L, pos) {
  const W = (L.dir === "right" ? [...L].reverse() : [...L]).filter((c) => c.kind !== "lok");
  return W.findIndex((c) => c.pos === +pos) + 1;
}

/**
 * Sektor-Band über dem Zug: [{ s: "A", len }] in der Reihenfolge der Wagen. Ein Wagen über zwei Sektoren zählt halb-halb.
 * L ist schon in Perron-Reihenfolge (sectorOrder).
 */
export function sectorBand(L) {
  const band = [];
  for (const c of L) {
    const S = c.sectors.length ? c.sectors : [band.at(-1)?.s || ""];
    for (const s of S) {
      const part = c.len / S.length, last = band.at(-1);
      if (last && last.s === s) last.len += part; else band.push({ s, len: part });
    }
  }
  return band;
}

/** Sektorbereich als Text: ["A","B","C"] → "A–C", ["D"] → "D", ["A","D"] → "A, D" (dazwischen nichts). */
export const sectorSpan = (cars) => {
  const s = [...new Set(cars.flatMap((c) => c.sectors))].sort();
  const R = []; for (const x of s) { const l = R.at(-1); if (l && x.charCodeAt(0) === l[1].charCodeAt(0) + 1) l[1] = x; else R.push([x, x]); }
  return R.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(", ");
};

/**
 * Geteilte Züge: Gruppen nach Endziel der Wagen (ohne Lok). Nur wenn es mehr als ein Ziel gibt, sonst [].
 * → [{ to, cars, span }] in Perron-Reihenfolge.
 */
export function trainParts(L) {
  const groups = [];
  for (const c of L) {
    if (c.kind === "lok" || !c.to || c.endsHere) continue; // Wagen, die hier enden, fahren nicht weiter
    const g = groups.find((x) => x.to === c.to);
    if (g) g.cars.push(c); else groups.push({ to: c.to, cars: [c] });
  }
  return groups.length > 1 ? groups.map((g) => ({ ...g, span: sectorSpan(g.cars) })) : [];
}

/** Halte der Fahrt, an denen es eine brauchbare Reihung (mit Sektoren) gibt: [{ i, n }] */
export const fzStops = (raw, stops) => (stops || []).map((s, i) => ({ i, n: s.n })).filter((s) => { const L = coachLayout(raw, { n: s.n }); return L.length > 1 && L.some((c) => c.sector); });
