// Letzte Chance: Baureihen im Sammelalbum, die bald ersetzt werden. Reine Daten und Rechnung, ohne DOM.
// Nur Angaben mit Quelle (Stand Dez. 2026). Steht kein festes Datum in der Quelle, sagt «when» das auch so.
// end: letzter Tag ("2027-03-07", dann verschwindet die Baureihe danach von selbst) oder das Jahr, nach dem geordnet wird.
export const LAST = [
  { key: "ab-rheineck-walzenhausen-bdeh-1-2", end: "2027-03-07", where: "Rheineck–Walzenhausen", why: "Der Triebwagen von 1958 wird durch ein Fahrzeug ersetzt, das ohne Lokpersonal fährt.", src: ["bahnonline.ch", "https://www.bahnonline.ch/93771/ab-und-stadler-praesentieren-neues-fahrzeug-fuer-vollautomatisierten-betrieb/"] },
  { key: "regionalps-nina-rabe-525", end: 2027, when: "Ersatz läuft schon", where: "Unterwallis: St-Gingolph–Martigny–Brig, Orsières, Le Châble", why: "Der FLIRT Evo löst sie seit 2026 ab. Ein festes Enddatum ist nicht bekannt.", src: ["eisenbahn.de", "https://eisenbahn.de/eisenbahn-magazin/flirt-evo-neue-stadler-triebzuege-starten-2026-im-regionalverkehr_3451"] },
  { key: "regionalps-domino-rbde-560", end: 2027, when: "Ersatz läuft schon", where: "Unterwallis: St-Gingolph–Martigny–Brig, Orsières, Le Châble", why: "Der FLIRT Evo löst sie seit 2026 ab. Ein festes Enddatum ist nicht bekannt.", src: ["eisenbahn.de", "https://eisenbahn.de/eisenbahn-magazin/flirt-evo-neue-stadler-triebzuege-starten-2026-im-regionalverkehr_3451"] },
  { key: "thurbo-gtw-seetaler-rabe-520", end: 2028, when: "bis etwa 2028", where: "Thurbo, Ostschweiz", why: "Zwei Einzelgänger in der Flotte. Sie gehen vor den anderen GTW.", src: ["railvolution.net", "https://www.railvolution.net/news/thurbo-gtws-will-be-used-in-hungary"] },
  { key: "tpc-bdeh-4-4", end: 2028, when: "Ersatz ab Herbst 2028", where: "Aigle–Leysin, Bex–Villars–Bretaye", why: "13 neue Züge ersetzen die heutigen Fahrzeuge nach und nach.", src: ["tpc.ch", "https://tpc.ch/wp-content/uploads/TPC_Commande-Stadler_communique-medias_28-02-2025.pdf"] },
  { key: "szu-re-456-s4", end: 2029, when: "Ersatz 2028 bis 2029", where: "S4 Zürich HB–Sihlwald", why: "17 neue Züge ersetzen die heutigen Züge der S4.", src: ["zuerich24.ch", "https://zuerich24.ch/articles/275291-szu-kauft-neue-zuege-fuer-s4"] },
  { key: "rbs-seconda-be-4-12", end: 2030, when: "Ersatz 2028 bis 2030", where: "S8 Bern–Bätterkinden", why: "Neue Züge kommen auf den RegioExpress, dafür wechselt der NExT auf die S8.", src: ["rbs.ch", "https://www.rbs.ch/sites/default/files/2025/20241127_mm_rbs_stadler_neuer-re_rbs_stadler.pdf"] },
  { key: "mgb-hge-4-4-ii", end: 2030, when: "bis etwa 2030", where: "Zermatt–Disentis", why: "Der Orion ersetzt ältere Loks und Wagen. Bis 2030 will die Bahn nur noch mit Triebzügen fahren.", src: ["swissinfo.ch", "https://www.swissinfo.ch/ger/matterhorn-gotthard-bahn-bestellt-bei-stadler-rail-weitere-25-zuege/48958422"] },
  { key: "fb-be-8-8", end: 2030, when: "Ersatz ab Ende 2030", where: "S18 Zürich–Esslingen", why: "Die Züge erreichen ab 2030 das Ende ihrer Lebensdauer.", src: ["forchbahn.ch", "https://forchbahn.ch/category/einzelne-projekte/projekt-neue-kursfahrzeuge/"] },
  { key: "sbb-s-bahn-zurich-re-450", end: 2031, when: "Ersatz ab 2031", where: "S-Bahn Zürich", why: "Neue Doppelstockzüge ersetzen zuerst diese Züge.", src: ["watson.ch", "https://www.watson.ch/schweiz/sbb/660642280-die-sbb-vergeben-milliardenauftrag-fuer-neue-doppelstockzuege-an-siemens"] },
  { key: "sbb-lion-re-420", end: 2031, when: "Ersatz ab 2031", where: "S-Bahn Zürich, Stosszeiten", why: "Neue Doppelstockzüge ersetzen auch die Zusatzzüge der Stosszeiten.", src: ["watson.ch", "https://www.watson.ch/schweiz/sbb/660642280-die-sbb-vergeben-milliardenauftrag-fuer-neue-doppelstockzuege-an-siemens"] },
  { key: "bls-nina-rabe-525", end: 2032, when: "Ersatz ab 2032", where: "BLS", why: "Die Lebensdauer endet zwischen 2032 und 2036.", src: ["mobilityblog.ch", "https://www.mobilityblog.ch/bls-plant-ersatz-nina/"] },
  { key: "bls-lotschberger-rabe-535", end: 2032, when: "Ersatz ab 2032", where: "BLS", why: "Die Lebensdauer endet zwischen 2032 und 2036.", src: ["mobilityblog.ch", "https://www.mobilityblog.ch/bls-plant-ersatz-nina/"] },
  { key: "thurbo-gtw-rabe-526", end: 2034, when: "Ersatz 2026 bis 2034", where: "Thurbo, Ostschweiz", why: "Der FLIRT Evo löst sie ab. 93 Züge fahren später in Ungarn weiter.", src: ["toggenburg24.ch", "https://toggenburg24.ch/articles/357695-93-gtw-zuege-gehen-zurueck-an-hersteller-stadler"] },
  { key: "sbb-domino-rbde-560", end: 2034, when: "bis etwa Ende 2034", where: "Regionalzüge der SBB", why: "Der FLIRT Evo löst sie nach und nach ab.", src: ["regionalverkehr.de", "https://regionalverkehr.de/sbb-neuer-flirt-evo-vorgestellt/"] },
];
const byKey = new Map(LAST.map((x) => [x.key, x])), firm = (x) => typeof x.end === "string";
const long = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("de-CH", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

/** Angaben zu einer Karte, sonst null. today: "2026-12-22".
 *  @returns { ...Eintrag, when, days: Tage bis zum letzten Tag oder null, gone: fährt nicht mehr, soon: in den nächsten vier Jahren } */
export function lastOf(key, today) {
  const x = byKey.get(key); if (!x) return null;
  const days = firm(x) ? Math.round((Date.parse(x.end) - Date.parse(today)) / 864e5) : null, gone = days !== null && days < 0;
  const left = days > 1 ? ` (noch ${days} Tage)` : days === 1 ? " (morgen)" : days === 0 ? " (heute)" : "";
  return { ...x, days, gone, soon: +String(x.end).slice(0, 4) <= +today.slice(0, 4) + 4, when: !firm(x) ? x.when : gone ? `fuhr am ${long(x.end)} zum letzten Mal` : `Letzte Fahrt am ${long(x.end)}${left}` };
}
/** Karten des Albums, die bald verschwinden: [{ card, last }], die dringendste zuerst, ohne schon ausgemusterte. */
export const lastChance = (cards, today) => cards.map((card) => ({ card, last: lastOf(card.key, today) })).filter((x) => x.last && !x.last.gone)
  .sort((a, b) => String(a.last.end).slice(0, 4) - String(b.last.end).slice(0, 4) || firm(b.last) - firm(a.last));
