// Fahrt-Seite, Bearbeiten, Billett, Löschen, Teilen: gleiche Auswahl und Texte wie js/views/trip.js, als Daten statt HTML
import { S, tripById, mine } from "../../../js/store.js";
import { uniq } from "../../../js/lib/util.js";
import { ago, hm, dateDe, dateShort, duration, minutes, num, actualArr, earlyText, depTz, arrTz, zurichDate } from "../../../js/lib/format.js";
import { lineOf, ensureRoute } from "../../../js/maps.js";
import { infoOf } from "../../../js/lib/modes.js";
import { ruheZeile } from "../../../js/laufruhe.js";
import { tagsOf } from "../../../js/lib/tags.js";
import { timeOf, dateOf, wagenText, wagenWahl } from "../../../js/lib/tripedit.js";
import { operatorChoices, typeFor, FLEET, fleetNumbers, fleetGroupOf, busNr } from "../../../js/lib/types.js";
import { fleetDefault, nrsOf, toggleNr } from "../../../js/views/fleetpick.js";
import { ridesWith, sharedPart, vehicleWord } from "../../../js/lib/together.js";
import { isActive } from "../../../js/live.js";
import { newInAlbum } from "../../../js/lib/album.js";
import { newOn } from "../../../js/netz.js";
import { unitPrice } from "../../../js/worth.js";
import { suggested, fareInfo, usePass, addComment, alsoTrwl, freshTrip, deleteTrip, saveTrip, saveTicket, viaNamesOf } from "../../../js/tripsave.js";
import { TICKETS, ticketName, ticketOf } from "../../../js/lib/tickets.js";
import { abroad, upgradeOn } from "../../../js/lib/passes.js";
import { myPasses } from "../../../js/passes.js";
import { statusUrl } from "../../../js/lib/trwl.js";
import { linkMissing } from "../../../js/trwllink.js";
import { statusGone, knownGone } from "../../../js/traewelling.js";
import { fitLine, cardText } from "../../../js/lib/tripcard.js";
import { sb } from "../../../js/api.js";
import { load } from "../../../js/store.js";
import { toast, vtype, confirmSheet, ask } from "../../../js/ui.js";
import { badge, av } from "./teile.js";

const redraw = () => __host.emit("change", "");
const found = new Map(); // neu entdeckte Strecke je Fahrt
const route = (t) => `${t.from_station} → ${t.to_station}`;

export function tripPage({ id }) {
  const x = tripById(id); if (!x) return { gone: true, loaded: S.loaded };
  const own = x.user_id === S.me.id, d = x.details || {}, L = S.likes.filter((l) => l.trip_id === x.id), C = S.comments.filter((c) => c.trip_id === x.id), nrs = x.vehicle_numbers || [];
  const mates = ridesWith(x, S.trips), same = nrs.length ? uniq(S.trips.filter((o) => o.user_id !== x.user_id && !o.is_private && !mates.includes(o) && (o.vehicle_numbers || []).some((n) => nrs.includes(n))).map((o) => o.rider)) : [];
  const prev = x.previous_id && tripById(x.previous_id), stops = (x.stops || []).filter((s) => s.n), late = actualArr(x), f = found.get(x.id), m = infoOf(x), P = (x.stops || []).filter((s) => s.c), times = !!(x.dep && x.arr);
  const wahl = own && wagenWahl(x, zurichDate());
  const rows = [earlyText(x) && ["Abfahrt", earlyText(x)], (wagenText(d) || wahl) && ["Wagen", wagenText(d) || "–", wahl && (wagenText(d) ? "Ändern" : "Wählen")], d.seat && ["Sitzplatz", d.seat], d.class && ["Klasse", d.class], !own && d.ticket && ["Billett", ticketName(d.ticket, abroad(x) === false)], d.checked && ["Kontrolle", "Ticket kontrolliert"], own && ruheZeile(x) && ["Laufruhe", ruheZeile(x)]].filter(Boolean);
  const fare = own && !x.wait ? fareInfo(x) : null;
  return {
    id: x.id, own, wait: x.wait ? "Wird gesendet, sobald du wieder Netz hast." : "", uid: x.user_id, av: av(x.rider, x.user_id), rider: x.rider || "", sub: `${dateDe(x.traveled_on)} · ${ago(x.created_at)}${x.is_private ? " · privat" : ""}`, points: x.points ? `${x.points} P.` : "",
    badge: badge(x), route: route(x), dep: times ? hm(x.dep, depTz(x)) : "", arr: times ? hm(x.arr, arrTz(x)) : "", real: times && late ? hm(late, arrTz(x)) : "", dur: times ? duration(minutes(x)) : "",
    km: x.km ? `${num(x.km)} km` : "", late: x.delay_min ? `+${x.delay_min}' Verspätung` : "", ontime: !x.delay_min && times && +new Date(x.arr) < Date.now(),
    album: own ? newInAlbum(mine(), x.id).map((n) => ({ key: n.card.key, t: n.isNew ? `Neu im Album: ${n.card.name}` : n.nrs.length === 1 ? `Neues Fahrzeug: ${n.card.name} ${n.nrs[0].split(" ").pop()}` : `${n.nrs.length} neue Fahrzeuge: ${n.card.name}`, sub: n.have ? `${n.card.open ? n.have : `${n.have} von ${n.card.total}`} gesammelt` : "" })) : [],
    net: f && f.km >= 0.05 ? { t: `+${num(f.km, f.km < 10 ? 1 : 0)} km neu entdeckt`, sub: f.cantons.length ? `${f.cantons.join(", ")} komplett` : "", to: own ? "#/netz" : "#/netz/" + x.user_id } : null,
    live: isActive(x), likes: L.length, liked: L.some((l) => l.user_id === S.me.id),
    mates: mates.map((o) => { const sp = sharedPart(x, o); return { id: o.id, av: av(o.rider, o.user_id), name: o.rider, sub: `im selben ${vehicleWord(x)} · ${sp ? `gemeinsam ${sp.from} → ${sp.to}` : route(o)}` }; }),
    prev: prev ? { id: prev.id, t: route(prev) } : null, next: S.trips.filter((o) => o.previous_id === x.id).map((o) => ({ id: o.id, t: o.to_station })), tags: tagsOf(x), note: x.note || "",
    veh: nrs.length ? { k: vtype(x) || (nrs.length > 1 ? "Fahrzeuge" : "Fahrzeug"), nrs: nrs.map((n) => ({ t: n, link: /^\d{3} \d{3}$/.test(n) })), same: same.length ? `${same.join(", ")} ${same.length > 1 ? "sind" : "ist"} schon mit dem gleichen Fahrzeug gefahren.` : "" } : null,
    rows: rows.map(([k, v, l]) => ({ k, v: String(v), lk: l || "" })), fare: fare && { ticket: fare.ticket, rows: fare.rows.map(([k, v]) => ({ k, v: String(v) })), sug: fare.sug.map(({ p }) => ({ id: p.id, t: p.name })) },
    trwl: own && !knownGone(d.trwl) ? statusUrl(x) || "" : "",
    stops: stops.length > 2 ? stops.map((s, i) => ({ n: s.n, x: !!s.x, an: i && s.t ? hm(s.t, s.z) : "", ab: !i ? (s.t ? hm(s.t, s.z) : "") : i < stops.length - 1 && s.ab ? hm(s.ab, s.z) : "" })) : [],
    comments: C.map((c) => ({ id: c.id, author: c.author, ago: ago(c.created_at), body: c.body, own: c.user_id === S.me.id })),
    map: { line: lineOf(x), dots: P.map((s) => ({ c: s.c, n: s.n || "" })), color: m.color, dash: !!m.dash },
  };
}

const KEYS = ["from", "to", "date", "dep", "arr", "cat", "train", "line", "nr", "typ", "op", "delay", "early", "note", "wagon", "class", "ticket", "via", "price"];
export const tickets = (value, t) => {
  const swiss = abroad(t) === false, more = uniq(suggested(t).map((x) => x.p.name)).filter((n) => !TICKETS.some(([k]) => k === n)), T = [TICKETS[0], ...more.map((n) => [n, n]), ...TICKETS.slice(1)];
  return { list: T.map(([k, l]) => ({ k, t: k ? ticketName(k, swiss) : l })), other: !!value && !T.some(([k]) => k === value) };
};
/** Angaben für «Fahrt bearbeiten» */
export function editPage({ id }) {
  const t = tripById(id); if (!t) return null;
  const d = t.details && typeof t.details === "object" ? t.details : {}, s = (v) => String(v ?? "");
  const v = [t.from_station, t.to_station, dateOf(t), timeOf(t.dep, depTz(t)), timeOf(t.arr, arrTz(t)), t.category, t.train, d.line, (t.vehicle_numbers || []).join(", "), t.vehicle_type, t.operator, t.delay_min ?? 0, d.early ?? 0, t.note, d.wagon, d.class, d.ticket, viaNamesOf(d).join(", "), t.price];
  return { v: Object.fromEntries(KEYS.map((k, i) => [k, s(v[i])])), checked: !!d.checked, priv: !!t.is_private, ser: fleetDefault(t.operator), stops: uniq((t.stops || []).map((x) => x?.n).filter(Boolean)), cats: ["S", "SN", "R", "RE", "IR", "IC", "ICE", "EC", "RJX", "NJ", "T", "B", "M", "BAT", "GB"], ops: operatorChoices(mine().map((x) => x.operator)), tickets: tickets(s(d.ticket), t) };
}
/** Fahrzeug aus Liste (wie js/views/fleetpick.js) */
export function fleetPage({ op, ser, nr }) {
  const G = fleetGroupOf(op), groups = uniq(FLEET.map((f) => f[3])).sort((a, b) => (b === G) - (a === G)), f = ser === "" ? null : FLEET[+ser], sel = new Set(nrsOf(nr, op)), typed = f && (!f[2] || f[4] === "offen"), pre = f ? f[1] + " " : "";
  const nrs = !f ? [] : typed ? uniq([...mine().flatMap((t) => t.vehicle_numbers || []), ...sel]).filter((n) => n.startsWith(pre) && /^\d+$/.test(n.slice(pre.length))).sort((a, b) => a.slice(pre.length) - b.slice(pre.length)) : fleetNumbers(f);
  return { name: f ? f[0] : "", groups: groups.map((g) => ({ g, list: FLEET.map((x, i) => [x, i]).filter(([x]) => x[3] === g).map(([x, i]) => ({ k: String(i), t: x[0] })) })), typed: !!typed, hint: !typed ? "" : f[2] ? `Zugnummer, z. B. ${f[2][0][0] + 11}` : "Wagennummer, z. B. 114", nrs: nrs.map((n) => ({ n, t: typed ? n.slice(pre.length) : n.split(" ").pop(), on: sel.has(n) })) };
}
/** Angaben für das Fenster «Billett für diese Fahrt» */
export function ticketPage({ id }) {
  const t = tripById(id); if (!t) return null;
  const up = upgradeOn(t.traveled_on, myPasses()), fit = suggested(t), pre = !ticketOf(t) && t.price == null && fit[0]?.auto ? fit[0].p : null, value = pre?.name || ticketOf(t);
  return { ticket: value, pre: !!pre, class: t.details?.class || pre?.class || "", tickets: tickets(value, t), passes: !!S.passesOk, up: !!up, upprice: String(up?.price ?? ""), price: String(t.price ?? ""), day: dateShort(t.traveled_on + "T12:00:00Z") };
}

/** Im Bild «Fahrt teilen»: Texte und Strecke (Masse wie tripImage in js/views/tripshare.js) */
function shareData(t) {
  const T = cardText(t, location.origin + location.pathname), y = (T.line ? 312 : 200) + 216, box = { x: 80, y, w: 920, h: 1080 - y - 150 };
  return { ...T, veh: String(T.veh), stats: T.stats.map(([k, v]) => ({ k, v })), head: [dateDe(t.traveled_on || t.dep), t.dep ? hm(t.dep) : "", t.rider].filter(Boolean).join(" · "), top: y, pts: fitLine(lineOf(t), box), name: `komposition-fahrt-${t.id}.png`, share: T.text + (T.url ? "\n" + T.url : "") };
}

const busy = new Set();
export const tripActions = {
  /** Beim Öffnen: Strecke, neu entdeckte km, Preis und Träwelling-Link nachladen (wie mount in js/views/trip.js) */
  async tripOpen({ id }) {
    const x = tripById(id); if (!x || busy.has(id)) return {}; busy.add(id);
    const news = async () => { try { found.set(id, await newOn(tripById(id))); redraw(); } catch { /* Netz nicht geladen */ } };
    try {
      await Promise.all([news(), ensureRoute(x).then((ok) => ok && (redraw(), news())),
        x.user_id === S.me.id && unitPrice([x]).then(redraw).catch(() => {}),
        x.user_id === S.me.id && (statusUrl(x) ? statusGone(x.details.trwl) : linkMissing(x.id)).then((r) => r && redraw()).catch(() => {})]);
    } finally { busy.delete(id); }
    return {};
  },
  async comment({ id, body }) { return { ok: await addComment(id, String(body).trim()) }; },
  async commentDelete({ id }) {
    if (!(await confirmSheet("Kommentar löschen?", "Der Kommentar wird endgültig gelöscht.", "Löschen"))) return {};
    const { error } = await sb.from("comments").delete().eq("id", id); if (error) toast(error.message); await load(); return {};
  },
  async tripDelete({ id }) {
    const x = await freshTrip(tripById(id)); if (!x) return {}; const name = route(x);
    const how = alsoTrwl(x) ? await ask("Fahrt löschen?", `${name} ist auch bei Träwelling eingecheckt. Gelöschtes kommt nicht zurück, bei Träwelling auch Likes und Kommentare nicht.`, [["both", "Auch bei Träwelling löschen"], ["here", "Nur in Komposition löschen"], ["", "Abbrechen"]]) : (await confirmSheet(...(x.wait ? ["Check-in verwerfen?", `${name} wird nicht gesendet.`, "Verwerfen"] : ["Fahrt löschen?", `${name} wird endgültig gelöscht.`, "Löschen"]))) && "here";
    return { ok: !!how && (await deleteTrip(x, how)) };
  },
  async tripSave({ id, f }) {
    const t = tripById(id); if (!t) return { msg: "Diese Fahrt gibt es nicht mehr." };
    const r = await saveTrip(t, f, (q) => confirmSheet(...q, "Trotzdem speichern", "Zurück")); if (!r.done) return { msg: r.msg || "" };
    toast("Gespeichert"); r.done().catch((e) => toast(e.message)); return { ok: true };
  },
  async ticketSave({ id, f }) { const t = tripById(id), msg = t ? await saveTicket(t, f) : "Diese Fahrt gibt es nicht mehr."; if (msg) return { msg }; toast("Gespeichert"); load().catch(() => {}); return { ok: true }; },
  async passUse({ id, pass }) { return { ok: await usePass(tripById(id), pass) }; },
  /** Nummer an- oder abwählen (n) oder eintippen (add); gibt Nummern und passenden Typ zurück */
  async fleetPick({ op, ser, nr, n, add }) { const now = nrsOf(nr, op), a = add && busNr(FLEET[+ser], add); if (add && !a) return { bad: true }; const L = a ? [...now.filter((x) => x !== a), a] : toggleNr(now, n); return { nr: L.join(", "), typ: typeFor(L, op) || "" }; },
  async share({ id }) { return shareData(tripById(id)); },
};
