// Vorschau der Punkte. Gleiche Formel wie der DB-Trigger trips_server_fields.
// Massgebend ist immer der Wert vom Server; das hier ist nur die Anzeige vor dem Einchecken.
export function baseFor(category) {
  const c = String(category || "").toUpperCase();
  if (["ICE", "TGV", "EC", "ECE", "IC", "RJ", "RJX", "NJ"].includes(c)) return 10;
  if (["IR", "IRE", "RE", "PE"].includes(c)) return 8;
  if (["S", "SN"].includes(c)) return 3;
  return 6;
}
export function previewPoints({ category, km, dep, arr, now = Date.now() }) {
  if (!dep || !arr) return 0;
  const d = +new Date(dep), a = +new Date(arr), min = 6e4;
  let factor;
  if (now >= d - 20 * min && now <= a + 10 * min) factor = 1;
  else if (now >= d - 60 * min && now <= a + 60 * min) factor = 0.25;
  else return 1;
  return Math.ceil((baseFor(category) + Math.ceil(Math.min(km, 1500) / 10)) * factor);
}
