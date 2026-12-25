// «Fahrten übernehmen» und «Zu Träwelling senden»: Ablauf und Texte aus js/umzugseite.js, hier als Daten zum Zeichnen.
import { emit } from "../../../js/store.js";
import { num } from "../../../js/lib/format.js";
import { FIELDS } from "../../../js/lib/csv.js";
import { toast } from "../../../js/ui.js";
import { trwlAccount } from "../../../js/traewelling.js";
import { mv, SOURCES, onMove, setMove, openMove, readTrwl, readViaduct, previewInfo, saveMove, clashInfo, readCsv, importCsv, ps, onPush, openPush, resetPush, stopPush, checkPush, sendPush, pushPreview, pushResult } from "../../../js/umzugseite.js";

onMove(() => emit()); onPush(() => emit());
const kpi = (L) => L.map(([v, l]) => ({ v, u: "", l })), none = { name: "", text: "", busy: "", via: false, ok: false, rows: [], M: {} };
let csv = none;
export function movePage() {
  const p = mv.phase === "preview" ? previewInfo() : null;
  return { src: mv.src, sources: Object.entries(SOURCES).map(([k, t]) => ({ k, t })), phase: mv.phase, err: mv.err, me: trwlAccount()?.user || "", user: mv.user, year: new Date().getFullYear(),
    load: mv.src === "trwl" ? `Hole Fahrten von @${mv.user} … ${mv.n}` : `Suche Bahnhöfe … ${mv.n} / ${mv.of}`, save: `Speichere … ${mv.done} / ${mv.fresh.length}`, done: `${num(mv.done)} Fahrten von ${SOURCES[mv.src]} übernommen.`,
    preview: p && (p.none ? p : { ...p, kpis: kpi(p.kpis), list: p.list.map(([t, m]) => ({ t, m })) }), clash: mv.phase === "done" ? clashInfo() : null,
    csv: { name: csv.name, text: csv.text, busy: csv.busy, via: csv.via, n: csv.ok ? `${csv.rows.length - 1} Zeilen gefunden. Prüfe die Spalten.` : "", cols: csv.ok ? csv.rows[0] : [], fields: csv.ok ? FIELDS.map(([k, t]) => ({ k, t, v: csv.M[k] })) : [] } };
}
export function pushPage() {
  const p = ps.phase === "preview" ? pushPreview() : null, r = ps.phase === "run" || ps.phase === "done" ? pushResult() : null;
  return { linked: !!trwlAccount(), phase: ps.phase, n: ps.n || 0, preview: p, result: r && { ...r, kpis: kpi(r.kpis) } };
}
export const moveActions = {
  async mvOpen({ src }) { openMove(src); if (!csv.busy) csv = none; emit(); return {}; },
  async mvSrc({ src }) { setMove({ src, err: "" }); return {}; },
  async mvRead({ user }) { await readTrwl(user); return {}; },
  async mvFile({ text }) { await readViaduct(text); return {}; },
  async mvCheck({ on }) { if (mv.src === "trwl") mv.keepVis = on; else mv.pub = on; emit(); return {}; },
  async mvAgain() { setMove({ phase: "start", err: "" }); return {}; },
  async mvLeave() { setMove({ phase: "start", fresh: [] }); return {}; }, // fertig: das nächste Mal wieder von vorn
  async mvGo() { const err = await saveMove(); if (err) toast(err); return {}; },
  async csvFile({ name, text }) { const r = readCsv(text); csv = { ...none, name, via: r.kind === "via", ok: r.kind === "ok", rows: r.rows, M: { ...r.guess }, text: r.kind === "empty" ? "In der Datei stehen keine Fahrten." : "" }; emit(); return {}; },
  async csvCol({ k, v }) { csv.M[k] = v; emit(); return {}; },
  async csvGo() {
    if (csv.busy) return {}; const me = csv; me.busy = "Einen Moment …"; emit();
    const r = await importCsv(me.rows, me.M, (i, n) => { me.busy = `Lese ${i} / ${n} …`; emit(); }).catch((e) => ({ err: e.message })); me.busy = "";
    if (r.need || r.err) toast(r.need || r.err); else csv = { ...none, text: r.text }; emit(); return {};
  },
  async psOpen() { openPush(); emit(); return {}; },
  async psCheck() { await checkPush(); return {}; },
  async psBack() { resetPush(); return {}; },
  async psStop() { stopPush(); return {}; },
  async psGo() { await sendPush(); return {}; },
};
