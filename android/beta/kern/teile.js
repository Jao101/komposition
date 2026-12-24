// Bausteine, die mehrere Seiten brauchen
import { hue, initials } from "../../../js/lib/format.js";
import { lineClass, lineText } from "../../../js/ui.js";
export const badge = (t) => ({ t: lineText(t), k: lineClass(t) });
export const av = (name, uid = "") => ({ i: initials(name), h: hue(name), u: uid });
/** Textstück: s = Stil (b fett, m grau, bad, ok) */
export const tx = (t, s = "") => ({ t: String(t), s });
