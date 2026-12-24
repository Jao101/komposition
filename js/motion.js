// Bewegung der App: Seiten wachsen aus dem angetippten Element und kehren dorthin zurück, Tabs wechseln weich,
// Seiten mit Zurück-Knopf und Fenster lassen sich herunterziehen. Wer «weniger Bewegung» eingestellt hat, sieht nichts davon.
// Die Seite davor (oder die, die geht) ist ein Abbild in einem geschlossenen Shadow-DOM: keine doppelten IDs, nicht antippbar.
const still = matchMedia("(prefers-reduced-motion:reduce)");
export const calm = () => still.matches || !Element.prototype.animate || !("adoptedStyleSheets" in document);
const wide = () => innerWidth >= 1000; // PC: ruhiges Einblenden statt Wachsen

// Eine Feder für Antworten auf den Finger (SP), eine ruhige Kurve für Flächen (SO)
const okLinear = !!window.CSS?.supports?.("transition-timing-function", "linear(0,1)");
function spring(z, w, fallback) {
  if (!okLinear) return fallback;
  const p = [], d = w * Math.sqrt(1 - z * z);
  for (let i = 0; i <= 40; i++) { const t = i / 40; p.push(i === 40 ? 1 : +(1 - Math.exp(-z * w * t) * (Math.cos(d * t) + (z * w / d) * Math.sin(d * t))).toFixed(4)); }
  return `linear(${p.join()})`;
}
const SP = spring(.72, 11, "cubic-bezier(.3,1.4,.5,1)"), SO = spring(.95, 8.5, "cubic-bezier(.2,.9,.25,1)");
const mv = (el, k, duration, easing = SO, delay = 0, more = {}) => { const a = el.animate(k, { duration, easing, delay, fill: "backwards", ...more }); a.finished.catch(() => {}); return a; };

// ---- Abbild ----
let css = null, cssOf = 0;
function styles() {
  if (css && cssOf === document.styleSheets.length) return css;
  const t = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules].map((r) => r.cssText); } catch { return []; } }).filter((r) => !r.startsWith("@font-face"));
  css = new CSSStyleSheet(); css.replaceSync(t.join("\n") + "\n*{animation:none!important}"); cssOf = document.styleSheets.length;
  return css;
}
/** Hülle über dem Bildschirm, deren Inhalt für den Rest der App unsichtbar ist. */
function shell(node, z, box) {
  const host = document.createElement("div"); host.setAttribute("aria-hidden", "true"); host.inert = true;
  host.style.cssText = `position:fixed;top:0;height:100dvh;left:${box.left}px;width:${box.width}px;z-index:${z};pointer-events:none;overflow:hidden`;
  const sh = host.attachShadow({ mode: "closed" }); sh.adoptedStyleSheets = [styles()]; sh.append(node);
  document.body.append(host);
  return host;
}
/** Abbild der jetzigen Seite an ihrer Stelle. Sehr grosse Seiten (lange Listen) nicht: das Kopieren würde ruckeln. */
function snap(root, y) {
  if (root.getElementsByTagName("*").length > 5000) return null;
  const c = root.cloneNode(true), pair = (sel, fn) => { const B = c.querySelectorAll(sel); root.querySelectorAll(sel).forEach((a, i) => B[i] && fn(a, B[i])); };
  c.removeAttribute("id"); c.removeAttribute("style");
  pair("canvas", (a, b) => { try { b.getContext("2d").drawImage(a, 0, 0); } catch { /* leer */ } });
  pair("input:not([type=file]),select,textarea", (a, b) => { b.value = a.value; b.checked = a.checked; });
  const page = document.createElement("div"); page.style.cssText = "height:100%;overflow:hidden;background:var(--bg)"; page.append(c);
  const host = shell(page, -1, root.getBoundingClientRect());
  page.scrollTop = y; pair(".scroll", (a, b) => (b.scrollLeft = a.scrollLeft));
  return { host, page };
}

// ---- Woher kommt die neue Seite? ----
let tap = null;
document.addEventListener("click", (e) => { const el = e.target.closest?.("a,button"); tap = el ? { el, back: el.matches("[data-back]"), at: performance.now() } : null; }, true);
let byBrowser = false; // der Browser hat das Zurück schon selbst animiert (Wischen am Rand)
addEventListener("popstate", (e) => { byBrowser = !!e.hasUAVisualTransition; }, true);

const surface = (el) => (el?.closest(".fab,.lband") ? el.closest(".fab")?.querySelector("span") || el.closest(".lband") : el?.closest(".list .li,.trip,.card,.al-c,.nz-link,.btn,.chip,.ib,a,button")) || null;
function spot(el) {
  const s = surface(el); if (!s?.isConnected) return null;
  const r = s.getBoundingClientRect(), st = getComputedStyle(s);
  if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return null;
  let bg = st.backgroundColor, p = s; while (/, 0\)$|transparent/.test(bg) && (p = p.parentElement)) bg = getComputedStyle(p).backgroundColor;
  return { el: s, r, rad: Math.min(parseFloat(st.borderTopLeftRadius) || 12, r.height / 2), bg };
}
const TABS = [/^#?\/?$|^#\/(feed|rangliste)$/, /^#\/karte/, /^#\/fahrzeuge$/, /^#\/ich$/], tabOf = (h) => TABS.findIndex((t) => t.test(h));

let running = [], ghosts = [], under = null, pull = 0;
const drop = (g) => { if (g) { g.host.remove(); ghosts = ghosts.filter((x) => x !== g); } };
function stop(root) {
  running.forEach((a) => a.cancel()); running = [];
  ghosts.filter((g) => g !== under).forEach(drop);
  for (const p of ["transform", "clipPath", "background", "transformOrigin", "filter", "boxShadow"]) root.style[p] = "";
  root.classList.remove("moving");
}
const clip = (r, rad, W, H) => `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px round ${rad}px)`;
const rel = (r, box) => ({ top: r.top, bottom: r.bottom, left: r.left - box.left, right: r.right - box.left });
/** Inhalt kommt gestaffelt nach. */
function rise(root, d0 = 60) {
  let L = [...(root.querySelector("main")?.children || [])]; if (L.length === 1 && L[0].children.length > 1 && !L[0].matches(".card,.map")) L = [...L[0].children];
  L.filter((e) => { const r = e.getBoundingClientRect(); return r.height && r.top < innerHeight && r.bottom > 0; }).slice(0, 9)
    .forEach((e, i) => running.push(mv(e, [{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }], 520, SO, d0 + i * 35)));
}

// ---- Schritte auf derselben Seite (Einchecken) ----
/** Inhalt gleitet von rechts (dir 1) oder links (dir -1) herein. */
export function stepIn(main, dir) {
  if (calm() || wide()) return;
  [...main.querySelectorAll(":scope > *")].flatMap((e) => (e.matches(".ck-fill") ? [...e.children] : [e])).filter((e) => !e.matches(".steps,.ck-send") && e.getBoundingClientRect().top < innerHeight).slice(0, 10)
    .forEach((e, i) => mv(e, [{ opacity: 0, transform: `translateX(${32 * dir}px)` }, { opacity: 1, transform: "none" }], 440, SO, i * 28));
  const bar = main.querySelector(".steps li.on"); if (bar && dir > 0) mv(bar, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], 520);
}
/** Strecke füllt sich vom Einstieg bis zum gewählten Halt; danach geht es weiter. */
export async function fillTrack(row) {
  const list = row?.closest(".trk"); if (!list || calm()) return;
  const b = list.getBoundingClientRect(), r = row.getBoundingClientRect(), i = document.createElement("i"); i.className = "trk-fill"; i.style.height = `${r.top + r.height / 2 - b.top}px`;
  list.append(i); row.classList.add("end"); mv(i, [{ transform: "scaleY(0)" }, { transform: "none" }], 300);
  await new Promise((ok) => setTimeout(ok, 300));
}
/** Knopf wird zum Kreis mit Haken: gespeichert. */
export async function doneButton(btn, check) {
  if (!btn?.isConnected || calm()) return;
  const w = btn.offsetWidth, h = btn.offsetHeight; btn.innerHTML = check; btn.classList.add("btn-done");
  mv(btn, [{ width: `${w}px` }, { width: `${h}px` }], 380, SO, 0, { fill: "both" });
  const p = btn.querySelector("path"); if (p) { p.setAttribute("pathLength", 1); mv(p, [{ strokeDasharray: "0 1" }, { strokeDasharray: "1 1" }], 360, "ease-out", 160); }
  await new Promise((ok) => setTimeout(ok, 560));
}
/** Text wechselt weich (neuer Halt auf der Live-Seite). */
export function swapText(el) { if (el && !calm()) mv(el, [{ opacity: 0, transform: "translateY(.4em)", filter: "blur(5px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], 560); }
/** Die nächste Seite wächst aus diesem Element (statt aus dem zuletzt angetippten). */
export const growFrom = (el) => { tap = el ? { el, back: false, at: performance.now() } : null; };

// ---- Zahlen, Balken und Linien werden lebendig, sobald man sie sieht (einmal pro Öffnen der Seite) ----
function countUp(el) {
  const n = el.firstChild, end = n?.nodeType === 3 ? n.data : "", m = end.trim().match(/^\d[\d'’]*(?:\.(\d+))?$/); if (!m) return;
  const v = +end.replace(/['’\s]/g, ""), dec = m[1]?.length || 0, sep = end.match(/['’]/)?.[0] || "", t0 = performance.now(); if (v < 5) return;
  const step = () => {
    if (!n.isConnected) return; const k = Math.min(1, (performance.now() - t0) / 900), x = (v * (1 - (1 - k) ** 4)).toFixed(dec);
    n.data = k === 1 ? end : sep ? x.replace(/\B(?=(\d{3})+(?!\d))/g, sep) : x; if (k < 1) requestAnimationFrame(step);
  };
  step();
}
/** Wartet, bis der Seitenwechsel fertig ist: wer vorher neu zeichnet, bricht die Bewegung ab und die Kacheln springen. */
export const settled = () => Promise.allSettled(running.map((a) => a.finished));
let eye = null;
export function alive(main) {
  eye?.disconnect(); if (!main || calm() || !window.IntersectionObserver) return;
  eye = new IntersectionObserver((L) => L.filter((x) => x.isIntersecting).forEach(({ target: e }, i) => {
    eye.unobserve(e); const d = Math.min(i, 8) * 35;
    if (e.matches("b")) countUp(e);
    else if (e.matches(".ring")) mv(e, [{ "--p": 0 }, { "--p": getComputedStyle(e).getPropertyValue("--p") }], 1100, SO, 120);
    else { const up = e.matches(".bars *"), bar = e.matches(".bars div") ? e.querySelector("i") : e.firstElementChild; if (bar) { bar.style.transformOrigin = up ? "50% 100%" : "0 50%"; mv(bar, [{ transform: up ? "scaleY(0)" : "scaleX(0)" }, { transform: "none" }], 800, SO, 100 + d); } }
  }));
  main.querySelectorAll(".p-big b,.nz-pct b,.kpi b,.ring,.bars div,.pbar,.meter").forEach((e) => eye.observe(e));
}
/** Linien auf der Karte zeichnen sich der Strecke entlang (gestrichelte und sehr viele blenden nur ein). */
export function drawLines(lines, ms = 1300) {
  if (calm()) return;
  lines.forEach((l, i) => {
    const p = l.getElement?.(); if (!p?.getTotalLength) return;
    if (l.options.dashArray || lines.length > 80) return void mv(p, [{ opacity: 0 }, { opacity: 1 }], 500, "ease-out", 100);
    p.setAttribute("pathLength", 1);
    mv(p, [{ strokeDasharray: "0 1.1" }, { strokeDasharray: "1 1.1" }], ms, "cubic-bezier(.5,0,.15,1)", 200 + Math.min(i, 30) * 25).finished.then(() => p.removeAttribute("pathLength"), () => p.removeAttribute("pathLength"));
  });
}

/**
 * Vor dem Seitenwechsel aufrufen, danach das Ergebnis: const go = leave(root, von, nach, zurück); … neue Seite zeichnen …; go();
 * Die neue Seite ist sofort da und bedienbar, nur die Darstellung bewegt sich.
 */
export function leave(root, from, to, back) {
  const t = tap && performance.now() - tap.at < 1500 ? tap : null, native = byBrowser, dy = pull; tap = null; byBrowser = false; pull = 0;
  const none = calm() || native || !from || from === to || document.hidden, A = tabOf(from), B = tabOf(to);
  const same = A >= 0 && A === B, ck = from.startsWith("#/checkin") && B >= 0;
  const kind = none || (same && A === 1) ? "" : wide() || same ? "soft" : A >= 0 && B >= 0 ? "tab" : back || t?.back || ck ? "close" : B >= 0 ? "tab" : "open";
  const o = kind === "open" && t ? spot(t.el) : null;
  stop(root);
  const y = scrollY, g = kind && kind !== "soft" ? snap(root, y) : null; if (g) ghosts.push(g);
  drop(under); under = null;
  return () => {
    if (!kind) return;
    if (!g) return rise(root, 0);
    const box = root.getBoundingClientRect(), W = box.width, vh = innerHeight, end = (a, keep) => { running.push(a); a.finished.then(() => { if (keep && g.host.isConnected) { g.host.style.display = "none"; g.page.getAnimations().forEach((x) => x.cancel()); } else drop(g); root.classList.remove("moving"); root.style.background = ""; }, () => {}); };
    root.classList.add("moving");
    if (kind === "tab") {
      const dir = A < 0 ? 0 : Math.sign(B - A);
      end(mv(g.host, [{ opacity: 1 }, { opacity: 0 }], 170, "ease-out", 0, { fill: "both" }));
      for (const e of root.children) running.push(mv(e, [{ opacity: 0, transform: `translateX(${26 * dir}px)` }, { opacity: 1, transform: "none" }], 420, SO, 40));
    } else if (kind === "open") {
      root.style.background = "var(--bg)"; g.hash = from; under = g;
      const H = root.offsetHeight, full = clip({ top: 0, left: 0, right: W, bottom: vh }, 30, W, H);
      running.push(mv(g.page, [{ transform: "none", filter: "brightness(1)" }, { transform: "scale(.94)", filter: "brightness(.8)" }], 480, SO, 0, { fill: "both" }));
      if (o) {
        const k = [{ clipPath: clip(rel(o.r, box), o.rad, W, H) }, { clipPath: full }];
        end(mv(root, k, 560), true);
        // Farbe des angetippten Elements geht in die Seite über
        const c = document.createElement("div"); c.setAttribute("aria-hidden", "true"); c.style.cssText = `position:fixed;top:0;left:${box.left}px;width:${W}px;height:${vh}px;z-index:26;pointer-events:none;background:${o.bg}`;
        document.body.append(c); ghosts.push({ host: c });
        running.push(mv(c, [{ clipPath: clip(rel(o.r, box), o.rad, W, vh) }, { clipPath: clip({ top: 0, left: 0, right: W, bottom: vh }, 30, W, vh) }], 560));
        const f = mv(c, [{ opacity: 1 }, { opacity: 0 }], 260, "ease-out", 0, { fill: "both" }); running.push(f); f.finished.then(() => drop(ghosts.find((x) => x.host === c)), () => {});
      } else end(mv(root, [{ transform: "translateY(60px)", opacity: 0 }, { transform: "none", opacity: 1 }], 480), true);
      rise(root, o ? 110 : 40);
    } else {
      // Zurück: die Seite schrumpft in das Element, das zu ihr führt; sonst gleitet sie nach unten weg
      g.host.style.zIndex = 25; g.host.style.background = "none";
      const link = from.startsWith("#/checkin") ? document.querySelector("nav.tabs a.fab") : [...root.querySelectorAll("a[href]")].find((a) => a.getAttribute("href") === from) || (from.startsWith("#/live/") ? document.querySelector("nav.tabs a.fab.golive") : null);
      const s = link && spot(link), start = { clipPath: `inset(0px 0px 0px 0px round ${dy ? 34 : 0}px)`, transform: `translateY(${dy}px)`, opacity: 1 };
      end(s ? mv(g.host, [start, { opacity: 1, offset: .35 }, { clipPath: clip(rel(s.r, box), s.rad, W, vh), transform: "none", opacity: 0 }], 460, SO, 0, { fill: "both" })
        : mv(g.host, [start, { clipPath: "inset(0px 0px 0px 0px round 34px)", transform: `translateY(${dy + vh * .6}px)`, opacity: 0 }], 380, "cubic-bezier(.4,0,.7,.4)", 0, { fill: "both" }));
      root.style.transformOrigin = `50% ${scrollY + vh / 2}px`;
      running.push(mv(root, [{ transform: "scale(.95)", filter: "brightness(.85)" }, { transform: "none", filter: "brightness(1)" }], 460));
      if (s && s.el !== root) running.push(mv(s.el, [{ transform: "scale(1)" }, { transform: "scale(1.03)", offset: .4 }, { transform: "scale(1)" }], 420, "ease-in-out", 240));
    }
  };
}
addEventListener("resize", () => { drop(under); under = null; });

// ---- Herunterziehen ----
/** el an seinem Griff nach unten ziehen. on: { start, move(dy), done(dy), undo(dy) } */
function pullable(target, hit, on) {
  let y0 = null, t0 = 0, dy = 0, id = 0, live = false;
  target.addEventListener("pointerdown", (e) => { if (y0 !== null || e.button || calm() || !hit(e)) return; y0 = e.clientY; t0 = e.timeStamp; dy = 0; live = false; id = e.pointerId; });
  target.addEventListener("pointermove", (e) => {
    if (y0 === null || e.pointerId !== id) return;
    dy = Math.max(0, e.clientY - y0);
    if (!live) { if (dy < 6) return; live = true; try { target.setPointerCapture(id); } catch { /* */ } on.start(); }
    on.move(dy);
  });
  const up = (e) => { if (y0 === null || e.pointerId !== id) return; y0 = null; if (!live) return; const v = dy / Math.max(1, e.timeStamp - t0); if (e.type === "pointerup" && (dy > 130 || (dy > 30 && v > .5))) on.done(dy); else on.undo(dy); };
  target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
}
/** Seiten mit Zurück-Knopf: an der Kopfzeile herunterziehen = zurück. */
export function pullPages(root) {
  const settle = (dy) => { const a = mv(root, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], 460, SP); stop(root); running.push(a); a.finished.then(() => { if (under) under.host.style.display = "none"; root.style.background = ""; }, () => {}); root.style.background = "var(--bg)"; };
  pullable(root, (e) => { const h = e.target.closest("header.top"); return !wide() && h?.querySelector("a[data-back]") && !e.target.closest("a,button"); }, {
    start() { stop(root); root.classList.add("moving"); root.style.background = "var(--bg)"; if (under) { if (under.hash === history.state?.kprev) under.host.style.display = ""; else { drop(under); under = null; } } },
    move(dy) {
      root.style.transform = `translateY(${dy}px)`; root.style.clipPath = `inset(${scrollY}px 0px 0px 0px round ${Math.min(34, dy / 2)}px)`;
      if (under) { const k = Math.min(1, dy / 400); under.page.style.transform = `scale(${.94 + .06 * k})`; under.page.style.filter = `brightness(${.8 + .2 * k})`; }
    },
    done(dy) { pull = dy; const h = location.hash; root.querySelector("header.top a[data-back]").click(); setTimeout(() => { if (pull && location.hash === h) { pull = 0; settle(dy); } }, 700); },
    undo: settle,
  });
}
/** Fenster von unten: am Griff herunterziehen. ask: schliessen (fragt bei ungespeicherten Eingaben selbst nach). */
export function pullSheet(box, ask) {
  pullable(box, (e) => e.target.closest(".grab"), {
    start() { box.getAnimations().forEach((a) => a.cancel()); }, move(dy) { box.style.transform = `translateY(${dy}px)`; },
    done(dy) { box.dataset.dy = dy; Promise.resolve(ask()).then(() => { if (box.getRootNode() === document && box.isConnected) { mv(box, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], 420, SP); box.style.transform = ""; } delete box.dataset.dy; }); },
    undo(dy) { mv(box, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], 460, SP); box.style.transform = ""; },
  });
}
/** Fenster verschwindet: für die App ist es sofort weg, zu sehen ist noch, wie es hinuntergleitet. */
export function sheetOut(bg) {
  const box = bg.firstElementChild, y = +box.dataset.dy || 0, top = box.scrollTop; bg.remove(); if (calm()) return;
  const host = shell(bg, 50, { left: 0, width: innerWidth }); box.style.transform = ""; box.scrollTop = top;
  mv(bg, [{ backgroundColor: "rgba(0,0,0,.45)" }, { backgroundColor: "rgba(0,0,0,0)" }], 260, "ease-out", 0, { fill: "both" });
  const a = mv(box, wide() ? [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.97)" }] : [{ transform: `translateY(${y}px)` }, { transform: "translateY(105%)" }], wide() ? 180 : 280, "cubic-bezier(.4,0,.8,.6)", 0, { fill: "both" });
  a.finished.then(() => host.remove(), () => host.remove());
}

// ---- Markierung gleitet zum neuen Eintrag (Menü, Umschalter) ----
export function slidePip(el, was) {
  if (!el || !was?.width || calm()) return;
  const r = el.getBoundingClientRect(), dx = was.left - r.left, dy = was.top - r.top; if (Math.abs(dx) + Math.abs(dy) < 3 || Math.abs(dy) > 700) return;
  mv(el, [{ transform: `translate(${dx}px,${dy}px) scaleX(${was.width / r.width})` }, { transform: "none" }], 520, SP, 0, { pseudoElement: "::before" });
}
document.addEventListener("click", (e) => {
  const seg = e.target.closest?.(".seg"), on = seg?.querySelector(".on"); if (!on || !e.target.closest("button,a")) return;
  const was = on.getBoundingClientRect(), i = [...document.querySelectorAll(".seg")].indexOf(seg);
  requestAnimationFrame(() => { const n = document.querySelectorAll(".seg")[i]?.querySelector(".on"); if (n) { const r = n.getBoundingClientRect(); slidePip(n, { left: was.left, width: was.width, top: r.top }); if (!n.closest(".lv-tabs")) alive(n.closest("main")); } });
}, true);
