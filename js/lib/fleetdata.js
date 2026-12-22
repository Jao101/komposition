// Baureihen-Namen nach Land. Quelle: allgemein bekannte Nummern der Bahnen (eigenes Wissen, nicht amtlich).
// Schlüssel: Baureihe so, wie sie in der EVN steht (CH/D/I: 3 Ziffern, A: 4 Ziffern).
// Unbekannte Baureihen zeigen nur das Land.

// UIC-Ländercode → [Kürzel, Name]
export const COUNTRY = {
  85: ["CH", "Schweiz"], 80: ["D", "Deutschland"], 81: ["A", "Österreich"], 83: ["I", "Italien"], 87: ["F", "Frankreich"],
  88: ["B", "Belgien"], 84: ["NL", "Niederlande"], 82: ["L", "Luxemburg"], 54: ["CZ", "Tschechien"], 56: ["SK", "Slowakei"],
  51: ["PL", "Polen"], 55: ["H", "Ungarn"], 79: ["SLO", "Slowenien"], 78: ["HR", "Kroatien"], 86: ["DK", "Dänemark"],
  74: ["S", "Schweden"], 76: ["N", "Norwegen"], 10: ["FIN", "Finnland"], 71: ["E", "Spanien"], 94: ["P", "Portugal"],
  70: ["GB", "Grossbritannien"], 60: ["IRL", "Irland"], 53: ["RO", "Rumänien"], 52: ["BG", "Bulgarien"], 72: ["SRB", "Serbien"], 73: ["GR", "Griechenland"],
};
// Länder mit vierstelliger Baureihe in der EVN (Ziffern 5–8 statt 6–8)
export const FOUR = new Set(["A", "F", "B", "NL", "L", "H", "SLO", "HR", "DK", "S", "N", "FIN", "E", "P", "GB", "IRL", "RO", "BG", "SRB", "GR"]);

const D = {
  101: "BR 101", 103: "BR 103", 111: "BR 111", 112: "BR 112", 114: "BR 114", 120: "BR 120", 143: "BR 143",
  145: "Traxx", 146: "Traxx", 147: "Traxx", 152: "BR 152", 155: "BR 155", 185: "Traxx", 186: "Traxx", 187: "Traxx", 189: "BR 189",
  193: "Vectron", 218: "BR 218", 232: "Ludmilla", 233: "Ludmilla", 245: "Traxx", 247: "Vectron", 248: "Vectron DM",
  401: "ICE 1", 402: "ICE 2", 403: "ICE 3", 406: "ICE 3M", 407: "ICE 3 (Velaro D)", 408: "ICE 3neo", 411: "ICE T", 415: "ICE T", 412: "ICE 4", 812: "ICE 4",
  420: "ET 420", 422: "ET 422", 423: "ET 423", 424: "ET 424", 425: "ET 425", 426: "ET 426", 428: "FLIRT", 429: "FLIRT", 430: "ET 430",
  440: "Coradia", 442: "Talent 2", 445: "Twindexx", 462: "Desiro HC", 463: "Mireo", 480: "S-Bahn Berlin", 481: "S-Bahn Berlin", 483: "S-Bahn Berlin", 484: "S-Bahn Berlin", 490: "S-Bahn Hamburg",
  612: "RegioSwinger", 620: "LINT", 622: "LINT", 623: "LINT", 640: "LINT", 642: "Desiro", 643: "Talent", 644: "Talent", 648: "LINT", 650: "RegioShuttle",
};
const A = {
  1016: "Taurus", 1116: "Taurus", 1216: "Taurus", 1142: "Rh 1142", 1144: "Rh 1144", 1063: "Rh 1063", 1064: "Rh 1064", 1163: "Rh 1163",
  1293: "Vectron", 2016: "Hercules", 2068: "Rh 2068", 2070: "Hector", 4011: "ICE T", 4020: "Rh 4020", 4023: "Talent", 4024: "Talent", 4124: "Talent",
  4744: "Cityjet", 4746: "Cityjet", 4758: "Talent 3", 5022: "Desiro", 5047: "Rh 5047",
};
const I = {
  191: "E.191", 402: "E.402", 405: "E.405", 412: "E.412", 464: "E.464", 483: "E.483", 494: "E.494",
  400: "Frecciarossa 1000", 470: "ETR 470", 485: "ETR 485", 500: "ETR 500", 600: "ETR 600", 610: "ETR 610", 700: "ETR 700",
  425: "Jazz", 421: "Rock", 521: "Rock", 522: "Rock", 103: "Pop", 104: "Pop",
};
// Schweiz (Normalspur)
const CH = {
  // Lokomotiven
  420: "Re 420", 421: "Re 421", 425: "Re 425", 430: "Re 430", 436: "Re 436", 446: "Re 446", 450: "Re 450", 456: "Re 456", 460: "Re 460", 465: "Re 465",
  474: "Re 474", 475: "Re 475", 481: "Re 481", 482: "Re 482", 484: "Re 484", 485: "Re 485", 486: "Re 486", 193: "Vectron", 187: "Traxx", 186: "Traxx",
  610: "Ae 610", 620: "Re 620", 841: "Am 841", 843: "Am 843", 922: "Ee 922", 923: "Eem 923", 934: "Ee 934", 940: "Aem 940",
  // Triebzüge
  125: "Be 125", 130: "Spatz", 150: "Adler", 160: "Fink", 161: "Fink", 162: "Fink", 101: "HGe 4/4 II",
  500: "ICN", 501: "Giruno", 502: "FV-Dosto", 503: "Astoro", 504: "RABe 504", 505: "RABe 505", 511: "KISS", 512: "KISS", 514: "DTZ", 515: "MUTZ",
  520: "GTW", 521: "FLIRT", 522: "FLIRT", 523: "FLIRT", 524: "FLIRT", 525: "NINA", 527: "FLIRT", 528: "MIKA", 531: "FLIRT Evo", 532: "FLIRT Evo", 533: "FLIRT Evo",
  535: "Lötschberger", 540: "RBe 540", 552: "Be 552", 556: "Be 556", 560: "Domino", 562: "Domino", 561: "NPZ", 565: "NPZ", 566: "NPZ", 567: "NPZ",
};
export const SERIES = { CH, D, A, I };
