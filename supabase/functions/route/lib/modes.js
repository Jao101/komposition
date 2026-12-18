// Verkehrsmittel. Die Art wird aus der Kategorie des Fahrplans abgeleitet (keine eigene Datenbank-Spalte).
// route: womit die Linie berechnet wird. rail = Schienen (Zug, Tram, Metro), road = Strassen (Bus),
// ship = Fährlinien, null = Luftlinie zwischen den Stationen (Seilbahn).
// Flugzeug gibt es bewusst nicht.
export const MODES = {
  rail: { label: "Zug", icon: "🚆", api: "train", route: "rail", color: "#c60018" },
  tram: { label: "Tram", icon: "🚊", api: "tram", route: "rail", color: "#d9480f" },
  metro: { label: "Metro", icon: "🚇", api: "tram", route: "rail", color: "#7b2cbf" },
  bus: { label: "Bus", icon: "🚌", api: "bus", route: "road", color: "#2b8a3e" },
  ship: { label: "Schiff", icon: "⛴️", api: "ship", route: "ship", color: "#1971c2" },
  cable: { label: "Seilbahn", icon: "🚡", api: "cableway", route: null, color: "#6741d9", dash: "6 8" },
};
/** Auswahl im Check-in (Metro läuft beim Fahrplan unter «Tram»). */
export const PICK = ["rail", "tram", "bus", "ship", "cable"];
/** Kategorie-Code, der bei von Hand erfassten Fahrten gespeichert wird. */
export const CODE = { rail: "", tram: "T", metro: "M", bus: "B", ship: "BAT", cable: "GB" };

const SETS = {
  bus: ["B", "BUS", "NB", "NFB", "RUF", "TAXI"],
  tram: ["T", "TRAM", "NFT"],
  metro: ["M", "MET", "METRO"],
  ship: ["BAT", "SHIP", "FAE", "FÄH", "SCH", "SHP"],
  cable: ["GB", "SL", "LB", "PB", "LUB", "FUN", "FUNI", "ASC", "CABLE", "GOND"],
};
/** Art der Fahrt aus der Fahrplan-Kategorie. Unbekannt oder leer = Zug (wie bisher). */
export function modeOf(category) {
  const c = String(category || "").trim().toUpperCase();
  for (const [k, list] of Object.entries(SETS)) if (list.includes(c)) return k;
  return "rail";
}
export const infoOf = (t) => MODES[modeOf(t?.category)];
