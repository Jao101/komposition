// Einführung: zeigt neuen und bisherigen Leuten einmal, was Komposition kann. «Gesehen» steht in der Tabelle tour_seen
// (Migration 20261223230000_tour_seen.sql), damit sie auf keinem Gerät ein zweites Mal kommt. Neu starten: Einstellungen.
import { sb } from "./api.js";
import { S, mine } from "./store.js";
import { html, str, raw } from "./lib/util.js";
import { icon, pushLayer, dropLayer } from "./ui.js";
import { trwlAccount } from "./traewelling.js";
import { pushSupported, pushPermission } from "./push.js";
import { BOX, OPEN, DRIVEN } from "./tourmap.js";

const KEY = "komp-tour"; // auf dem Gerät: "<Nutzer>" = gesehen und gespeichert, "<Nutzer>?" = gesehen, muss noch in die Datenbank
const get = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
const put = (v) => { try { localStorage.setItem(KEY, v); } catch { /* privat */ } };

export async function markSeen() {
  const id = S.me?.id; if (!id) return;
  put(id + "?");
  const { error } = await sb.from("tour_seen").insert({ user_id: id });
  if (!error || error.code === "23505") put(id); // 23505: stand schon drin
}
/** Muss die Einführung noch gezeigt werden? Im Zweifel (kein Netz, Fehler) nein. */
export async function tourDue() {
  const id = S.me?.id, k = get();
  if (!id || k === id) return false;
  if (k === id + "?") { markSeen().catch(() => {}); return false; }
  const { data, error } = await sb.from("tour_seen").select("user_id").eq("user_id", id).limit(1);
  if (error || !Array.isArray(data)) return false;
  if (data.length) put(id);
  return !data.length;
}

// ---- Bilder: nachgebaute Ausschnitte der App ----
const ln = (k, t) => html`<span class="ln ${k}">${t}</span>`;
const wagon = (x, head) => `<g transform="translate(${x} 0)"><path d="${head === "l" ? "M30 0H100V46H4Q-2 46 2 34L12 12Q18 0 30 0Z" : head === "r" ? "M0 0H70Q82 0 88 12L98 34Q102 46 96 46H0Z" : "M0 0H100V46H0Z"}" fill="#fff"/><path d="${head === "l" ? "M6 34H100V46H4Q0 46 2 37Z" : head === "r" ? "M0 34H98Q101 46 96 46H0Z" : "M0 34H100V46H0Z"}" fill="#8fa6d6"/>
  ${(head === "l" ? [34, 56, 78] : head === "r" ? [6, 28, 50] : [8, 31, 54, 77]).map((w) => `<rect x="${w}" y="10" width="16" height="14" rx="3" fill="#2b3c60"/>`).join("")}<path d="${head === "l" ? "M14 14H26V26H8Z" : head === "r" ? "M74 14H86L92 26H74Z" : ""}" fill="#2b3c60"/><circle cx="24" cy="49" r="5" fill="#0b1222"/><circle cx="76" cy="49" r="5" fill="#0b1222"/></g>`;
const PIC = {
  hello: () => html`<div class="to-logo">${icon.logo}</div><svg class="to-train" viewBox="0 0 412 74">${raw(`<path d="M0 57H412" stroke="#5b6f96" stroke-width="3"/><path d="M0 64H412" stroke="#3a4c70" stroke-width="5" stroke-dasharray="9 9"/><g class="to-roll">${wagon(2, "l")}${wagon(104)}${wagon(206)}${wagon(308, "r")}</g>`)}</svg>`,
  checkin: () => html`<div class="to-card to-rows">
      <div><b>17:06</b>${ln("s", "S 40")}<b class="grow">Einsiedeln</b><span class="mu">Gl. 6</span></div>
      <div class="on"><b>17:07</b>${ln("ir", "IR 32")}<b class="grow">St. Gallen</b><span class="mu">Gl. 5</span></div>
      <div><b>17:09</b>${ln("s", "S 7")}<b class="grow">Winterthur</b><span class="mu">Gl. 1</span></div></div><div class="to-fab">${icon.plus}</div>`,
  live: () => html`<div class="to-live"><div class="row">${ln("ic", "IC 3")}<b>nach Chur</b></div><small>Nächster Halt</small><strong>Sargans</strong><div class="to-when">14:13 <b>in 4 Min.</b><span>Gleis 4</span></div>
      <div class="to-prog"><i></i></div><div class="to-conn">Anschluss ${ln("s", "S 4")} Buchs SG <b>5 Min.</b></div></div>`,
  train: () => html`<div class="to-card"><div class="to-sec"><span>A</span><span>B</span><span>C</span><span>D</span></div><div class="to-wg"><i>1</i><i>1/2</i><i class="on"><em>Du</em>2</i><i>2</i></div>
      <div class="row to-found">${icon.check}<span class="grow"><b>511 020</b><br><span class="mu">KISS · neu in deiner Sammlung</span></span></div></div>`,
  map: () => html`<svg class="to-map" viewBox="${BOX}">${raw(`<path d="${OPEN}" class="o"/><path d="${DRIVEN}" class="d"/>`)}</svg><div class="to-leg"><span class="d">gefahren</span><span class="o">noch offen</span></div>`,
  social: () => html`<div class="to-card"><div class="row"><span class="av" style="background:hsl(300 28% 42%)">M</span><span class="grow"><b>Mia</b><br><span class="mu">Heute · SBB</span></span><span class="mu">14 P.</span></div>
      <div class="row to-ride">${ln("ic", "IC 1")}<b>Bern → Zürich HB</b></div><p>Oberdeck!</p><div class="row mu to-acts">${icon.heart}<span>3</span>${icon.chat}<span>1</span><span class="grow"></span><span class="to-tog">Zusammen unterwegs</span></div></div>`,
  more: () => html`<div class="to-card to-list">${[["cal", "Reise planen", "Unter dem Plus"], ["warn", "Störungen im öV", "Oben im Feed"], ["ticket", "Abos und Kosten", "Unter «Ich»"], ["trophy", `Dein Jahr ${new Date().getFullYear()}`, "Unter «Ich»"]].map(([i, t, w]) => html`<div>${icon[i]}<b class="grow">${t}</b><span class="mu">${w}</span></div>`)}</div>`,
  go: () => html`<div class="to-logo big">${icon.check}</div>`,
};
export const STEPS = [
  { pic: "hello", t: "Willkommen bei Komposition", d: "Hier hältst du jede Fahrt fest: Zug, Tram, Bus und Schiff. In einer Minute siehst du, was die App alles kann." },
  { pic: "checkin", t: "Mit dem Plus einchecken", d: "Tippe auf das Plus. Die App zeigt die nächsten Abfahrten in deiner Nähe. Wähle den Zug und wo du aussteigst, fertig.", more: "Du sitzt schon im Zug? «Fahrt erkennen» findet ihn. Eine Fahrt von gestern trägst du mit «Nachtragen» ein." },
  { pic: "live", t: "Unterwegs live dabei", d: "Nächster Halt, Gleis, Verspätung und deine Anschlüsse. Das Plus wird während der Fahrt zum Live-Knopf.", more: "Auf Wunsch kommt alles auch als Mitteilung." },
  { pic: "train", t: "Fahrzeuge sammeln", d: "Bei vielen Zügen siehst du die Wagenreihung und in welchem Sektor dein Wagen hält. Jedes Fahrzeug kommt in dein Sammelalbum.", more: "Du findest es im Menü bei «Fahrzeuge»." },
  { pic: "map", t: "Die Schweiz freifahren", d: "Jede Zugfahrt färbt ihre Strecke ein. So siehst du, wie viel vom Schweizer Bahnnetz du schon gefahren bist, auch pro Kanton.", more: "Du findest es im Menü bei «Karte»." },
  { pic: "social", t: "Mit deinen Kollegen", d: "Im Feed siehst du die Fahrten der anderen, mit Likes und Kommentaren. Sitzt jemand im selben Zug, zeigt es dir die App.", more: "Soll eine Fahrt niemand sehen? Schalte beim Einchecken «Nur für mich sichtbar» ein." },
  { pic: "more", t: "Und noch mehr", d: "Verbindungen suchen und speichern, Störungen sehen, ausrechnen, ob sich dein Abo lohnt, und am Ende dein Jahr als Rückblick teilen." },
  { pic: "go", t: "Jetzt bist du dran" },
];
/** Was sich noch einrichten lässt; Erledigtes fällt weg. [Titel, Text, Seite, Abschnitt] */
export const todo = () => [
  !mine().some((t) => t.details?.trwl || t.details?.viaduct) && ["Fahrten übernehmen", "Von Träwelling, Viaduct oder aus einer CSV-Datei", "#/umzug"],
  pushSupported() && pushPermission() !== "granted" && navigator.standalone !== true && ["Mitteilungen einschalten", "Verspätung, Gleisänderung und gleich da", "#/einstellungen", "#pushcard"],
  !trwlAccount() && ["Träwelling verbinden", "Neue Check-ins erscheinen auch dort", "#/einstellungen", "#trwlcard"],
].filter(Boolean);

let open = false;
/** Einführung öffnen. Fertig, Überspringen und Schliessen zählen alle als gesehen. */
export function openTour() {
  if (open) return; open = true;
  const bg = document.createElement("div"), before = document.activeElement, N = STEPS.length, T = todo();
  let i = 0, layer;
  bg.className = "to-bg";
  bg.innerHTML = str(html`<div class="to" role="dialog" aria-modal="true" aria-labelledby="to-h"><div class="to-top"><button class="to-back" data-toback aria-label="Zurück">${icon.back}</button><span class="grow"></span><button data-toskip>Überspringen</button></div><div class="to-pic" aria-hidden="true"></div>
    <div class="to-body"><h2 id="to-h" tabindex="-1"></h2><div class="to-txt"></div></div>
    <div class="to-foot"><div class="to-dots" role="img">${STEPS.map(() => html`<i></i>`)}</div><button class="btn" data-tonext></button></div></div>`);
  const q = (s) => bg.querySelector(s);
  const draw = () => {
    const s = STEPS[i], last = i === N - 1;
    q(".to-pic").className = "to-pic p-" + s.pic; q(".to-pic").innerHTML = str(PIC[s.pic]());
    q("h2").textContent = s.t;
    q(".to-txt").innerHTML = str(last ? html`<p>${T.length ? "Das kannst du gleich noch einrichten. Es geht auch später in den Einstellungen." : "Alles ist eingerichtet. Gute Fahrt!"}</p>${T.length ? html`<div class="to-todo">${T.map(([t, d], n) => html`<button data-todo="${n}"><span class="grow"><b>${t}</b><span class="mu">${d}</span></span><span class="chev">›</span></button>`)}</div>` : ""}`
      : html`<p>${s.d}</p>${s.more ? html`<p class="mu">${s.more}</p>` : ""}`);
    q("[data-toback]").style.visibility = i ? "" : "hidden"; q("[data-toskip]").hidden = last;
    q("[data-tonext]").textContent = last ? "Los geht's" : i ? "Weiter" : "Zeig mir die App";
    q(".to-dots").setAttribute("aria-label", `Schritt ${i + 1} von ${N}`); bg.querySelectorAll(".to-dots i").forEach((d, n) => d.classList.toggle("on", n === i));
    q(".to-body").scrollTop = 0; q("h2").focus({ preventScroll: true });
  };
  const go = (n) => { const was = i; i = Math.max(0, Math.min(N - 1, n)); bg.style.setProperty("--dir", i < was ? -1 : 1); draw(); };
  const shut = () => { open = false; bg.remove(); if (before?.isConnected) before.focus?.({ preventScroll: true }); markSeen().catch(() => {}); document.dispatchEvent(new Event("tourzu")); };
  const close = () => { shut(); return dropLayer(layer); };
  const onBack = () => { if (!i) return shut(); layer = pushLayer(onBack); go(i - 1); }; // Zurück-Taste: ein Schritt zurück, am Anfang schliessen
  layer = pushLayer(onBack);
  bg.addEventListener("click", async (e) => {
    if (e.target.closest("[data-toskip]")) return close();
    if (e.target.closest("[data-toback]")) return go(i - 1);
    if (e.target.closest("[data-tonext]")) return i === N - 1 ? close() : go(i + 1);
    const b = e.target.closest("[data-todo]"); if (!b) return;
    const [, , href, part] = T[+b.dataset.todo]; await close();
    location.hash = href;
    if (part) { for (let k = 0; k < 40 && !document.querySelector(part); k++) await new Promise((r) => setTimeout(r, 50)); document.querySelector(part)?.scrollIntoView({ block: "center" }); }
  });
  bg.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(); }
    if (e.key === "ArrowRight" && i < N - 1) return go(i + 1);
    if (e.key === "ArrowLeft" && i) return go(i - 1);
    if (e.key !== "Tab") return; // Tab bleibt im Fenster
    const F = [...bg.querySelectorAll("button")].filter((x) => x.offsetParent && x.style.visibility !== "hidden"), a = document.activeElement;
    if (e.shiftKey ? !F.includes(a) || a === F[0] : a === F.at(-1)) { e.preventDefault(); (e.shiftKey ? F.at(-1) : F[0]).focus(); }
  });
  let x0 = null, y0 = 0; // wischen
  bg.addEventListener("touchstart", (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
  bg.addEventListener("touchend", (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) { if (dx < 0 && i < N - 1) go(i + 1); else if (dx > 0 && i) go(i - 1); } }, { passive: true });
  document.body.append(bg); draw();
}
