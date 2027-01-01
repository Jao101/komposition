// Likes und Kommentare gesammelt melden: dreimal am Tag eine Mitteilung pro Person statt jede einzeln.
// Jedes Ereignis nur einmal (push_sent, gleiche Schlüssel wie die Funktion «push», die ältere Apps noch sofort aufrufen).
export const ZEITEN = [8, 13, 19]; // Uhr in der Schweiz
const HM = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Ist jetzt eine Sammelzeit? Zehn Minuten lang, falls ein Lauf ausfällt. */
export const sozialZeit = (now) => { const [h, m] = HM.format(now).split(":").map(Number); return ZEITEN.includes(h) && m < 10; };

const strecke = (t) => `${t.from_station} → ${t.to_station}`, kurz = (s, n) => { const x = String(s || "").replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n - 1) + "…" : x; };
const zahl = (n, eins, viele) => (n ? `${n} ${n === 1 ? eins : viele}` : "");
/** L: [{ name, t: Fahrt, body? }] einer Person, body nur bei Kommentaren */
export function sozialMsg(L) {
  const K = L.filter((x) => x.body != null), H = L.filter((x) => x.body == null), one = new Set(L.map((x) => x.t.id)).size === 1, x = L[0];
  const base = { url: one ? `./#/fahrt/${x.t.id}` : "./#/ich", tag: "sozial", av: (K[0] || x).name, ...(one && K.length ? { acts: [["Antworten", `./#/fahrt/${x.t.id}`]] } : {}) };
  if (L.length === 1) return x.body != null ? { ...base, title: `${x.name} hat kommentiert`, body: `«${kurz(x.body, 120)}»\n${strecke(x.t)}` } : { ...base, title: `${x.name} gefällt deine Fahrt`, body: strecke(x.t) };
  // Kommentare zuerst, Likes nach Fahrt zusammengefasst
  const by = new Map(); for (const h of H) by.set(h.t.id, [...(by.get(h.t.id) || []), h]);
  const rows = [...K.map((k) => `${k.name}: «${kurz(k.body, 80)}»`), ...[...by.values()].map((l) => `${l.length > 2 ? `${l.length} Personen` : l.map((h) => h.name).join(" und ")} gefällt ${strecke(l[0].t)}`)];
  return { ...base, title: [zahl(H.length, "Like", "Likes"), zahl(K.length, "Kommentar", "Kommentare")].filter(Boolean).join(" und "), body: [...rows.slice(0, 4), ...(rows.length > 4 ? [`und ${rows.length - 4} weitere`] : [])].join("\n") };
}

const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data || []; };
/** push(Gerät, Mitteilung) schickt an ein Gerät. Gibt die Anzahl gemeldeter Ereignisse zurück. */
export async function sozialPush(db, push, now) {
  if (!sozialZeit(now)) return 0;
  const since = new Date(now - 864e5).toISOString();
  const [likes, comments] = (await Promise.all([db.from("likes").select("trip_id,user_id").gte("created_at", since).order("created_at").limit(500), db.from("comments").select("id,trip_id,user_id,body").gte("created_at", since).order("created_at").limit(500)])).map(ok);
  const all = [...likes.map((l) => ({ key: `like:${l.trip_id}:${l.user_id}`, ...l })), ...comments.map((c) => ({ key: `comment:${c.id}`, ...c, body: c.body || "" }))]; if (!all.length) return 0;
  const done = new Set(ok(await db.from("push_sent").select("key").in("key", all.map((x) => x.key))).map((x) => x.key)), neu = all.filter((x) => !done.has(x.key)); if (!neu.length) return 0;
  const trips = new Map(ok(await db.from("trips").select("id,user_id,from_station,to_station").in("id", [...new Set(neu.map((x) => x.trip_id))])).map((t) => [t.id, t]));
  const names = new Map(ok(await db.from("members").select("user_id,display_name").in("user_id", [...new Set(neu.map((x) => x.user_id))])).map((m) => [m.user_id, m.display_name]));
  const per = new Map(); // Person, der die Fahrt gehört → Ereignisse
  for (const x of neu) { const t = trips.get(x.trip_id); if (t && t.user_id !== x.user_id) per.set(t.user_id, [...(per.get(t.user_id) || []), { ...x, t, name: names.get(x.user_id) || "Jemand" }]); }
  if (!per.size) return 0;
  const subs = ok(await db.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth,prefs").in("user_id", [...per.keys()])).filter((s) => s.prefs?.social !== false);
  let n = 0;
  for (const [uid, L] of per) {
    const to = subs.filter((s) => s.user_id === uid), mine = []; if (!to.length) continue;
    for (const x of L) if (!(await db.from("push_sent").insert({ key: x.key })).error) mine.push(x); // sonst eben schon gemeldet
    if (!mine.length) continue;
    const msg = sozialMsg(mine); await Promise.all(to.map((s) => push(s, msg))); n += mine.length;
  }
  if (n) console.log("SOZIALPUSH", JSON.stringify({ ereignisse: n, personen: per.size }));
  return n;
}
