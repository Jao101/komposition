import { sb } from "../api.js";
import { S, emit, load } from "../store.js";
import { html } from "../lib/util.js";
import { tagsOf } from "../lib/tags.js";
import { ago, hm, dateShort, duration, minutes, num, actualArr, depTz, arrTz } from "../lib/format.js";
import { avatar, lineBadge, vehicleLinks, vtype, toast } from "../ui.js";
import { ridesWith, vehicleWord } from "../lib/together.js";
import { notify } from "../push.js";

export function tripCard(t, { showUser = true } = {}) {
  const L = S.likes.filter((l) => l.trip_id === t.id), C = S.comments.filter((c) => c.trip_id === t.id);
  const liked = L.some((l) => l.user_id === S.me.id), ev = t.event_id && S.events.find((x) => x.id === t.event_id);
  const min = minutes(t), who = t.rider || S.name, mates = [...new Set(ridesWith(t, S.trips).map((o) => o.rider).filter(Boolean))];
  return html`<article class="card trip">
    <a href="#/fahrt/${t.id}" style="display:block">
      <div class="head">${showUser ? avatar(who, "", t.user_id) : ""}<div class="grow"><b>${showUser ? who : dateShort(t.traveled_on)}</b>
        <div class="mu">${showUser ? dateShort(t.traveled_on) + " · " : ""}${ago(t.created_at)}${t.is_private ? " · 🔒" : ""}</div></div>
        ${t.points ? html`<span class="tag pt">+${t.points}</span>` : ""}</div>
      <div class="row">${lineBadge(t)}<div class="route grow ell">${t.from_station} → ${t.to_station}</div></div>
      ${t.dep && t.arr ? html`<div class="times"><b>${hm(t.dep, depTz(t))}</b><span class="bar"></span><span class="mu">${duration(min)}</span><span class="bar"></span>${actualArr(t) ? html`<span><span class="was">${hm(t.arr, arrTz(t))}</span> <b class="bad">${hm(actualArr(t), arrTz(t))}</b></span>` : html`<b>${hm(t.arr, arrTz(t))}</b>`}</div>` : ""}
    </a>
    <div class="tags">
      ${t.km ? html`<span class="tag">📏 ${num(t.km)} km</span>` : ""}
      ${vtype(t) ? html`<span class="tag">${vtype(t)}</span>` : ""}
      ${t.delay_min ? html`<span class="tag bad">+${t.delay_min} min</span>` : ""}
      ${ev ? html`<span class="tag">📅 ${ev.name}</span>` : ""}
      ${tagsOf(t).map((g) => html`<span class="tag">#${g}</span>`)}
      ${t.operator ? html`<span class="tag">${t.operator.replace(/-.*/, "")}</span>` : ""}
    </div>
    ${t.vehicle_numbers.length ? html`<div class="tags">${vehicleLinks(t.vehicle_numbers)}</div>` : ""}
    ${t.note ? html`<div class="note">${t.note}</div>` : ""}
    ${mates.length ? html`<div class="mu together">🤝 mit ${mates.join(", ")} im selben ${vehicleWord(t)}</div>` : ""}
    <div class="acts"><button data-like="${t.id}" class="${liked ? "on" : ""}" aria-pressed="${liked}" aria-label="Gefällt mir">${liked ? "♥" : "♡"} ${L.length}</button>
      <a href="#/fahrt/${t.id}">💬 ${C.length}</a></div>
  </article>`;
}

export async function toggleLike(id) {
  const had = S.likes.some((l) => l.trip_id === id && l.user_id === S.me.id);
  S.likes = had ? S.likes.filter((l) => !(l.trip_id === id && l.user_id === S.me.id)) : [...S.likes, { trip_id: id, user_id: S.me.id }];
  emit();
  const r = had ? await sb.from("likes").delete().match({ trip_id: id, user_id: S.me.id }) : await sb.from("likes").insert({ trip_id: id });
  if (r.error) { toast(r.error.message); load(); }
  else if (!had) notify("like", id);
}

export function bindCards(main) {
  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-like]");
    if (b) { e.preventDefault(); toggleLike(+b.dataset.like); }
  });
}
