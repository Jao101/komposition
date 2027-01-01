// Zugformation beim Train Formation Service v2 (opentransportdata.swiss) abfragen. Für die Funktionen «formation» (App) und «live-push» (fehlende Fahrzeugnummern).
// Ersatzweg: Die kombinierte Antwort («full») scheitert, wenn Planung und Echtzeit nicht zusammenpassen: verschieden viele Fahrzeuge (kurzfristig umformiert)
//   oder ein anderer Start- oder Endbahnhof (Zug verkürzt oder verlängert, zum Beispiel in der Silvesternacht). Auch bei lückenhaften Angaben («must not be null»).
//   Dann einzeln fragen: pro Halt (Reihung, Sektoren), sonst pro Fahrzeug. Diese Antwort trägt «ersatz»: "stop_based" oder "vehicle_based".
/** → { data } oder { error, status, detail }. Protokolliert Status und Anfang der Antwort, nie den Schlüssel. */
export async function formationAsk({ evu, date, train }, key, f = fetch) {
  const q = new URLSearchParams({ evu, operationDate: date, trainNumber: train });
  const ask = (kind) => f(`https://api.opentransportdata.swiss/formation/v2/formations_${kind}?` + q, { headers: { Authorization: "Bearer " + key, Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  let r; try { r = await ask("full"); } catch { return { error: "upstream_unreachable" }; }
  if (r.ok) return { data: await r.json() };
  const body = (await r.text()).slice(0, 300);
  console.log("FORMATION", JSON.stringify({ evu, date, train, status: r.status, body }));
  if (/different numbers|find CUS Formation|must not be null/.test(body)) for (const kind of ["stop_based", "vehicle_based"]) {
    try {
      const e = await ask(kind), t = await e.text(); let d = null; try { d = JSON.parse(t); } catch { /* keine Daten */ }
      const n = (k) => (Array.isArray(d?.[k]) ? d[k].length : 0), ok = e.ok && n(kind === "stop_based" ? "formationsAtScheduledStops" : "formations") > 0;
      console.log("FORMATION_ERSATZ", JSON.stringify({ evu, train, kind, status: e.status, halte: n("formationsAtScheduledStops"), teile: n("formations"), felder: Object.keys(d ?? {}), anfang: ok ? undefined : t.slice(0, 200) }));
      if (ok) return { data: { ...d, ersatz: kind } };
    } catch { console.log("FORMATION_ERSATZ", JSON.stringify({ evu, train, kind, status: 0 })); }
  }
  return { error: "upstream", status: r.status, detail: body };
}
