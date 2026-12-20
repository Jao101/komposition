// Tags zu einer Fahrt: "Pendeln, #Nachtzug  ferien" -> ["pendeln","nachtzug","ferien"]
export const MAX_TAGS = 8, MAX_TAG_LEN = 20;
export function parseTags(s) {
  const out = [];
  for (const raw of String(s ?? "").split(/[,;\s]+/)) {
    const t = raw.replace(/^#+/, "").toLowerCase().slice(0, MAX_TAG_LEN);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}
export const tagsOf = (t) => (Array.isArray(t?.details?.tags) ? t.details.tags.filter((x) => typeof x === "string") : []);
// Gemeinsame Zusatzangaben (details) aus Eingabewerten bauen; leere Werte weglassen.
export function buildDetails(v) {
  const d = Object.fromEntries(["wagon", "seat", "class", "ticket"].map((k) => [k, String(v[k] ?? "").trim()]).filter((x) => x[1]));
  const tags = parseTags(v.tags);
  if (tags.length) d.tags = tags;
  if (v.checked) d.checked = true;
  return d;
}

/**
 * Angaben einer Fahrt nach dem Bearbeiten: ALLES Bisherige bleibt, nur die Felder des Formulars werden ersetzt
 * (leer = entfernt). So gehen beim Bearbeiten alter Fahrten nie Angaben verloren, auch nicht solche, die die App
 * erst später einführt. via: neue Liste ([] = entfernen); viaChanged: Laufweg neu rechnen (rv weg).
 */
export const FORM_KEYS = ["wagon", "seat", "class", "ticket", "tags", "checked"];
export function editDetails(old, v, { via, viaChanged } = {}) {
  const d = { ...(old && typeof old === "object" && !Array.isArray(old) ? old : {}) };
  for (const k of FORM_KEYS) delete d[k];
  Object.assign(d, buildDetails(v));
  if (via) { if (via.length) d.via = via; else delete d.via; }
  if (viaChanged) { delete d.rv; delete d.rs; } // Linie wird neu gerechnet
  return d;
}
