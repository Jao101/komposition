// Was früher nur auf dem Gerät lag, auch im Konto speichern (Tabelle user_data, sieht nur man selbst): Abos, geholte Billettpreise, kleine Merker.
// Das Gerät behält seine Kopie, damit alles ohne Netz geht. Abgeglichen wird beim Laden der Fahrten, höchstens alle 5 Minuten, und kurz nach jeder Änderung.
import { sb } from "./api.js";
import { S, emit } from "./store.js";
import { cleanAbos, hasAbo, aboText } from "./lib/fares.js";
import { mergeAbos, mergeFares, mergeIds, same } from "./lib/konto.js";
import { choose, toast } from "./ui.js";

export const ABOS = "komp-abos", FARES = "komp-fares", EXIT = "komp-exit-no", CAL = "komposition-cal-metric";
const SYNC = "komp-konto"; // { uid, abos, cal }: zuletzt mit dem Konto gleich. Weicht das Gerät davon ab, wurde hier etwas geändert.
const get = (k, d = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const put = (k, v) => { try { localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); return true; } catch { return false; } };
const cal = () => { try { return localStorage.getItem(CAL); } catch { return null; } };
const synced = () => { const s = get(SYNC, {}); return s.uid === S.me?.id ? s : {}; };
const mark = (x) => put(SYNC, { ...synced(), ...x, uid: S.me.id });
const localAbos = () => { const a = get(ABOS); return a ? cleanAbos(a) : null; };

const heard = new Set();
/** f(): das Konto hat etwas Neues auf dieses Gerät gebracht */
export const onPull = (f) => heard.add(f);

async function save(row) { const { error } = await sb.from("user_data").upsert({ user_id: S.me.id, ...row }, { onConflict: "user_id" }); if (error) throw error; }

let at = 0, uid = "", busy = null, clash = null, asked = false; // clash: Gerät und Konto haben verschiedene Abos und noch nie abgeglichen
async function sync() {
  const me = S.me.id, { data, error } = await sb.from("user_data").select("abos,fares,prefs").maybeSingle();
  if (error || S.me?.id !== me) return;
  const d = data || {}, up = {}, done = {}, s = synced(); let neu = false; clash = null;
  const a = mergeAbos(localAbos(), d.abos ? cleanAbos(d.abos) : null, s.abos);
  if (a.ask) clash = a.ask; else { if (a.local) { put(ABOS, a.local); neu = true; } if (a.up) up.abos = a.up; if (a.now) done.abos = a.now; }
  const f = mergeFares(get(FARES, {}), d.fares || {}); if (f.local) neu = put(FARES, f.all) || neu; if (f.up) up.fares = f.all;
  const p = d.prefs || {}, no = mergeIds(get(EXIT, []), p.exit || []), c = cal() && cal() !== s.cal ? cal() : p.cal || cal() || undefined;
  if (!same(no, get(EXIT, []))) { put(EXIT, no); neu = true; }
  if (c && c !== cal()) { put(CAL, c); neu = true; }
  const prefs = { ...p, ...(no.length ? { exit: no } : {}), ...(c ? { cal: c } : {}) }; if (!same(prefs, p)) up.prefs = prefs;
  if (Object.keys(up).length) await save(up);
  if (S.me?.id !== me) return;
  mark({ ...done, ...(c ? { cal: c } : {}) }); at = Date.now(); uid = me;
  if (neu) { heard.forEach((fn) => fn()); emit(); }
}
/** Mit dem Konto abgleichen. Ohne Netz passiert nichts, beim nächsten Mal wird es nachgeholt. */
export function syncKonto(now = false) {
  if (!S.name || !S.me) return Promise.resolve();
  if (busy) return now ? busy.then(() => syncKonto(true)) : busy;
  if (!now && uid === S.me.id && Date.now() - at < 3e5) return Promise.resolve();
  return busy = sync().catch(() => {}).finally(() => { busy = null; });
}
let timer, due = Infinity;
/** Hier wurde etwas geändert: gleich danach ins Konto (Preise kommen in Schüben, darum später) */
export function changed(ms = 1200) { if (due <= Date.now() + ms) return; due = Date.now() + ms; clearTimeout(timer); timer = setTimeout(() => { due = Infinity; syncKonto(true); }, ms); } // der frühere Termin gilt

/** Einmal fragen, wenn Gerät und Konto verschiedene Abos haben. Gibt true zurück, wenn gefragt wurde. */
export async function askAbos() {
  const c = clash; if (!c || asked) return false; clash = null; asked = true; const me = S.me?.id, t = (a) => `${hasAbo(a) ? aboText(a) : "Kein Abo"}, ${a.kl}. Klasse`;
  const k = await choose("Welche Abos stimmen?", `Deine Abos gelten neu auf allen Geräten. Hier eingetragen: ${t(c.local)}. In deinem Konto: ${t(c.konto)}.`, [["hier", "Die von hier"], ["konto", "Die aus dem Konto"]]);
  if (!k || S.me?.id !== me) return true; // geschlossen: beim nächsten Start nochmals
  const a = k === "hier" ? localAbos() || c.local : c.konto;
  try { if (k === "hier") await save({ abos: a }); else { put(ABOS, a); } mark({ abos: a }); heard.forEach((fn) => fn()); emit(); toast("Gespeichert"); } catch { toast("Nicht gespeichert, kein Netz?"); }
  return true;
}
