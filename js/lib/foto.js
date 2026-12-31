// Fotos der Baureihen im Sammelalbum: img/fz/<Schlüssel>.webp, Angaben in fotodata.js (gebaut mit scripts/fotos.py). Von Wikimedia Commons und Flickr (dann steht statt des Dateinamens die Adresse), freie Lizenzen.
import { FOTOS } from "./fotodata.js";

// «CC BY-SA 3.0 de» -> Adresse des Lizenztexts
const licUrl = (l) => {
  if (/^CC0/.test(l)) return "https://creativecommons.org/publicdomain/zero/1.0/";
  const m = /^CC (BY(?:-SA)?) ([\d.]+)(?: (\w+))?$/.exec(l);
  return m ? `https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]}/${m[3] ? m[3] + "/" : ""}` : "";
};
/** { src, by: "Foto: …", lic, licUrl, url: Seite des Originals } oder null (dann bleibt die Zeichnung) */
export function fotoOf(key) {
  const f = FOTOS[key]; if (!f) return null;
  const [by, lic, file, v] = f;
  return { src: `img/fz/${key}.webp?v=${v}`, by: `Foto: ${by}`, lic: lic === "Public domain" ? "gemeinfrei" : lic, licUrl: licUrl(lic), url: file.startsWith("https://") ? file : "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(file.replace(/ /g, "_")) };
}
