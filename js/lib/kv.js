// Kleiner Speicher auf dem Gerät (IndexedDB). localStorage fasst nur etwa 5 MB, das reicht für rund 1800 Fahrten mit Linien.
let dbP = null;
const open = () => (dbP ||= new Promise((ok, fail) => {
  const r = indexedDB.open("komposition", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result); r.onerror = () => { dbP = null; fail(r.error); };
}));
async function run(mode, f) {
  const db = await open();
  return new Promise((ok, fail) => { const t = db.transaction("kv", mode), q = f(t.objectStore("kv")); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => fail(t.error || q.error); });
}
/** Wert lesen (null, wenn nichts da ist oder der Browser keinen Speicher erlaubt). */
export const kvGet = (k) => run("readonly", (s) => s.get(k)).then((v) => v ?? null, () => null);
/** Wert ablegen; true, wenn es geklappt hat. */
export const kvSet = (k, v) => run("readwrite", (s) => s.put(v, k)).then(() => true, () => false);
export const kvDel = (k) => run("readwrite", (s) => s.delete(k)).then(() => true, () => false);
