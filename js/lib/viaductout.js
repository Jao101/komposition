// Eigene Fahrten als Datei für den CSV-Import von Viaduct (Spalten der Vorlage, die Viaduct dafür anbietet).
// Kein automatischer Zugriff: Viaduct erlaubt das nicht. Die Datei lädt man dort selbst hoch.
import { longOp, inCountry } from "./viaduct.js";
import { modeOf } from "./modes.js";
import { lineNameOf } from "./trwl.js";
import { tagsOf } from "./tags.js";
import { inCH } from "./chborder.js";
import { funiPart } from "./seil.js";
import { depTz, arrTz } from "./format.js";

export const COLS = "departure_date,departure_time,arrival_date,arrival_time,from_station_name,to_station_name,from_station_country,to_station_country,train_code,line_number,operator,delay,departure_delay,early_arrival,delay_reason,travel_class,reason,price,savings,currency,notes,night,dining_car,cycling,wifi,reservation,replacement,ticket_checked,seat,seat_type,coach,train_name,continent,mode".split(",");

/** Verkehrsmittel bei Viaduct oder "" (Busse und Gondeln gibt es dort nicht) */
export function modeOut(t) {
  const m = modeOf(t.category), S = t.stops || [], a = S[0]?.c, b = S.at(-1)?.c;
  if (m === "cable") return a && b && (t.category === "FUN" || funiPart(a, b)) ? "Funicular" : "";
  return { rail: "Train", tram: "Tram", metro: "Metro", ship: "Ferry" }[m] || "";
}
const LAND = { Zurich: "CH", Vaduz: "LI", Berlin: "DE", Busingen: "DE", Paris: "FR", Rome: "IT", Vienna: "AT", London: "GB", Brussels: "BE", Amsterdam: "NL", Luxembourg: "LU" };
/** Land eines Halts: Grenze der Schweiz, dann Zeitzone, dann grobe Rechtecke (nur wenn eindeutig). Unbekannt: "" */
export function landOf(s) {
  if (!s?.c) return ""; if (inCH(s.c)) return "CH";
  const z = LAND[String(s.z || "").split("/")[1]]; if (z && z !== "CH") return z;
  const L = ["DE", "FR", "IT", "AT", "GB", "BE", "NL"].filter((k) => inCountry(s.c, k)); return L.length === 1 ? L[0] : "";
}
// Ortszeit am Halt: ["2026-12-26", "17:31"]
const local = (iso, tz) => (iso ? new Date(iso).toLocaleString("sv", { timeZone: tz || "Europe/Zurich" }).slice(0, 16).split(" ") : ["", ""]);

const FERN = /^(RJX?|EC|ECE|EN|NJ|ICE|TGV|EST)$/; // dort ist die Zugnummer der Name: «RJX 367»
/** Fahrt → Zeile { Spalte: Wert } */
export function toRow(t) {
  const d = t.details || {}, mode = modeOut(t), S = t.stops || [], [dd, dt] = local(t.dep, depTz(t)), [ad, at] = local(t.arr, arrTz(t)), tags = tagsOf(t);
  const n = String(t.train || "").trim(), long = mode === "Train" && /^\d{3,}$/.test(n), run = mode === "Train" ? d.fz?.no || /:(\d+)-\d+$/.exec(d.ojp?.j || "")?.[1] || (long ? n : "") : "";
  const nr = [t.vehicle_type, (t.vehicle_numbers || []).join(", ")].filter(Boolean).join(" "), price = +t.price > 0;
  return {
    departure_date: dd || t.traveled_on, departure_time: dt, arrival_date: ad, arrival_time: at,
    from_station_name: t.from_station, to_station_name: t.to_station, from_station_country: landOf(S[0]), to_station_country: landOf(S.at(-1)),
    train_code: run, line_number: mode !== "Train" ? d.line || n : d.line || !long || FERN.test(t.category) ? lineNameOf(t) : t.category || "", operator: longOp(t.operator, t.category),
    delay: t.arr ? String(Math.max(0, +t.delay_min || 0)) : "", travel_class: /^1/.test(d.class || "") ? "First (1st)" : /^2/.test(d.class || "") ? "Economy (2nd)" : "",
    reason: tags.includes("pendeln") ? "Commute" : tags.includes("geschäftlich") ? "Business" : "", price: price ? String(+t.price) : "", currency: price ? "CHF" : "",
    notes: [t.note, nr && `Fahrzeug: ${nr}`].filter(Boolean).join(" · "), ticket_checked: d.checked ? "true" : "", seat: d.seat || "", coach: d.wagon || "", continent: "eu", mode,
  };
}
const cell = (v) => { const s = String(v ?? "").replace(/\s*[\r\n]+\s*/g, " "), x = /^[=+\-@\t]/.test(s) ? "'" + s : s; return /[",;]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
export const toFile = (T) => [COLS.join(","), ...T.map((t) => { const r = toRow(t); return COLS.map((k) => cell(r[k])).join(","); })].join("\r\n") + "\r\n";

const ended = (t, now) => (t.arr ? Date.parse(t.arr) + Math.max(0, +t.delay_min || 0) * 6e4 : Date.parse(t.traveled_on + "T23:59:00Z")) < now;
/**
 * Was gehört in die nächste Datei? T: eigene Fahrten (noch nicht gesendete zählen nicht); st: gemerkter Stand { upto: höchste Fahrt-Nummer der letzten Datei, skip: [damals noch unterwegs] } oder null.
 * Beim ersten Mal ohne Stand: erst nach der letzten Fahrt, die aus Viaduct kam. → { list (älteste zuerst), out: Anzahl Busse und Gondeln, next: neuer Stand }
 */
export function pick(T, st, now = Date.now()) {
  const last = st ? "" : T.filter((t) => t.details?.viaduct).map((t) => t.dep || t.traveled_on).sort().at(-1) || "", skip = new Set((st?.skip || []).map(String));
  const neu = T.filter((t) => +t.id > 0 && !t.details?.viaduct && !t.wait && (st ? +t.id > st.upto || skip.has(String(t.id)) : Date.parse(t.dep || t.traveled_on) > (Date.parse(last) || 0)));
  const done = neu.filter((t) => ended(t, now)), list = done.filter(modeOut).sort((a, b) => Date.parse(a.dep || a.traveled_on) - Date.parse(b.dep || b.traveled_on));
  return { list, out: done.length - list.length, next: { upto: Math.max(st?.upto || 0, ...T.map((t) => (t.wait ? 0 : +t.id || 0))), skip: neu.filter((t) => !ended(t, now)).map((t) => t.id) } };
}
