// Umsteigezeiten pro Bahnhof (data/umsteig.json, aus dem Schweizer Fahrplan; erzeugt mit scripts/umsteig.py). Gehört zur App-Hülle, also auch ohne Netz da.
let data = null, busy = null;
/** Geladene Tabelle oder null. */
export const umData = () => data;
/** Einmal laden. Gibt true zurück, wenn sie neu da ist. */
export function umLoad() {
  if (data) return Promise.resolve(false);
  return busy ||= fetch("data/umsteig.json").then((r) => (r.ok ? r.json() : null)).then((d) => { data = d?.min ? d : null; return !!data; }).catch(() => false).finally(() => { busy = null; });
}
