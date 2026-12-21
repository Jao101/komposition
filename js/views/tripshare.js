// Fahrt als Bild teilen (eigene Gestaltung, 1080 × 1350): Strecke, Linie, Kennzahlen, Fahrzeug
import { fitLine, cardText } from "../lib/tripcard.js";
import { pct } from "../lib/netz.js";
import { dateDe, hm, num } from "../lib/format.js";
import { toast } from "../ui.js";

export const F = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
export function fitText(x, s, max, size, weight = 800) {
  let z = size; x.font = `${weight} ${z}px ${F}`;
  while (z > 34 && x.measureText(s).width > max) { z -= 4; x.font = `${weight} ${z}px ${F}`; }
  if (x.measureText(s).width > max) { while (s.length > 3 && x.measureText(s + "…").width > max) s = s.slice(0, -1); s += "…"; }
  return s;
}

export function tripImage(t, line, base) {
  const c = document.createElement("canvas"); c.width = 1080; c.height = 1350;
  const x = c.getContext("2d"), T = cardText(t, base);
  const g = x.createLinearGradient(0, 0, 1080, 1350); g.addColorStop(0, "#10213f"); g.addColorStop(1, "#0d4a4a");
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
  // Kopf
  x.fillStyle = "rgba(255,255,255,.7)"; x.font = `600 36px ${F}`;
  x.fillText([dateDe(t.traveled_on || t.dep), t.dep ? hm(t.dep) : "", t.rider].filter(Boolean).join(" · "), 80, 120);
  let y = 200;
  if (T.line) { x.font = `800 44px ${F}`; const w = x.measureText(T.line).width + 44; x.fillStyle = "#fff"; x.beginPath(); x.roundRect(80, y - 48, w, 66, 14); x.fill(); x.fillStyle = "#10213f"; x.fillText(T.line, 102, y); y += 112; }
  x.fillStyle = "#fff"; x.fillText(fitText(x, T.from, 920, 84), 80, y); y += 80;
  x.fillStyle = "rgba(255,255,255,.6)"; x.font = `500 52px ${F}`; x.fillText("↓", 84, y); y += 86;
  x.fillStyle = "#fff"; x.fillText(fitText(x, T.to, 920, 84), 80, y); y += 50;
  // Strecke
  const box = { x: 80, y, w: 920, h: 1080 - y - 150 }, P = fitLine(line, box);
  if (P.length) {
    x.fillStyle = "rgba(255,255,255,.06)"; x.beginPath(); x.roundRect(box.x, box.y, box.w, box.h, 28); x.fill();
    x.lineJoin = x.lineCap = "round";
    for (const [w, col] of [[22, "rgba(94,234,212,.25)"], [9, "#5eead4"]]) { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); P.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); }
    for (const [a, b] of [P[0], P.at(-1)]) { x.fillStyle = "#fff"; x.beginPath(); x.arc(a, b, 16, 0, 7); x.fill(); x.fillStyle = "#0d4a4a"; x.beginPath(); x.arc(a, b, 7, 0, 7); x.fill(); }
  }
  // Kennzahlen
  let sx = 80; const sy = 1080;
  for (const [k, v] of T.stats) { x.fillStyle = "rgba(255,255,255,.6)"; x.font = `500 32px ${F}`; x.fillText(k, sx, sy); x.fillStyle = "#fff"; x.font = `700 48px ${F}`; x.fillText(v, sx, sy + 58); sx += Math.max(260, x.measureText(v).width + 60); }
  if (T.veh) { x.fillStyle = "rgba(255,255,255,.85)"; x.fillText(fitText(x, "🚆 " + T.veh, 920, 40, 600), 80, 1210); }
  x.fillStyle = "rgba(255,255,255,.7)"; x.font = `700 36px ${F}`; x.fillText("Komposition", 80, 1290);
  return { T, blob: new Promise((res) => c.toBlob(res, "image/png")) };
}

/** Teilen-Menü mit Bild und Text; ohne Bild-Teilen: Bild speichern oder nur Text teilen. */
export async function shareImage(blob, name, data) {
  if (blob) {
    const file = new File([blob], name, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) return navigator.share({ ...data, files: [file] }).catch(() => {});
    if (!navigator.share) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3); return toast("Bild gespeichert."); }
  }
  if (navigator.share) return navigator.share(data).catch(() => {});
  toast("Teilen geht auf diesem Gerät nicht.");
}

export async function shareTrip(t, line) {
  const base = location.origin + location.pathname, { T, blob } = tripImage(t, line, base);
  return shareImage(await blob, `komposition-fahrt-${t.id}.png`, { title: "Komposition", text: T.text + (T.url ? "\n" + T.url : "") });
}

/** «Schweiz freifahren» als Bild: Bahnnetz, gefahrene Strecken, Prozent. st: Stand nur aus öffentlichen Fahrten. */
export async function shareNet(st, name, uid) {
  const c = document.createElement("canvas"); c.width = 1080; c.height = 1350;
  const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 1080, 1350); g.addColorStop(0, "#10213f"); g.addColorStop(1, "#0d4a4a");
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
  const text = (s, px, y, size, w, col) => { x.fillStyle = col; x.fillText(fitText(x, s, 1000 - px, size, w), px, y); };
  text(name, 80, 120, 40, 600, "rgba(255,255,255,.75)");
  text(pct(st.part, 1), 80, 290, 170, 800, "#fff");
  text("vom Schweizer Bahnnetz gefahren", 80, 360, 48, 600, "#5eead4");
  // Alle Linien gemeinsam einpassen, danach wieder in Stücke teilen
  const P = fitLine(st.net.segs.flatMap((s) => s.line), { x: 60, y: 400, w: 960, h: 620, pad: 10 });
  let at = 0; const L = st.net.segs.map((s) => P.slice(at, (at += s.line.length)));
  x.lineJoin = x.lineCap = "round";
  for (const [done, w, col] of [[false, 2.5, "rgba(255,255,255,.32)"], [true, 14, "rgba(94,234,212,.2)"], [true, 6, "#5eead4"]]) {
    x.strokeStyle = col; x.lineWidth = w; x.beginPath();
    L.forEach((l, i) => { if (st.done.has(i) === done) l.forEach(([a, b], j) => (j ? x.lineTo(a, b) : x.moveTo(a, b))); });
    x.stroke();
  }
  [["Gefahren", `${num(st.km)} km`], ["Bahnnetz", `${num(st.total)} km`], ["Kantone komplett", `${st.full} von ${st.cantons.length}`]].forEach(([k, v], i) => {
    text(k, 80 + i * 300, 1100, 32, 500, "rgba(255,255,255,.6)"); text(v, 80 + i * 300, 1158, 48, 700, "#fff");
  });
  x.fillStyle = "rgba(255,255,255,.7)"; x.font = `700 36px ${F}`; x.fillText("Komposition", 80, 1290);
  x.font = `400 24px ${F}`; x.textAlign = "right"; x.fillText("Schienennetz: BAV", 1000, 1290);
  const blob = await new Promise((res) => c.toBlob(res, "image/png"));
  return shareImage(blob, "komposition-schweiz-freifahren.png", { title: "Schweiz freifahren", text: `${name}: ${pct(st.part, 1)} vom Schweizer Bahnnetz gefahren\n${location.origin + location.pathname}#/netz/${uid}` });
}
