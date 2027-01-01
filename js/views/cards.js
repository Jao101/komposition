import { sb } from "../api.js";
import { S, emit, load, tripById } from "../store.js";
import { html } from "../lib/util.js";
import { tagsOf } from "../lib/tags.js";
import { ago, hm, dateShort, duration, minutes, num, depTz, arrTz, earlyOf } from "../lib/format.js";
import { avatar, lineBadge, lineClass, vehicleLinks, vtype, toast, icon } from "../ui.js";
import { ridesWith, vehicleWord } from "../lib/together.js";
import { notify } from "../push.js";

/** «Gefällt mir» einer Fahrt: { id, name, n, liked } */
export const herz = (t) => { const L = S.likes.filter((l) => l.trip_id === t.id); return { id: t.id, name: t.rider || "", n: L.length, liked: L.some((l) => l.user_id === S.me.id) }; };
/** Knopf dazu */
export const likeBtn = (h) => html`<button data-like="${h.id}" class="${h.liked ? "on" : ""}" aria-pressed="${String(h.liked)}" aria-label="Gefällt mir${h.name ? `, Fahrt von ${h.name}` : ""}, ${h.n}">${icon.heart}${h.n}</button>`;

/** Eine Fahrt als Karte. group: weitere Fahrten im selben Fahrzeug (stehen im Kopf mit, keine eigene Karte). */
export function tripCard(t, { showUser = true, group = null } = {}) {
  const L = S.likes.filter((l) => l.trip_id === t.id), C = S.comments.filter((c) => c.trip_id === t.id);
  const liked = L.some((l) => l.user_id === S.me.id);
  const min = minutes(t), who = t.rider || S.name, others = group ? group.filter((o) => o !== t) : [];
  const mates = group ? [] : [...new Set(ridesWith(t, S.trips).map((o) => o.rider).filter(Boolean))];
  const names = [who, ...others.map((o) => o.rider || "?")], late0 = (o) => (o.delay_min > 0 ? ` +${o.delay_min}'` : "");
  // Graue Zeile: Datum, Zeit, Betreiber, Fahrzeugtyp. Höchstens 3 Tags: km und Dauer, Fahrzeug, Hashtag.
  // Die Verspätung steht nur einmal: «+5'» bei der Ankunft (ohne Zeiten als Status-Badge).
  const op = t.operator ? t.operator.replace(/-.*/, "") : "", grey = [showUser && dateShort(t.traveled_on), ago(t.created_at), t.is_private && "privat", op, vtype(t)].filter(Boolean).join(" · ");
  const late = t.delay_min > 0 ? html`<span class="st bad">+${t.delay_min}'</span>` : "", hasTimes = t.dep && t.arr, early = earlyOf(t, others);
  const nrs = t.vehicle_numbers || [];
  const tags = [t.km ? html`<span class="tag">${num(t.km)} km${hasTimes ? ` · ${duration(min)}` : ""}</span>` : hasTimes ? html`<span class="tag">${duration(min)}</span>` : "", nrs.length ? html`${vehicleLinks(nrs.slice(0, 1))}${nrs.length > 1 ? html`<span class="tag">+${nrs.length - 1}</span>` : ""}` : "",
    ...tagsOf(t).map((g) => html`<span class="tag">#${g}</span>`)].filter(Boolean).slice(0, 3);
  if (!hasTimes && late) tags.push(late);
  return html`<article class="card trip">
    <a href="#/fahrt/${t.id}" style="display:block">
      <div class="head">${showUser ? (others.length ? html`<span class="av-stack">${[t, ...others].slice(0, 3).map((o) => avatar(o.rider || who, "", o.user_id))}</span>` : avatar(who, "", t.user_id)) : ""}<div class="grow"><b class="ell">${showUser ? names.join(" · ") : dateShort(t.traveled_on)}</b>
        <div class="mu ell">${grey}</div></div>
        ${lineBadge(t)}</div>
      <div class="od ${lineClass(t)}"><span class="rail"><i></i><i></i></span><span class="ell">${t.from_station}</span><span class="t">${hasTimes ? html`${early ? html`<span class="st warn" title="zu früh abgefahren" aria-label="${early} Min. zu früh abgefahren">−${early}'</span>` : ""}${hm(t.dep, depTz(t))}` : ""}</span>
        <span class="ell">${t.to_station}</span><span class="t">${hasTimes ? html`${late}${hm(t.arr, arrTz(t))}` : ""}</span></div>
    </a>
    ${t.note ? html`<div class="note">${t.note}</div>` : ""}
    ${mates.length ? html`<div class="mu together">mit ${mates.join(", ")} im selben ${vehicleWord(t)}</div>` : ""}
    ${others.length ? html`<div class="mu together">mit ${others.map((o, i) => html`${i ? ", " : ""}<a href="#/fahrt/${o.id}" class="u">${o.rider}${o.from_station !== t.from_station || o.to_station !== t.to_station ? ` (${o.from_station} → ${o.to_station})` : ""}${late0(o)}</a>`)} im selben ${vehicleWord(t)}</div>` : ""}
    <div class="t-foot"><div class="tags">${tags}</div>${t.wait ? html`<span class="mu">wird noch gesendet</span>` : html`<div class="acts"><button data-like="${t.id}" class="${liked ? "on" : ""}" aria-pressed="${String(liked)}" aria-label="Gefällt mir, ${L.length}">${icon.heart}${L.length}</button>
      <a href="#/fahrt/${t.id}" aria-label="Kommentare, ${C.length}">${icon.chat}${C.length}</a></div>`}</div>
  </article>`;
}

export async function toggleLike(id) {
  if (tripById(id)?.wait) return toast("Das geht, sobald die Fahrt gesendet ist.");
  const had = S.likes.some((l) => l.trip_id === id && l.user_id === S.me.id);
  S.likes = had ? S.likes.filter((l) => !(l.trip_id === id && l.user_id === S.me.id)) : [...S.likes, { trip_id: id, user_id: S.me.id }];
  emit();
  const r = had ? await sb.from("likes").delete().match({ trip_id: id, user_id: S.me.id }) : await sb.from("likes").insert({ trip_id: id });
  if (r.error) { S.likes = had ? [...S.likes, { trip_id: id, user_id: S.me.id }] : S.likes.filter((l) => !(l.trip_id === id && l.user_id === S.me.id)); emit(); toast(r.error.message); load().catch(() => {}); } // nicht gespeichert: zurücknehmen
  else if (!had) notify("like", id);
}

export function bindCards(main) {
  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-like]");
    if (b) { e.preventDefault(); toggleLike(+b.dataset.like); }
  });
}
