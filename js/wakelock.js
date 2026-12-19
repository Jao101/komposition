// Bildschirm anlassen (Screen Wake Lock), z. B. auf der Live-Karte während der eigenen Fahrt.
// Der Browser gibt die Sperre frei, wenn die App in den Hintergrund geht; beim Zurückkommen holen wir sie neu.
let lock = null, want = false;
async function take() {
  if (!want || lock || document.hidden || !navigator.wakeLock) return;
  try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } catch { lock = null; }
}
document.addEventListener("visibilitychange", take);
/** on = true: Bildschirm anlassen; false: wieder normal. */
export function keepAwake(on) {
  want = !!on;
  if (want) take(); else if (lock) { lock.release().catch(() => {}); lock = null; }
}
export const awake = () => !!lock;
