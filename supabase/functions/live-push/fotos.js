// Neues Foto im Sammelalbum: Mitteilung an alle, die prüfen (photo_reviewers). Jedes Foto nur einmal (push_sent), nur an Geräte dieser Personen.
import { CARDS } from "../../../js/lib/album.js";

export const fotoMsg = (f) => {
  const c = CARDS.find((x) => x.key === f.card), name = c ? (c.name.startsWith(c.op) ? c.name : `${c.op} ${c.name}`) : "Fahrzeug";
  return { title: "Neues Foto zum Prüfen", body: `${f.rider || "Jemand"} hat ein Foto hochgeladen: ${name}.`, url: `./#/album/${f.card}`, tag: `foto-${f.id}`, tile: ["Foto", "1", "warn"] };
};
/** push(Gerät, Mitteilung) schickt an ein Gerät. Gibt die Anzahl gemeldeter Fotos zurück. */
export async function fotoPush(db, push) {
  const { data: neu, error } = await db.from("vehicle_photos").select("id,card,rider").eq("status", "neu").order("id").limit(20);
  if (error) throw new Error(error.message);
  if (!neu?.length) return 0;
  const { data: old } = await db.from("push_sent").select("key").in("key", neu.map((f) => `foto:${f.id}`)), done = new Set((old || []).map((x) => x.key));
  const L = neu.filter((f) => !done.has(`foto:${f.id}`)); if (!L.length) return 0;
  const { data: who } = await db.from("photo_reviewers").select("user_id"); if (!who?.length) return 0;
  const { data: subs } = await db.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth").in("user_id", who.map((x) => x.user_id)); if (!subs?.length) return 0; // später, wenn ein Gerät da ist
  let n = 0;
  for (const f of L) {
    if ((await db.from("push_sent").insert({ key: `foto:${f.id}` })).error) continue; // schon gemeldet
    await Promise.all(subs.map((s) => push(s, fotoMsg(f)))); n++;
  }
  console.log("FOTOPUSH", JSON.stringify({ fotos: n, geraete: subs.length }));
  return n;
}
