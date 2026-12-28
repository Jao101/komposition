// Jahresrückblick «Dein 2026»: Karten zum Durchwischen, am Schluss als Bild teilen
import { S } from "../store.js";
import { html } from "../lib/util.js";
import { emptyBox, toast } from "../ui.js";
import { reviewData, slides, reviewImage } from "../rueckseite.js";

const TAG = { big: (x) => html`<h2 class="rv-big">${x}</h2>`, h: (x) => html`<h2>${x}</h2>`, p: (x) => html`<p>${x}</p>`, sub: (x) => html`<p class="rv-sub">${x}</p>` };
const row = ([k, ...x]) => TAG[k](x.map((t) => (Array.isArray(t) ? html`<b>${t[0]}</b>` : t)));
const acts = (isMe) => html`<div class="rv-acts"><button class="btn" data-rvshare>Als Bild teilen</button><a class="btn s" href="${isMe ? "#/ich" : ""}" data-rvback>Zum Profil</a></div>`;

// ---- Bild zum Teilen (eigene Gestaltung, 1080 × 1350) ----
function wrap(ctx, text, max) {
  const words = String(text).split(" "), lines = []; let cur = "";
  for (const w of words) { const t = cur ? cur + " " + w : w; if (ctx.measureText(t).width > max && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines.length > 2 ? [lines[0], lines[1] + " …"] : lines;
}
function draw(D) {
  const c = document.createElement("canvas"); c.width = 1080; c.height = 1350;
  const x = c.getContext("2d"), F = "Onest,system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
  x.fillStyle = "#2b3c60"; x.fillRect(0, 0, 1080, 1350);
  x.fillStyle = "#fff"; x.font = `700 44px ${F}`; x.fillText(D.head, 80, 130);
  x.font = `800 150px ${F}`; x.fillText(D.km, 80, 320);
  x.font = `500 48px ${F}`; x.fillStyle = "rgba(255,255,255,.8)"; x.fillText(D.sum, 80, 400);
  x.font = `700 50px ${F}`;
  const rows = D.rows.map(([k, v]) => [k, wrap(x, v, 880)]), n = rows.reduce((a, [, L]) => a + L.length, 0), gap = Math.min(110, (656 - 60 * n) / (rows.length - 1 || 1)); // lange Namen: enger, damit unten Platz bleibt
  let y = 540;
  for (const [k, L] of rows) {
    x.fillStyle = "rgba(255,255,255,.65)"; x.font = `500 36px ${F}`; x.fillText(k, 80, y);
    x.fillStyle = "#fff"; x.font = `700 50px ${F}`;
    L.forEach((l, i) => x.fillText(l, 80, y + 64 + i * 60)); y += gap + L.length * 60;
  }
  x.fillStyle = "rgba(255,255,255,.7)"; x.font = `600 36px ${F}`; x.fillText("Komposition", 80, 1270);
  return new Promise((res) => c.toBlob(res, "image/png"));
}

async function share(r, who) {
  const D = reviewImage(r, who), blob = await draw(D);
  if (!blob) return toast("Bild konnte nicht erstellt werden.");
  const file = new File([blob], D.name, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], title: D.share }).catch(() => {});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5e3);
  toast("Bild gespeichert.");
}

export function reviewView(year, uid0 = "") {
  const uid = uid0 || S.me.id, isMe = uid === S.me.id;
  const data = () => reviewData(uid, year);
  const page = () => {
    const { who, r } = data();
    if (!r) return html`<div class="card">${emptyBox(`In ${year} keine Fahrten.`)}</div>`;
    const L = slides(r, who, isMe);
    return html`<div class="rv"><div class="rv-track" tabindex="0" aria-label="Jahresrückblick ${year}, mit Pfeiltasten blättern">${L.map((s, i) => html`<section class="rv-s rv-${s.cls}" aria-label="${i + 1} von ${L.length}: ${s.kicker}"><div class="rv-k">${s.kicker}</div>${s.rows.map(row)}${s.cls === "z" ? acts(isMe) : ""}</section>`)}</div>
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
