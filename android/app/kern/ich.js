// Ich, Profile, Rückblick, Fahrzeuge und Sammelalbum: Rechnung aus js/ichseite.js, js/rueckseite.js und js/fahrzeugseite.js (wie die Website), hier als Daten zum Zeichnen.
import { S, visibleTo, emit } from "../../../js/store.js";
import { summarize, years, badges, CAL_METRICS } from "../../../js/lib/stats.js";
import { albumOf, colorOf } from "../../../js/lib/album.js";
import { toast } from "../../../js/ui.js";
import { lastRidden, lastStand, standOf } from "../../../js/netz.js";
import { following, toggleFollow } from "../../../js/follows.js";
import { profileOf, saveProfile } from "../../../js/profiles.js";
import { PTABS, plural, calInfo, setCalMetric, punctInfo, nameOf, headInfo, shareText, kpis, badgeInfo, reviewInfo, netzText, costText, records } from "../../../js/ichseite.js";
import { reviewData, slides, reviewImage } from "../../../js/rueckseite.js";
import { ownFleet, albumInfo, seriesInfo, vehicleInfo, ALBUM_NOTE } from "../../../js/fahrzeugseite.js";
import { loadFotos, sendFoto, dropFoto, okFoto, CONSENT } from "../../../js/fahrzeugfotos.js";
import { card } from "./feed.js";
import { av, tx } from "./teile.js";

const kpi = (L) => L.map(([v, u, l]) => ({ v, u, l })), pairs = (L) => L.map(([k, t]) => ({ k, t })), cards = (T) => T.map((t) => card(t, { showUser: false }));
const rank = (key, title, L) => ({ key, title, rows: L.map(([k, v]) => ({ k, t: plural(v, "Fahrt", "Fahrten"), f: v / L[0][1] })) });
const whoIs = (uid) => uid || S.me.id;

/** Profil; year: "" = alle, tab: ueb | stat | fahrten, shown: so viele Fahrten */
export function mePage({ uid: u = "", year = "", tab = "ueb", shown = 30 }) {
  const uid = whoIs(u), isMe = uid === S.me.id, T = visibleTo(uid); if (!S.loaded && !T.length) return { loaded: false };
  const Y = years(T); if (!Y.includes(year)) year = "";
  if (tab === "ueb") year = ""; // Jahre gibt es bei Statistik und Fahrten
  const s = summarize(T, year), all = year ? summarize(T, "") : s, name = nameOf(uid, isMe, T), h = headInfo(uid, isMe, T, s);
  const o = {
    loaded: true, me: isMe, uid, name, av: av(name, uid), sub: h.sub, bio: h.bio, big: pairs(h.big), n: s.n, any: T.length > 0, year, years: Y.length > 1 && tab !== "ueb" ? Y : [],
    follow: S.followsOk && !isMe ? (following(uid) ? "Folge ich ✓" : "Folgen") : "", edit: isMe && !!S.profilesOk, share: s.n ? `${shareText(isMe ? S.name : T[0]?.rider || "Profil", all)}\n${location.origin}${location.pathname}#/profil/${uid}` : "", tabs: pairs(PTABS), tab,
  };
  if (!s.n) return o;
  if (tab === "stat") {
    const c = calInfo(s.trips, year);
    return { ...o, kpis: kpi(kpis(s, isMe, year)), punct: punctInfo(s.trips), records: records(s), months: s.perMonth, ytext: year ? " " + year : "",
      cal: { title: c.title, text: c.text, m: c.m, metrics: pairs(CAL_METRICS), weeks: c.c.weeks.map((w) => w.map((d) => (d ? d.level : "-")).join("")), months: c.c.months }, ranks: [rank("str", "Strecken", s.routes), rank("bhf", "Bahnhöfe", s.stations)].filter((r) => r.rows.length) };
  }
  if (tab === "fahrten") return { ...o, cards: cards(s.trips.slice(0, shown)), more: Math.max(0, s.trips.length - shown) };
  const b = badges(T, lastRidden(uid), albumOf(T), all), r = reviewInfo(isMe, T, year);
  return { ...o,
    links: [r && { to: `#/rueckblick/${r.y}${isMe ? "" : "/" + uid}`, t: r.t, sub: r.sub }, isMe ? { to: "#/kosten", t: "Abos und Kosten", sub: costText() } : { to: "#/netz/" + uid, t: "Schweiz freifahren", sub: netzText(uid) }].filter(Boolean),
    badges: badgeInfo(b), cards: cards(s.trips.slice(0, 3)), total: s.trips.length };
}
/** Rückblick eines Jahres */
export function reviewPage({ year, uid = "" }) {
  const { isMe, who, r } = reviewData(whoIs(uid), year);
  return { me: isMe, loaded: S.loaded, slides: r ? slides(r, who, isMe).map((s) => ({ kicker: s.kicker, last: s.cls === "z", rows: s.rows.map(([k, ...x]) => ({ k, x: x.map((t) => (Array.isArray(t) ? tx(t[0], "b") : tx(t))) })) })) : [] };
}
const paint = (c) => ({ ...c, c: colorOf(c.op) });
export function vehiclesPage({ tab = "meine", q = "", show = "alle" }) {
  const M = ownFleet(tab === "meine" ? q : ""), o = { tab, loaded: S.loaded, tabs: pairs([["meine", `Meine (${M.all})`], ["album", "Sammelalbum"]]) };
  if (tab === "meine") return { ...o, all: M.all, list: M.list };
  loadFotos(); const A = albumInfo(show), w = q.trim().toLowerCase(), hit = (x) => String(x || "").toLowerCase().includes(w);
  // Suche wie auf der Website: Name der Bahn zeigt alles von ihr, sonst einzelne Karten
  const ops = A.ops.map((g) => ({ t: g.t, cards: (!w || hit(g.t) ? g.cards : g.cards.filter((c) => hit(`${c.name} ${c.sub} ${c.t}`))).map(paint) })).filter((g) => g.cards.length);
  return { ...o, n: A.n, unit: A.unit, neu: A.neu.map(paint), sum: A.n ? A.sum : "Checke ein, dann landet dein erster Zug hier.", last: A.last, show, shows: pairs(A.tabs), find: A.find, check: A.check, ops, none: A.ops.length ? "" : A.none, note: ALBUM_NOTE };
}
export function seriesPage({ key }) { loadFotos(); const x = seriesInfo(key); return x ? { ...paint(x), consent: CONSENT, kpis: kpi(x.kpis) } : { gone: true }; }
export function vehiclePage({ n }) { const v = vehicleInfo(n); return { ...v, kpis: kpi(v.kpis), trips: v.trips.map((t) => card(t)) }; }
export const editMePage = () => { const p = profileOf(S.me.id); return { bio: p?.bio || "", pic: !!p?.avatar_path, av: av(S.name, S.me.id) }; };

/** Bild als Bytes (base64) für den Upload, siehe fetch in umgebung.js */
class Bytes { constructor(b) { this.b64 = b; } }
export const meActions = {
  /** «Schweiz freifahren» im Hintergrund rechnen: Prozentzahl und Abzeichen */
  async meOpen({ uid }) { const id = whoIs(uid); if (!visibleTo(id).length) return {}; const old = JSON.stringify(lastStand(id)); await standOf(id).catch(() => {}); if (JSON.stringify(lastStand(id)) !== old) emit(); return {}; },
  async meCal({ m }) { setCalMetric(m); emit(); return {}; },
  async meFollow({ uid }) { await toggleFollow(uid); return {}; },
  async meSave({ bio, img, drop }) { const err = await saveProfile(drop ? { drop: true } : { bio: String(bio || "").trim(), image: img ? new Bytes(img) : null }); if (err) return { msg: err }; toast("Gespeichert"); return { ok: true }; },
  /** Sammelalbum: Foto hochladen, entfernen oder ablehnen, freigeben */
  async fotoSend({ key, img }) { const err = await sendFoto(key, new Bytes(img)); if (err) return { msg: err }; toast("Danke für dein Foto!"); return { ok: true }; },
  async fotoDrop({ id }) { const err = await dropFoto(id); toast(err || "Gelöscht"); return {}; },
  async fotoOk({ id }) { const err = await okFoto(id); toast(err || "Freigegeben"); return {}; },
  async reviewShare({ year, uid }) { const { who, r } = reviewData(whoIs(uid), year); return r ? reviewImage(r, who) : {}; },
  /** Einchecken mit offenem «Andere Fahrt erfassen» */
  async lateNext() { sessionStorage.setItem("komposition-open-late", "1"); return {}; },
};
