// Mitteilungen zeichnen (nur im Service Worker, klassisches Skript über importScripts in sw.js; keine Importe möglich).
// Der Server schickt neben title/body/url/tag:
//   tile = [klein, gross, Farbe]     Kachel rechts, z. B. ["Gleis", "7", "warn"]; Farbe: Status oder Linie (TONE), sonst Nacht
//   av   = "Name"                    Kachel mit dem Anfangsbuchstaben in der Farbe des Mitglieds (wie avatar in js/ui.js)
//   pic  = { l, k, h, ht, z, zt, d, n, i, f, a: [Name, Zeit], b: [Name, Zeit] }  Fahrt als Bild: Linie, Farbe, Kopfzeile mit Zeit, Ankunft mit Text,
//          Verspätung (Min.), Anzahl Halte, nächster Halt (0 = noch nicht abgefahren, n = angekommen), Weg bis dorthin (0 bis 1), Ein- und Ausstieg
//   acts = [[Text, Adresse], …]      höchstens zwei Knöpfe
// Fehlt etwas oder geht das Zeichnen nicht, bleibt das Logo.
(() => {
  const TONE = { warn: "#8f4a0c", bad: "#a92638", ok: "#1f7a4d", s: "#2f7a69", re: "#8a4a63", ir: "#5c4f92", bus: "#8f5723" }, NIGHT = "#2b3c60";
  const F = "Onest,OnestExt,system-ui,Roboto,sans-serif";
  let fonts = null;
  const loadFonts = () => fonts ||= Promise.all([["Onest", "onest"], ["OnestExt", "onest-ext"]].map(async ([name, file]) => {
    const u = `vendor/${file}.woff2`, r = (await caches.match(u)) || (await fetch(u));
    self.fonts.add(await new FontFace(name, await r.arrayBuffer(), { weight: "100 900" }).load());
  })).catch(() => { fonts = null; }); // ohne Schrift: Schrift des Handys
  const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const url = async (c) => {
    const b = new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer()); let s = "";
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return "data:image/png;base64," + btoa(s);
  };
  /** Text, der in die Breite w passt: erst kleiner (bis min), dann gekürzt. */
  function text(g, s, x, y, size, weight, w, { min = size, align = "left", alpha = 1 } = {}) {
    s = String(s); g.textAlign = align; g.globalAlpha = alpha; g.fillStyle = "#fff";
    const set = () => { g.font = `${weight} ${size}px ${F}`; return g.measureText(s).width; };
    while (set() > w && size > min) size -= 2;
    if (set() > w) { while (s.length > 1 && g.measureText(s + "…").width > w) s = s.slice(0, -1); s = s.trimEnd() + "…"; }
    g.fillText(s, x, y); g.globalAlpha = 1; return g.measureText(s).width;
  }
  function tile([small, big, tone], bg) {
    const c = new OffscreenCanvas(192, 192), g = c.getContext("2d");
    g.fillStyle = bg || TONE[tone] || NIGHT; g.fillRect(0, 0, 192, 192);
    if (small) text(g, small, 96, 62, 34, 500, 160, { min: 24, align: "center", alpha: .88 });
    g.textBaseline = "middle"; text(g, big, 96, small ? 122 : 100, small ? 92 : 108, 700, 160, { min: 34, align: "center" });
    return url(c);
  }
  function picture(p) {
    const W = 1200, H = 600, L = 72, R = W - 72, c = new OffscreenCanvas(W, H), g = c.getContext("2d");
    g.fillStyle = NIGHT; g.fillRect(0, 0, W, H);
    let x = L;
    if (p.l) {
      g.font = `700 46px ${F}`; const w = Math.min(320, g.measureText(p.l).width + 52);
      g.fillStyle = TONE[p.k] || "#40609f"; g.beginPath(); g.roundRect(L, 62, w, 78, 20); g.fill();
      text(g, p.l, L + w / 2, 118, 46, 700, w - 30, { min: 26, align: "center" }); x += w + 32;
    }
    const tw = p.ht ? text(g, p.ht, R, 118, 46, 600, 260, { align: "right" }) + 30 : 0;
    text(g, p.h, x, 118, 46, 600, R - x - tw, { min: 34 });
    const zw = text(g, p.z, L, 268, 96, 700, 420);
    let zx = L + zw + 32;
    if (p.d > 0) { g.font = `700 40px ${F}`; const s = `+${p.d} Min.`, w = g.measureText(s).width + 44; g.fillStyle = TONE.warn; g.beginPath(); g.roundRect(zx, 206, w, 66, 18); g.fill(); text(g, s, zx + w / 2, 253, 40, 700, w, { align: "center" }); zx += w + 28; }
    text(g, p.zt, zx, 268, 46, 500, R - zx, { min: 32, alpha: .85 });
    // Linie mit Halten; der Zug steht zwischen dem letzten und dem nächsten Halt
    const n = Math.max(2, p.n | 0), i = Math.min(n, Math.max(0, p.i | 0)), X = (k) => L + 16 + (k * (R - L - 32)) / (n - 1), Y = 410, at = i === 0 ? X(0) : i >= n ? X(n - 1) : X(i - 1) + (X(i) - X(i - 1)) * Math.min(1, Math.max(0, p.f ?? .5));
    const line = (a, b, o) => { g.globalAlpha = o; g.strokeStyle = "#fff"; g.lineWidth = 16; g.lineCap = "round"; g.beginPath(); g.moveTo(a, Y); g.lineTo(b, Y); g.stroke(); g.globalAlpha = 1; };
    line(X(0), X(n - 1), .3); if (at > X(0)) line(X(0), at, 1);
    const r = n > 24 ? 0 : n > 14 ? 11 : 16;
    for (let k = 0; k < n; k++) { if (!r && k && k < n - 1) continue; g.beginPath(); g.arc(X(k), Y, r || 16, 0, 7); g.fillStyle = k < i ? "#fff" : NIGHT; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = r === 11 ? 6 : 8; g.stroke(); }
    if (i < n) { g.beginPath(); g.arc(at, Y, 28, 0, 7); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = NIGHT; g.lineWidth = 10; g.stroke(); }
    const half = (R - L) / 2 - 20;
    text(g, p.a[0], L, 496, 38, 500, half, { min: 30, alpha: .92 }); text(g, p.a[1], L, 546, 38, 500, half, { alpha: .7 });
    text(g, p.b[0], R, 496, 38, 500, half, { min: 30, align: "right", alpha: .92 }); text(g, p.b[1], R, 546, 38, 500, half, { align: "right", alpha: .7 });
    return url(c);
  }
  /** Zusätze für showNotification: { icon?, image?, actions?, acts }. Wirft nie, dauert höchstens 3 s. */
  self.notiLook = async (d) => {
    const acts = (Array.isArray(d.acts) ? d.acts : []).slice(0, 2), out = { actions: acts.map(([title], i) => ({ action: String(i), title })) };
    const draw = async () => {
      await loadFonts();
      const name = String(d.av || "").trim();
      if (name) out.icon = await tile(["", name[0].toUpperCase()], `hsl(${hue(d.av)} 28% 42%)`);
      else if (Array.isArray(d.tile)) out.icon = await tile(d.tile);
      if (d.pic) out.image = await picture(d.pic);
    };
    await Promise.race([draw().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    return { ...out };
  };
})();
