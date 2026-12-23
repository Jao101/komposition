// Verkehrsmittel. Die Art wird aus der Kategorie des Fahrplans abgeleitet (keine eigene Datenbank-Spalte).
// route: womit die Linie berechnet wird. rail = Schienen (Zug, Tram, Metro), road = Strassen (Bus),
// ship = Fährlinien, null = Luftlinie zwischen den Stationen (Seilbahn).
// Flugzeug gibt es bewusst nicht.
export const MODES = {
  rail: { label: "Zug", icon: "train", api: "train", route: "rail", color: "#40609f" },
  tram: { label: "Tram", icon: "train", api: "tram", route: "rail", color: "#a8512b" },
  metro: { label: "Metro", icon: "train", api: "tram", route: "rail", color: "#6b4fa0" },
  bus: { label: "Bus", icon: "bus", api: "bus", route: "road", color: "#9a602b" },
  ship: { label: "Schiff", icon: "ship", api: "ship", route: "ship", color: "#2c7f9a" },
  cable: { label: "Seilbahn", icon: "cable", api: "cableway", route: null, color: "#5c4f92", dash: "6 8" },
};
/** Auswahl im Check-in (Metro läuft beim Fahrplan unter «Tram»). */
export const PICK = ["rail", "tram", "bus", "ship", "cable"];
/** Kategorie-Code, der bei von Hand erfassten Fahrten gespeichert wird. */
export const CODE = { rail: "", tram: "T", metro: "M", bus: "B", ship: "BAT", cable: "GB" };

const SETS = {
  bus: ["B", "BUS", "NB", "NFB", "RUF", "TAXI", "EV"],
  tram: ["T", "TRAM", "NFT"],
  metro: ["M", "MET", "METRO", "U"],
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
