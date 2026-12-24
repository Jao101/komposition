import { sb, searchStations } from "../api.js";
import { rideOn } from "../weiter.js";
import { S, tripById, load, mine, flushQueue } from "../store.js";
import { html, esc, uniq } from "../lib/util.js";
import { ago, hm, dateDe, duration, minutes, num, zurichDate, actualArr, depTz, arrTz } from "../lib/format.js";
import { avatar, lineBadge, vehicleLinks, vtype, toast, sheet, confirmSheet, emptyBox, delayText, icon, anAb } from "../ui.js";
import { makeMap, lineOf, ensureRoute, retryRoute, leaflet } from "../maps.js";
import { infoOf } from "../lib/modes.js";
import { drawLines } from "../motion.js";
import { bindCards } from "./cards.js";
import { ruheZeile } from "../laufruhe.js";
import { tagsOf, editDetails } from "../lib/tags.js";
import { plausibleVia } from "../lib/via.js";
import { pathKm } from "../lib/geo.js";
import { doubt, sliceStops, applyTimes, timeOf, dateOf } from "../lib/tripedit.js";
import { operatorChoices, typeFor, FLEET, busNr } from "../lib/types.js";
import { fleetPick, fleetDefault, nrsOf, toggleNr } from "./fleetpick.js";
import { ridesWith, sharedPart, vehicleWord } from "../lib/together.js";
import { notify } from "../push.js";
import { isActive } from "../live.js";
import { newInAlbum } from "../lib/album.js";
import { newOn } from "../netz.js";
import { shareTrip } from "./tripshare.js";
import { unitPrice, known } from "../worth.js";
import { costOf, unitKey } from "../lib/worth.js";
import { ticketField, editTicket, suggested } from "../ticketpick.js";
import { ticketOf, ticketName, ticketKind, klOf } from "../lib/tickets.js";
import { abroad, passOf, passStats, upgradeOn, money } from "../lib/passes.js";
import { myPasses, saveTickets } from "../passes.js";
import { myAbos } from "../fares.js";
import { hasAbo, aboText, chf } from "../lib/fares.js";
import { statusUrl } from "../lib/trwl.js";
import { linkMissing } from "../trwllink.js";
import { statusGone, knownGone, trwlLinked, deleteStatus, syncDestination, syncText } from "../traewelling.js";

export function tripView(id) {
  const t = () => tripById(id);
  // Sammelalbum: neue Baureihe oder neue Nummern mit dieser Fahrt
  const albumBox = (x) => newInAlbum(mine(), x.id).map((n) => html`<a class="nz-new al-new" href="#/album/${n.card.key}"><span class="grow"><b>${n.isNew ? `Neu im Album: ${n.card.name}` : n.nrs.length === 1 ? `Neues Fahrzeug: ${n.card.name} ${n.nrs[0].split(" ").pop()}` : `${n.nrs.length} neue Fahrzeuge: ${n.card.name}`}</b>${n.have ? html`<span class="mu">${n.card.open ? n.have : `${n.have} von ${n.card.total}`} gesammelt</span>` : ""}</span><span class="chev">›</span></a>`);
  // «Schweiz freifahren»: neue km dieser Fahrt, wird nach dem Zeichnen gerechnet
  let found = null, stopsOpen = false; // lange Halteliste: auf- oder zugeklappt lassen, wenn neu gezeichnet wird
  const newBox = () => (found && found.km >= 0.05 ? html`<a class="nz-new" href="#/netz${t()?.user_id === S.me.id ? "" : "/" + t()?.user_id}"><span class="grow"><b>+${num(found.km, found.km < 10 ? 1 : 0)} km neu entdeckt</b>${found.cantons.length ? html`<span class="mu">${found.cantons.join(", ")} komplett</span>` : ""}</span><span class="chev">›</span></a>` : "");
  const calcNew = async (main) => {
    try { found = await newOn(t()); } catch { return; }
    const el = main.isConnected && main.querySelector("[data-new]"); if (el) el.innerHTML = String(newBox());
  };
  // Eigene Fahrt: Was kostet sie als Einzelbillett, was mit den eigenen Abos? Wird nach dem Zeichnen geholt.
  const fareBox = () => {
    const x = t(); if (!x || x.user_id !== S.me.id) return "";
    const e = known(unitKey([x])), a = myAbos(), tk = ticketOf(x), P = myPasses(), up = upgradeOn(x.traveled_on, P), pass = passOf(x, P), c = e ? costOf(e, [x], a, !!up) : null, li = (k, v) => html`<div class="li"><span class="mu" style="flex:none">${k}</span><b class="val">${v}</b></div>`;
    const ps = pass && passStats(pass, mine(), P), sug = !tk && x.price == null ? suggested(x) : [], upOn = up && x.price == null && klOf(x, a) === "1" && !pass;
    const paid = pass ? (ps.perTrip != null ? ["Kosten pro Fahrt", money(ps.perTrip, pass.currency)] : null) : x.price != null ? ["Selbst bezahlt", chf(x.price)] : !c || (!tk && !hasAbo(a)) ? null : c.pay === null ? ["Bezahlt", "Preis eintragen"] : c.up ? ["Klassenwechsel in die 1. Klasse", chf(c.pay)] : [tk ? "Bezahlt" : "Mit deinem Abo", c.pay ? chf(c.pay) : ticketKind(tk) === "free" || !tk ? "im Abo" : ticketName(tk, abroad(x) === false)];
    return html`<div class="card list t-fare"><button class="li tap" data-ticket><span class="mu" style="flex:none">Billett</span><b class="val">${tk ? ticketName(tk, abroad(x) === false) : hasAbo(a) ? aboText(a) : "Nicht angegeben"}</b><span class="lk">Ändern</span></button>
      ${c ? li("Preis ohne Abo", chf(c.full)) : ""}${paid ? li(...paid) : ""}${upOn ? li("Tages-Upgrade 1. Klasse", `${chf(+up.price || 0)} für den Tag`) : ""}${ps?.used && (pass.days || ps.used > 1) ? li("Reisetage", pass.days ? `${ps.used} von ${pass.days}` : ps.used) : ""}
      ${sug.length ? html`<div class="t-sug"><span class="mu">Passendes Billett</span><div class="chips">${sug.map(({ p }) => html`<button class="chip" data-usepass="${p.id}">${p.name} übernehmen</button>`)}</div></div>` : ""}</div>`;
  };
  const calcFare = async (main) => {
    const x = t(); if (!x || x.user_id !== S.me.id) return;
    try { await unitPrice([x]); } catch { return; }
    const el = main.isConnected && main.querySelector("[data-fare]"); if (el) el.innerHTML = String(fareBox());
  };
  // Eigene Fahrt, auch bei Träwelling eingecheckt: dorthin wechseln. Dort gelöscht: kein Link.
  const trwlBox = () => {
    const x = t(), u = x?.user_id === S.me.id && !knownGone(x.details?.trwl) ? statusUrl(x) : "";
    return u ? html`<div class="card list"><a class="li tap" href="${u}" target="_blank" rel="noopener" data-trwllink><b class="grow">Bei Träwelling ansehen</b><span class="chev">›</span></a></div>` : "";
  };
  const checkTrwl = async (main) => {
    const x = t(); if (!x || x.user_id !== S.me.id || !(statusUrl(x) ? await statusGone(x.details.trwl) : await linkMissing(x.id))) return;
    const el = main.isConnected && main.querySelector("[data-trwl]"); if (el) el.innerHTML = String(trwlBox());
  };
  const page = () => {
    const x = t();
    if (!x) return html`<div class="card">${S.loaded ? emptyBox("Diese Fahrt gibt es nicht oder sie ist privat.") : html`<div class="skel"></div>`}</div>`;
    const own = x.user_id === S.me.id, d = x.details || {}, min = minutes(x);
    const L = S.likes.filter((l) => l.trip_id === x.id), C = S.comments.filter((c) => c.trip_id === x.id), liked = L.some((l) => l.user_id === S.me.id);
    const mates = ridesWith(x, S.trips);
    const same = x.vehicle_numbers.length ? S.trips.filter((o) => o.user_id !== x.user_id && !o.is_private && !mates.includes(o) && o.vehicle_numbers.some((n) => x.vehicle_numbers.includes(n))) : [];
    const prev = x.previous_id && tripById(x.previous_id), next = S.trips.filter((o) => o.previous_id === x.id);
    const rows = [d.wagon && ["Wagen", d.wagon], d.seat && ["Sitzplatz", d.seat], d.class && ["Klasse", d.class], !own && d.ticket && ["Billett", ticketName(d.ticket, abroad(x) === false)], d.checked && ["Kontrolle", "Ticket kontrolliert"], own && ruheZeile(x) && ["Laufruhe", ruheZeile(x)]].filter(Boolean);
    const stops = (x.stops || []).filter((s) => s.n);
    // Handy: Kopf, Karte, Rest untereinander. PC (CSS .tripgrid): Karte gross links, Kopf und Rest rechts.
    return html`<div class="tripgrid">
      <div class="card t-head"><div class="row"><a href="#/profil/${x.user_id}" class="row grow">${avatar(x.rider, "", x.user_id)}<div><b>${x.rider}</b><div class="mu">${dateDe(x.traveled_on)} · ${ago(x.created_at)}${x.is_private ? " · privat" : ""}</div></div></a>${x.points ? html`<span class="tag pt" title="Punkte">${x.points} P.</span>` : ""}</div>
        <div class="row" style="margin-top:12px">${lineBadge(x)}<h2 class="grow" style="font-size:20px">${x.from_station} → ${x.to_station}</h2></div>
        ${x.dep && x.arr ? html`<div class="row times" style="margin-top:8px;font-size:17px"><b>${hm(x.dep, depTz(x))}</b><span class="bar"></span><span class="mu">${duration(min)}</span><span class="bar"></span>${actualArr(x) ? html`<span><span class="was">${hm(x.arr, arrTz(x))}</span> <b class="bad">${hm(actualArr(x), arrTz(x))}</b></span>` : html`<b>${hm(x.arr, arrTz(x))}</b>`}</div>` : ""}
        <div class="mu t-meta">${[x.km ? `${num(x.km)} km` : "", x.delay_min ? html`<b class="bad">+${x.delay_min}' Verspätung</b>` : x.dep && x.arr && +new Date(x.arr) < Date.now() ? "pünktlich" : ""].filter(Boolean).map((v, i) => html`${i ? " · " : ""}${v}`)}</div>
        ${own ? albumBox(x) : ""}<div data-new>${newBox()}</div>
        ${isActive(x) ? html`<a class="btn" href="#/live/${x.id}" style="margin-top:10px"><span class="pulse"></span>Live ansehen</a>` : ""}<div class="acts t-acts"><button data-like="${x.id}" class="${liked ? "on" : ""}" aria-pressed="${String(liked)}" aria-label="Gefällt mir, ${L.length}">${icon.heart}${L.length}</button><button data-tocom aria-label="Kommentare, ${C.length}">${icon.chat}${C.length}</button><span class="grow"></span>${own ? html`<button data-edit>Bearbeiten</button>` : ""}<button data-share>Teilen</button></div></div>
      ${mates.length ? html`<div class="card"><h3>Zusammen unterwegs</h3><div class="list">${mates.map((o) => { const sp = sharedPart(x, o); return html`<a class="li tap" href="#/fahrt/${o.id}" style="padding:8px 0">${avatar(o.rider, "", o.user_id)}<div class="grow ell"><b>${o.rider}</b><div class="mu ell">im selben ${vehicleWord(x)}${sp ? html` · gemeinsam ${sp.from} → ${sp.to}` : html` · ${o.from_station} → ${o.to_station}`}</div></div></a>`; })}</div></div>` : ""}
      <div class="t-map"><div class="map sm" id="tmap"></div></div>
      <div class="t-rest stack">
      ${prev || next.length ? html`<div class="card list">${prev ? html`<a class="li tap" href="#/fahrt/${prev.id}">↩ Anschluss von <b>${prev.from_station} → ${prev.to_station}</b></a>` : ""}${next.map((n) => html`<a class="li tap" href="#/fahrt/${n.id}">↪ weiter nach <b>${n.to_station}</b></a>`)}</div>` : ""}
      ${tagsOf(x).length ? html`<div class="tags">${tagsOf(x).map((g) => html`<span class="tag">#${g}</span>`)}</div>` : ""}
      ${x.note ? html`<div class="card">${x.note}</div>` : ""}
      ${rows.length || x.vehicle_numbers.length ? html`<div class="card list t-info">${x.vehicle_numbers.length ? html`<div class="li"><span class="mu" style="flex:none">${vtype(x) || (x.vehicle_numbers.length > 1 ? "Fahrzeuge" : "Fahrzeug")}</span><div class="val tags">${vehicleLinks(x.vehicle_numbers)}</div></div>${same.length ? html`<div class="li mu">${uniq(same.map((o) => o.rider)).join(", ")} ${uniq(same.map((o) => o.rider)).length > 1 ? "sind" : "ist"} schon mit dem gleichen Fahrzeug gefahren.</div>` : ""}` : ""}${rows.map(([k, v]) => html`<div class="li"><span class="mu" style="flex:none">${k}</span><b class="val">${v}</b></div>`)}</div>` : ""}
      <div data-fare>${fareBox()}</div><div data-trwl>${trwlBox()}</div>
      ${stops.length > 2 ? html`<div class="card"><details class="t-stops" ${stops.length <= 8 || stopsOpen ? "open" : ""}><summary><h3>Halte · ${stops.length}</h3></summary><div class="tl">${stops.map((s, i) => html`<div class="s ${i === 0 ? "first" : ""} in ${i === stops.length - 1 ? "end" : ""}">${s.x ? html`<span class="mu">${s.n}</span>` : html`<b>${s.n}</b>`}${i ? anAb(s.t, i < stops.length - 1 ? s.ab : null, s.z) : anAb(null, s.t, s.z)}</div>`)}</div>${stops.some((s) => s.x) ? html`<p class="mu">Graue Halte: ergänzt aus dem heutigen Fahrplan (<a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous</a>).</p>` : ""}</details></div>` : ""}
      <div class="card" id="k"><h3>Kommentare</h3>${C.length ? C.map((c) => html`<div style="margin:8px 0"><b>${c.author}</b> <span class="mu">${ago(c.created_at)}</span>${c.user_id === S.me.id ? html` <button data-cdel="${c.id}" class="x-btn" aria-label="Kommentar löschen">${icon.x}</button>` : ""}<div>${c.body}</div></div>`) : ""}
        <form data-com style="margin-top:10px" class="row"><input maxlength="500" required enterkeyhint="send" placeholder="Kommentar schreiben …" class="grow"><button class="btn s sm">Senden</button></form></div>
      ${own ? html`<button class="btn q" data-del>Fahrt löschen</button>` : ""}
    </div></div>`;
  };

  let map, layer, drawn = false;
  const drawMap = (main) => {
    const x = t(), el = main.querySelector("#tmap");
    if (!x || !el) return;
    if (!window.L) return void leaflet().then(() => main.isConnected && drawMap(main), () => { el.innerHTML = '<div class="empty">Karte konnte nicht geladen werden.</div>'; });
    if (map) layer.clearLayers(); else { map = makeMap(el); layer = L.layerGroup().addTo(map); }
    const line = lineOf(x), P = (x.stops || []).filter((s) => s.c), m = infoOf(x);
    const way = line.length > 1 && L.polyline(line, { color: m.color, weight: 5, opacity: .85, dashArray: m.dash }).addTo(layer);
    P.forEach((s, i) => L.circleMarker(s.c, { radius: i === 0 || i === P.length - 1 ? 7 : 3.5, color: m.color, fillColor: i === 0 ? m.color : "#fff", fillOpacity: 1, weight: 2 }).bindTooltip(esc(s.n)).addTo(layer));
    if (line.length > 1) map.fitBounds(L.latLngBounds(line), { padding: [24, 24], animate: false }); else if (P[0]) map.setView(P[0].c, 11, { animate: false });
    else el.innerHTML = '<div class="empty">Keine Koordinaten.</div>';
    if (way && !drawn) { drawn = true; drawLines([way]); } // nur beim Öffnen
  };

  return {
    back: "#/", title: "Fahrt", keepScroll: true, html: page,
    refresh(main) { // Karte behalten, nur den Rest neu zeichnen
      const old = main.querySelector("#tmap"); main.innerHTML = String(page());
      const el = main.querySelector("#tmap"); if (old && el && map) { el.replaceWith(old); drawMap(main); } else drawMap(main);
      const x = t(); if (x) ensureRoute(x).then((ok) => { if (ok && main.isConnected) { drawMap(main); calcNew(main); } }); calcNew(main); calcFare(main); checkTrwl(main); // Fahrt kann erst nach dem Laden da sein (Seite direkt geöffnet)
    },
    mount(main) {
      main.addEventListener("toggle", (e) => { if (e.target.matches?.(".t-stops")) stopsOpen = e.target.open; }, true);
      drawMap(main);
      const x = t();
      if (x) ensureRoute(x).then((ok) => { if (ok && main.isConnected) { drawMap(main); calcNew(main); } }); calcNew(main); calcFare(main); checkTrwl(main);
      if (location.hash.endsWith("#k")) main.querySelector("#k")?.scrollIntoView();
      let ed = null; try { ed = sessionStorage.getItem("komp-edit"); sessionStorage.removeItem("komp-edit"); } catch { /* privat */ }
      if (x && ed && +ed === x.id && x.user_id === S.me.id) { edit(x); const to = document.querySelector(".sheet [name=to]"); to?.focus(); to?.select(); } // «Weitergefahren?»: gleich das Ziel ändern
      bindCards(main); // auch «Gefällt mir»
      main.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return; const x = t();
        if (b.dataset.tocom !== undefined) { main.querySelector("#k")?.scrollIntoView({ behavior: "smooth" }); main.querySelector("[data-com] input")?.focus({ preventScroll: true }); }
        else if (b.dataset.share !== undefined) { b.disabled = true; try { await shareTrip(x, lineOf(x)); } finally { b.disabled = false; } }
        else if (b.dataset.ticket !== undefined) editTicket(x);
        else if (b.dataset.usepass) { const p = myPasses().find((q) => q.id === +b.dataset.usepass); if (!p) return; b.disabled = true; try { await saveTickets([x.id], p.name, x.details?.class || p.class || null); toast(p.name); await load(); } catch (er) { b.disabled = false; toast("Nicht gespeichert: " + er.message); } }
        else if (b.dataset.edit !== undefined) edit(x);
        else if (b.dataset.cdel) { if (!(await confirmSheet("Kommentar löschen?", "Der Kommentar wird endgültig gelöscht.", "Löschen"))) return; const { error } = await sb.from("comments").delete().eq("id", +b.dataset.cdel); if (error) toast(error.message); await load(); }
        else if (b.dataset.del !== undefined) {
          const name = `${x.from_station} → ${x.to_station}`, both = trwlLinked() && statusUrl(x) && !knownGone(x.details.trwl);
          const how = both ? await askWhere(name) : (await confirmSheet("Fahrt löschen?", `${name} wird endgültig gelöscht.`, "Löschen")) && "here";
          if (!how) return;
          // Zuerst bei Träwelling: klappt das nicht, bleibt auch hier alles (sonst wäre die Verknüpfung weg)
          if (how === "both") try { await deleteStatus(x.details.trwl); } catch (er) { return toast(er.message === "abgemeldet" ? "Nichts gelöscht: Bitte Träwelling in den Einstellungen neu verbinden." : "Nichts gelöscht: Träwelling antwortet gerade nicht richtig."); }
          const { error } = await sb.from("trips").delete().eq("id", x.id); if (error) return toast(error.message);
          if (both) toast(how === "both" ? "Fahrt gelöscht, auch bei Träwelling" : "Fahrt gelöscht, bei Träwelling bleibt sie");
          await load(); location.hash = "#/";
        }
      });
      main.addEventListener("submit", async (e) => {
        if (!e.target.matches("[data-com]")) return; e.preventDefault();
        const inp = e.target.querySelector("input"), body = inp.value.trim(); if (!body) return;
        const { data: cd, error } = await sb.from("comments").insert({ trip_id: +id, author: S.name, body }).select("id"); if (error) return toast(error.message);
        if (cd?.[0]) notify("comment", cd[0].id);
        inp.value = ""; await load();
      });
      return () => { map?.remove(); map = null; };
    },
  };
}

// Fahrt ist auch bei Träwelling: wo löschen? → "both", "here" oder false
const askWhere = (name) => new Promise((res) => {
  let how = false;
  const s = sheet(html`<h3>Fahrt löschen?</h3><p class="mu">${name} ist auch bei Träwelling eingecheckt. Gelöschtes kommt nicht zurück, bei Träwelling auch Likes und Kommentare nicht.</p>
    <button class="btn" data-how="both">Auch bei Träwelling löschen</button><button class="btn s" data-how="here">Nur in Komposition löschen</button><button class="btn s" data-n>Abbrechen</button>`, { onClose: () => { if (!how) res(false); } });
  s.el.querySelectorAll("[data-how]").forEach((b) => (b.onclick = async () => { how = b.dataset.how; await s.close(); res(how); }));
  s.el.querySelector("[data-n]").onclick = () => s.close();
});

// Bearbeiten geht für jede eigene Fahrt, egal wie alt: fehlende Felder alter Fahrten gelten als leer,
// und alle Angaben, die das Formular nicht zeigt, bleiben erhalten (editDetails).
function edit(t) {
  const d = t.details && typeof t.details === "object" ? t.details : {};
  const nrs0 = Array.isArray(t.vehicle_numbers) ? t.vehicle_numbers : [], typ0 = t.vehicle_type ?? "";
  const viaNames = (Array.isArray(d.via) ? d.via : []).map((x) => (typeof x === "string" ? x : x?.n)).filter(Boolean);
  let ser = fleetDefault(t.operator);
  const st0 = Array.isArray(t.stops) ? t.stops : [], date0 = dateOf(t), dep0 = timeOf(t.dep, depTz(t)), arr0 = timeOf(t.arr, arrTz(t));
  const s = sheet(html`<h3>Fahrt bearbeiten</h3><form>
    <h4 style="margin:6px 0 0">Fahrt</h4>
    <div class="row"><div class="grow"><label class="f">Von</label><input name="from" list="stoplist" required autocomplete="off" value="${t.from_station ?? ""}"></div><div class="grow"><label class="f">Nach</label><input name="to" list="stoplist" required autocomplete="off" value="${t.to_station ?? ""}"></div></div>
    <datalist id="stoplist">${uniq(st0.map((x) => x?.n).filter(Boolean)).map((n) => html`<option value="${n}">`)}</datalist>
    <label class="f">Datum</label><input name="date" type="date" required value="${date0}">
    <div class="row"><div class="grow"><label class="f">Abfahrt</label><input name="dep" type="time" value="${dep0}"></div><div class="grow"><label class="f">Ankunft</label><input name="arr" type="time" value="${arr0}"></div></div>
    <div class="row"><div style="flex:0 0 96px"><label class="f">Kategorie</label><input name="cat" list="catlist" maxlength="8" autocapitalize="characters" autocomplete="off" value="${t.category ?? ""}"></div><div class="grow"><label class="f">Zug- oder Liniennummer</label><input name="train" maxlength="20" autocapitalize="characters" value="${t.train ?? ""}"></div></div>
    <datalist id="catlist">${["S", "SN", "R", "RE", "IR", "IC", "ICE", "EC", "RJX", "NJ", "T", "B", "M", "BAT", "GB"].map((c) => html`<option value="${c}">`)}</datalist>
    <label class="f">Linie (nur wenn anders als die Nummer, z. B. S7)</label><input name="line" maxlength="12" autocapitalize="characters" value="${d.line ?? ""}">
    <h4 style="margin:6px 0 0">Fahrzeuge</h4><div id="efl">${fleetPick(t.operator, ser, nrs0)}</div>
    <label class="f">Oder Nummer eintippen (mit Komma)</label><input name="nr" autocapitalize="characters" autocorrect="off" spellcheck="false" value="${nrs0.join(", ")}">
    <label class="f">Fahrzeugtyp</label><input name="typ" value="${typ0}">
    <label class="f">Betreiber</label><input name="op" list="oplist" maxlength="40" autocomplete="off" placeholder="z. B. SBB" value="${t.operator || ""}">
    <datalist id="oplist">${operatorChoices(mine().map((x) => x.operator)).map((o) => html`<option value="${o}">`)}</datalist>
    <label class="f">Verspätung (Min.)</label><input name="delay" type="number" min="0" inputmode="numeric" value="${t.delay_min ?? 0}">
    <label class="f">Notiz</label><input name="note" maxlength="300" value="${t.note ?? ""}">
    <div class="row"><div class="grow"><label class="f">Wagen</label><input name="wagon" maxlength="20" value="${d.wagon || ""}"></div><div class="grow"><label class="f">Klasse</label><select name="class"><option value="">–</option>${["1. Klasse", "2. Klasse"].map((c) => html`<option ${d.class === c ? "selected" : ""}>${c}</option>`)}</select></div></div>
    <label class="f" for="tk-ticket-s">Billett</label>${ticketField(d.ticket || "", { more: suggested(t).map((x) => x.p.name), trip: t })}
    <label class="f">Fährt über (ohne Halt, in Reihenfolge, mit Komma)</label><input name="via" maxlength="120" placeholder="z. B. Thalwil" value="${viaNames.join(", ")}">
    <label class="chk"><input type="checkbox" name="checked" ${d.checked ? "checked" : ""}>Ticket wurde kontrolliert</label>
    <label class="f">Preis CHF (nur du)</label><input name="price" type="number" min="0" step="0.05" inputmode="decimal" value="${t.price ?? ""}">
    <label class="chk"><input type="checkbox" name="priv" ${t.is_private ? "checked" : ""}>Nur für mich sichtbar</label>
    <button class="btn" style="margin-top:14px">Speichern</button></form>`);
  const form = s.el.querySelector("form"), opOf = () => form.elements.op.value.trim() || t.operator || "";
  const drawPick = (list) => { form.querySelector("#efl").innerHTML = String(fleetPick(opOf(), ser, list)); };
  form.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "fl-nr") { e.preventDefault(); form.querySelector("[data-flnr]")?.click(); } }); // Enter fügt den Bus hinzu statt zu speichern
  form.addEventListener("change", (e) => { if (e.target.id === "fl-ser") { ser = e.target.value; drawPick(nrsOf(form.elements.nr.value, opOf())); } });
  form.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fl], [data-flnr]"); if (!b) return;
    const now = nrsOf(form.elements.nr.value, opOf()), add = b.dataset.flnr !== undefined && busNr(FLEET[+ser], form.querySelector("#fl-nr")?.value);
    if (b.dataset.flnr !== undefined && !add) { form.querySelector("#fl-nr")?.focus(); return; }
    const list = add ? [...now.filter((x) => x !== add), add] : toggleNr(now, b.dataset.fl);
    form.elements.nr.value = list.join(", "); drawPick(list);
    if (form.elements.typ.value === typ0 || !form.elements.typ.value) form.elements.typ.value = typeFor(list, opOf()) || typ0; // Typ folgt der Wahl, solange nicht von Hand geändert
  });
  form.onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target), v = (k) => String(f.get(k) || "").trim();
    // Via-Orte: neue Namen in Orte mit Koordinate auflösen; bei Änderung wird die Linie neu berechnet
    const names = v("via").split(",").map((x) => x.trim()).filter(Boolean);
    let via = Array.isArray(d.via) ? d.via : [], viaChanged = names.join("|") !== viaNames.join("|");
    if (viaChanged) {
      try {
        via = [];
        for (const n of names) { const x = (await searchStations(n))[0]; if (!x?.coordinate) return toast(`«${n}» nicht gefunden.`); const c = [x.coordinate.x, x.coordinate.y]; if (!plausibleVia(t.stops || [], { c })) return toast(`«${x.name}» liegt nicht auf der Strecke dieser Fahrt.`); via.push({ n: x.name, c }); }
      } catch { return toast("Orte konnten nicht gesucht werden (kein Netz?)."); }
    }
    const upd = {}, drop = new Set();
    let stops = st0, newRoute = viaChanged, more = null;
    // Bahnhöfe: innerhalb des Laufwegs → Teilstück; sonst neu suchen (dann gilt die alte Fahrplan-Fahrt nicht mehr)
    const from = v("from"), to = v("to");
    if (from !== (t.from_station ?? "") || to !== (t.to_station ?? "")) {
      let part = sliceStops(st0, from, to); const at = (n) => st0.findIndex((x) => x?.n === n), cut = part && d.ojp2 ? at(d.ojp2.n) : -1;
      if (!part) { more = await rideOn(t, to); part = more && sliceStops(more.stops, from, to); if (!part) more = null; } // weitergefahren: Halte aus dem Fahrplan
      if (more || (cut >= 0 && at(part.at(-1).n) <= cut)) drop.add("ojp2"); // Ausstieg vor oder am Trennbahnhof
      if (part) { stops = part; drop.add("rt"); if (part[0].t) upd.dep = part[0].t; if (part.at(-1).t) upd.arr = part.at(-1).t; } // Zeiten der neuen Halte
      else {
        try {
          stops = await Promise.all([[from, t.from_station, st0[0]], [to, t.to_station, st0.at(-1)]].map(async ([n, was, old]) => {
            if (n === was && old?.c) return { n: old.n || n, c: old.c, ...(old.z ? { z: old.z } : {}) };
            const x = (await searchStations(n))[0]; if (!x?.coordinate) throw new Error(`«${n}» nicht gefunden.`);
            return { n: x.name, c: [x.coordinate.x, x.coordinate.y] };
          }));
        } catch (er) { return toast(/nicht gefunden/.test(er.message) ? er.message : "Orte konnten nicht gesucht werden (kein Netz?)."); }
        ["ojp", "ojp2", "tr", "rt", "fz", "wpos", "sc"].forEach((k) => drop.add(k));
      }
      Object.assign(upd, { from_station: stops[0].n, to_station: stops.at(-1).n, stops, km: pathKm(stops) }); newRoute = true;
    }
    // Datum und Zeiten (Ortszeit); Wagenreihung gilt nur für Datum und Zug von damals
    if (v("date") !== date0 || v("dep") !== dep0 || v("arr") !== arr0) {
      // Unveränderte Zeit im Formular = Zeit des (evtl. neuen) Halts
      const dz = stops[0]?.z || depTz(t), az = stops.at(-1)?.z || arrTz(t);
      const depT = v("dep") === dep0 && upd.dep ? timeOf(upd.dep, dz) : v("dep"), arrT = v("arr") === arr0 && upd.arr ? timeOf(upd.arr, az) : v("arr");
      const r = applyTimes({ ...t, dep: upd.dep ?? t.dep, stops }, { date: v("date"), dep: depT, arr: arrT });
      Object.assign(upd, { traveled_on: r.traveled_on, dep: r.dep, arr: r.arr, stops: r.stops });
      if (v("arr") !== arr0 || v("date") !== date0) drop.add("rt");
      if (v("date") !== date0) { drop.add("fz"); drop.add("wpos"); }
    }
    if (v("train") !== (t.train ?? "")) { drop.add("fz"); drop.add("wpos"); }
    const det = editDetails(d, { wagon: v("wagon"), class: v("class"), ticket: v("ticket"), checked: !!f.get("checked") }, viaChanged || newRoute ? { via, viaChanged: true } : {});
    if (v("line")) det.line = v("line"); else delete det.line;
    drop.forEach((k) => delete det[k]); if (more?.ojp2) det.ojp2 = more.ojp2;
    const nrs = nrsOf(v("nr"), v("op"));
    // Nur nachfragen, was gerade geändert wurde
    const q = doubt({ ...t, ...upd, category: v("cat"), operator: v("op"), vehicle_numbers: nrs, delay_min: parseInt(v("delay")) || 0 }, mine(), { times: "dep" in upd || "arr" in upd, nrs: nrs.join() !== nrs0.join() });
    if (q && !(await confirmSheet(...q, "Trotzdem speichern", "Zurück"))) return;
    const { error } = await sb.from("trips").update({ ...upd, ...(newRoute ? { route: null } : {}), category: v("cat"), train: v("train"),
      vehicle_numbers: nrs, vehicle_type: v("typ") || typeFor(nrs, v("op")), operator: v("op"), delay_min: Math.max(0, parseInt(v("delay")) || 0), note: v("note"), is_private: !!f.get("priv"), details: det }).eq("id", t.id);
    if (error) return toast(error.message);
    const r = v("price") === String(t.price ?? "") ? {} : v("price") === "" ? await sb.from("trip_prices").delete().eq("trip_id", t.id) : await sb.from("trip_prices").upsert({ trip_id: t.id, price: +v("price") });
    if (r.error) return toast(r.error.message);
    s.close(); toast("Gespeichert"); if (newRoute) retryRoute(t.id); await load();
    if (upd.to_station && upd.to_station !== t.to_station) { const m = syncText(await syncDestination({ ...t, ...upd, details: det })); if (m) toast(m); }
  };
}
