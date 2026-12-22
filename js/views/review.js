// Jahresrückblick «Dein 2026»: Karten zum Durchwischen, am Schluss als Bild teilen
import { S, visibleTo } from "../store.js";
import { html } from "../lib/util.js";
import { num, dateDe } from "../lib/format.js";
import { yearReview, clock } from "../lib/review.js";
import { emptyBox, toast } from "../ui.js";

const nf = (v) => String(v); // Schweizer Schreibweise: Punkt
const pl = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

function slides(r, who, isMe) {
  const du = isMe ? "Du" : who, dein = isMe ? "Dein" : /[sxzß]$/i.test(who) ? `${who}’` : `${who}s`;
  const S0 = [];
  const add = (cls, emoji, kicker, body) => S0.push({ cls, emoji, kicker, body });
  add("a", "🎉", `${dein} ${r.year}`, html`<h2 class="rv-big">${pl(r.n, "Fahrt", "Fahrten")}</h2><p>${du} ${isMe ? "warst" : "war"} an ${pl(r.days, "Tag", "Tagen")} unterwegs, total ${num(r.hours, 1)} Stunden.</p>`);
  add("b", "🛤️", "Kilometer", html`<h2 class="rv-big">${num(r.km)} km</h2><p>Das ist ${r.zrhGva >= 1 ? html`<b>${num(r.zrhGva, 1)}-mal</b> von Zürich nach Genf` : html`gut ${Math.max(1, Math.round(r.zrhGva * 100))} % der Strecke Zürich–Genf`}${r.earth >= 0.01 ? html` oder <b>${num(r.earth * 100, 1)} %</b> einmal um die Erde` : ""}.</p>`);
  if (r.topRoute) add("c", "❤️", "Lieblingsstrecke", html`<h2>${r.topRoute.name}</h2><p>${pl(r.topRoute.n, "Fahrt", "Fahrten")}</p>${r.topPlace ? html`<p class="rv-sub">Stammbahnhof: <b>${r.topPlace.name}</b> (${r.topPlace.n}×)</p>` : ""}`);
  if (r.vehicles || r.topType) add("d", "🚆", "Fahrzeuge", html`${r.vehicles ? html`<h2 class="rv-big">${num(r.vehicles)}</h2><p>verschiedene Fahrzeuge</p>` : ""}${r.topUnit && r.topUnit.n > 1 ? html`<p class="rv-sub">Am häufigsten: <b>${r.topUnit.nr}</b>${r.topUnit.type ? ` (${r.topUnit.type})` : ""}, ${r.topUnit.n}×</p>` : ""}${r.topType ? html`<p class="rv-sub">Lieblingstyp: <b>${r.topType.name}</b></p>` : ""}`);
  if (r.longest?.km) add("e", "🏆", "Längste Fahrt", html`<h2>${r.longest.from_station} → ${r.longest.to_station}</h2><p>${num(r.longest.km)} km am ${dateDe(r.longest.traveled_on)}</p>`);
  add("f", "⏱️", "Pünktlichkeit", html`<h2 class="rv-big">${nf(r.punctual)} %</h2><p>der Fahrten mit weniger als 5 Minuten Verspätung</p>${r.worstDelay ? html`<p class="rv-sub">Schlimmste: <b>+${r.worstDelay.delay_min}'</b> ${r.worstDelay.from_station} → ${r.worstDelay.to_station}</p>` : ""}${r.delay ? html`<p class="rv-sub">${num(r.delay)} Minuten Verspätung total</p>` : ""}`);
  add("g", "📅", "Rhythmus", html`${r.topMonth ? html`<p>Stärkster Monat: <b>${r.topMonth.name}</b> (${num(r.topMonth.value)} km)</p>` : ""}<p>Lieblingstag: <b>${r.topDay.name}</b></p>${r.streak > 1 ? html`<p>Längste Serie: <b>${r.streak} Tage</b> in Folge</p>` : ""}${r.early ? html`<p>Früheste Abfahrt: <b>${clock(r.early.m)}</b></p>` : ""}${r.late ? html`<p>Späteste Abfahrt: <b>${clock(r.late.m)}</b></p>` : ""}`);
  if (r.places) add("h", "🧭", "Unterwegs", html`<h2 class="rv-big">${num(r.places)}</h2><p>Bahnhöfe und Haltestellen als Start oder Ziel${r.operators > 1 ? html`, mit ${num(r.operators)} Betreibern` : ""}</p>${r.newPlaces.length && r.newPlaces.length < r.places ? html`<p class="rv-sub"><b>${r.newPlaces.length} neu</b> in diesem Jahr: ${r.newPlaces.slice(0, 5).join(", ")}${r.newPlaces.length > 5 ? " …" : ""}</p>` : ""}`);
  if (r.rank) add("i", r.rank.pos === 1 ? "🥇" : r.rank.pos === 2 ? "🥈" : r.rank.pos === 3 ? "🥉" : "👥", "Im Vergleich", html`<h2 class="rv-big">Platz ${r.rank.pos}</h2><p>von ${r.rank.of} Personen in der App, nach Kilometern ${r.year}</p>`);
  add("z", "✨", "Das war " + r.year, html`<p>${pl(r.n, "Fahrt", "Fahrten")} · ${num(r.km)} km${r.points ? ` · ${num(r.points)} Punkte` : ""}</p>
    <div class="rv-acts"><button class="btn" data-rvshare>Als Bild teilen</button><a class="btn s" href="${isMe ? "#/ich" : ""}" data-rvback>Zum Profil</a></div>`);
  return S0;
}

// ---- Bild zum Teilen (eigene Gestaltung, 1080 × 1350) ----
function wrap(ctx, text, max) {
  const words = String(text).split(" "), lines = []; let cur = "";
  for (const w of words) { const t = cur ? cur + " " + w : w; if (ctx.measureText(t).width > max && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines.slice(0, 2);
}
export function shareImage(r, who) {
  const c = document.createElement("canvas"); c.width = 1080; c.height = 1350;
  const x = c.getContext("2d"), F = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
  const g = x.createLinearGradient(0, 0, 1080, 1350); g.addColorStop(0, "#1b2a4a"); g.addColorStop(1, "#5b1530");
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
  x.fillStyle = "#fff"; x.font = `700 44px ${F}`; x.fillText(`${who} · ${r.year}`, 80, 130);
  x.font = `800 150px ${F}`; x.fillText(`${num(r.km)} km`, 80, 320);
  x.font = `500 48px ${F}`; x.fillStyle = "rgba(255,255,255,.8)"; x.fillText(`${pl(r.n, "Fahrt", "Fahrten")} · ${num(r.hours, 1)} Stunden`, 80, 400);
  const rows = [
    r.topRoute && ["Lieblingsstrecke", r.topRoute.name],
    r.vehicles && ["Fahrzeuge", `${num(r.vehicles)} verschiedene${r.topUnit && r.topUnit.n > 1 ? ` · meist ${r.topUnit.nr}` : ""}`],
    r.longest?.km && [`Längste Fahrt · ${num(r.longest.km)} km`, `${r.longest.from_station} → ${r.longest.to_station}`],
    ["Pünktlich", `${nf(r.punctual)} %`],
  ].filter(Boolean);
  let y = 540;
  for (const [k, v] of rows) {
    x.fillStyle = "rgba(255,255,255,.65)"; x.font = `500 36px ${F}`; x.fillText(k, 80, y);
    x.fillStyle = "#fff"; x.font = `700 50px ${F}`;
    const L = wrap(x, v, 920); L.forEach((l, i) => x.fillText(l, 80, y + 64 + i * 60)); y += 110 + L.length * 60;
  }
  x.fillStyle = "rgba(255,255,255,.7)"; x.font = `600 36px ${F}`; x.fillText("Komposition", 80, 1270);
  return new Promise((res) => c.toBlob(res, "image/png"));
}

async function share(r, who) {
  const blob = await shareImage(r, who);
  if (!blob) return toast("Bild konnte nicht erstellt werden.");
  const file = new File([blob], `komposition-${r.year}.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], title: `Mein ${r.year} auf Komposition` }).catch(() => {});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5e3);
  toast("Bild gespeichert.");
}

export function reviewView(year, uid0 = "") {
  const uid = uid0 || S.me.id, isMe = uid === S.me.id;
  const data = () => {
    const T = visibleTo(uid), who = isMe ? S.name : T[0]?.rider || "Profil";
    return { who, r: yearReview(T, year, { uid, others: S.trips }) };
  };
  const page = () => {
    const { who, r } = data();
    if (!r) return html`<div class="card">${emptyBox("📅", `In ${year} keine Fahrten.`)}</div>`;
    const L = slides(r, who, isMe);
    return html`<div class="rv"><div class="rv-track" tabindex="0" aria-label="Jahresrückblick ${year}, mit Pfeiltasten blättern">${L.map((s, i) => html`<section class="rv-s rv-${s.cls}" aria-label="${i + 1} von ${L.length}: ${s.kicker}"><div class="rv-em" aria-hidden="true">${s.emoji}</div><div class="rv-k">${s.kicker}</div>${s.body}</section>`)}</div>
      <div class="rv-nav"><button class="ib" data-rvgo="-1" aria-label="Zurück">‹</button><div class="rv-dots">${L.map((_, i) => html`<i class="${i ? "" : "on"}"></i>`)}</div><button class="ib" data-rvgo="1" aria-label="Weiter">›</button></div></div>`;
  };
  return {
    back: isMe ? "#/ich" : `#/profil/${uid}`, title: `Rückblick ${year}`, html: page,
    refresh(main) { const t = main.querySelector(".rv-track"), at = t?.scrollLeft || 0; main.innerHTML = String(page()); const n = main.querySelector(".rv-track"); if (n) n.scrollLeft = at; },
    mount(main) {
      const track = () => main.querySelector(".rv-track");
      const idx = () => { const t = track(); return t ? Math.round(t.scrollLeft / t.clientWidth) : 0; };
      const go = (d) => { const t = track(); if (!t) return; const n = t.children.length, i = Math.max(0, Math.min(n - 1, idx() + d)); t.scrollTo({ left: i * t.clientWidth, behavior: "smooth" }); };
      main.addEventListener("scroll", (e) => {
        if (!e.target.matches?.(".rv-track")) return;
        const i = idx(); main.querySelectorAll(".rv-dots i").forEach((d, k) => d.classList.toggle("on", k === i));
      }, true);
      main.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); } });
      main.addEventListener("click", (e) => {
        const b = e.target.closest("[data-rvgo]"); if (b) return go(+b.dataset.rvgo);
        if (e.target.closest("[data-rvshare]")) { const { who, r } = data(); if (r) share(r, isMe ? S.name : who); return; }
        if (e.target.closest("[data-rvback]") && !isMe) { e.preventDefault(); location.hash = `#/profil/${uid}`; }
      });
      track()?.focus({ preventScroll: true });
    },
  };
}
