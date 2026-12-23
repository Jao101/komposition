// Edge Function «fz-probe» (befristete Messung): fragt fällige Züge aus der Tabelle fz_probe beim Train Formation Service ab
// und speichert nur Status und Fahrzeugnummern. Aufruf jede Minute durch pg_cron. Nimmt keine Eingaben an, gibt nur eine Anzahl zurück;
// höchstens 20 Abfragen pro Minute, auch bei fremden Aufrufen (Limit des Dienstes: 50 pro Minute, der Check-in braucht ihn auch).
import { createClient } from 'jsr:@supabase/supabase-js@2';
const MAX = 20;
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

/** Triebfahrzeuge und Anzahl Wagen, gleiche Regeln wie extractUnits in js/lib/types.js (Schweizer Nummern). */
function unitsOf(text: string) {
  const grab = (re: RegExp) => [...text.matchAll(re)].map((m) => m[1].replace(/\D/g, '')).filter((d) => d.length === 12);
  const nr = (d: string) => `${d.slice(5, 8)} ${d.slice(8, 11)}`, unit = (d: string) => d[0] === '9';
  const parents = grab(/"[A-Za-z]*parent[A-Za-z]*evn[A-Za-z]*"\s*:\s*"?([^",}]+)/gi), plain = grab(/"(?:evn|vehicleNumber)"\s*:\s*"?([^",}]+)/gi);
  const pu = parents.filter(unit), all = pu.length ? pu : [...plain, ...parents].filter(unit);
  return { units: [...new Set(all.map(nr))], coaches: new Set(plain.filter((d) => !unit(d))).size };
}

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!), key = Deno.env.get('OTD_API_KEY');
  if (!key) return out({ error: 'OTD_API_KEY_missing' }, 500);
  const now = new Date().toISOString();
  const { count } = await db.from('fz_probe').select('id', { count: 'exact', head: true }).gt('claimed_at', new Date(Date.now() - 55e3).toISOString());
  const room = MAX - (count ?? MAX);
  if (room <= 0) return out({ n: 0 });
  const { data: due } = await db.from('fz_probe').select('id').is('claimed_at', null).lte('due_at', now).order('due_at').order('id').limit(room);
  if (!due?.length) return out({ n: 0 });
  const { data: rows } = await db.from('fz_probe').update({ claimed_at: now }).in('id', due.map((r) => r.id)).is('claimed_at', null).select('id, evu, date, train');
  const Q = [...(rows ?? [])];
  const work = async () => {
    for (let r = Q.shift(); r; r = Q.shift()) {
      let set: Record<string, unknown> = { status: 0 };
      try {
        const q = new URLSearchParams({ evu: r.evu, operationDate: r.date, trainNumber: r.train });
        const x = await fetch('https://api.opentransportdata.swiss/formation/v2/formations_full?' + q, { headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
        const text = await x.text();
        set = x.ok ? { status: x.status, ...unitsOf(text) } : { status: x.status };
      } catch { /* nicht erreichbar */ }
      await db.from('fz_probe').update(set).eq('id', r.id);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return out({ n: rows?.length ?? 0 });
});
