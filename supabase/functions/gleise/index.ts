// Edge Function «gleise»: Gleis, Gleiswechsel und Verspätungsgrund an einem Bahnhof in Deutschland (Deutsche Bahn, DB API Marketplace, Timetables).
//   GET ?p=<lat>,<lon>&at=<ISO>&h=1|2  → { rows: [...] } (siehe tt.js, rowsOf) für die Stunde von at und die folgende (h=2). Kein deutscher Bahnhof: rows leer.
//   GET ?check=1                       → { configured, status, trains, sample }: Sind die Schlüssel gespeichert, und liefert die Bahn Köln Hbf? (zeigt keine Schlüssel)
// Nur für Mitglieder (members, RLS). Fahrplan, Halte und Verspätung kommen weiterhin von Transitous.
// Secrets (setzt der Besitzer selbst): DB_CLIENT_ID, DB_API_KEY. Erlaubt sind 60 Abfragen pro Minute, darum gemeinsamer Speicher und eigene Grenze.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { parseTt, rowsOf, evasAt, berlinHour } from './tt.js';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const API = 'https://apis.deutschebahn.com/db-api-marketplace/apis/timetables/v1/', UA = 'komposition (github.com/Jao101/komposition)';
type Tt = ReturnType<typeof parseTt>;

let list: Promise<number[][]> | null = null;
const stations = () => list ??= fetch('https://jao101.github.io/komposition/data/bahnde.json', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
  .then((r) => { if (!r.ok) throw new Error('bahnde ' + r.status); return r.json(); }).catch((e) => { list = null; throw e; });

const cache = new Map<string, { until: number; p: Promise<Tt> }>();
let asked: number[] = [];
function load(path: string, ttl: number, id: string, key: string): Promise<Tt> {
  const now = Date.now(), c = cache.get(path);
  if (c && c.until > now) return c.p;
  asked = asked.filter((t) => now - t < 60_000);
  if (asked.length >= 50) return c ? c.p : Promise.reject(new Error('limit'));
  asked.push(now);
  if (cache.size > 300) for (const [k, v] of cache) if (v.until < now) cache.delete(k);
  const p = fetch(API + path, { headers: { 'DB-Client-Id': id, 'DB-Api-Key': key, Accept: 'application/xml', 'User-Agent': UA }, signal: AbortSignal.timeout(9000) })
    .then(async (r) => { if (r.status === 404) return new Map() as Tt; if (!r.ok) throw new Error('bahn ' + r.status); return parseTt(await r.text()); })
    .catch((e) => { cache.delete(path); throw e; });
  cache.set(path, { until: now + ttl, p });
  return p;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const q = new URL(req.url).searchParams, id = Deno.env.get('DB_CLIENT_ID'), key = Deno.env.get('DB_API_KEY');
  if (q.get('check') === '1') {
    if (!id || !key) return json({ configured: false });
    try {
      const [d, hh] = berlinHour(Date.now()), rows = rowsOf([await load(`plan/8000207/${d}/${hh}`, 3 * 36e5, id, key)], await load('fchg/8000207', 50_000, id, key));
      return json({ configured: true, status: 'ok', trains: rows.length, sample: rows.filter((r) => r.b?.cp || r.b?.w || r.a?.w).slice(0, 4).concat(rows.slice(0, 2)) });
    } catch (e) { return json({ configured: true, status: String(e).slice(0, 80) }); }
  }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data, error } = await sb.from('members').select('email').limit(1);
  if (error || !data?.length) return json({ error: 'not_a_member' }, 403);
  const p = /^(\d{2}\.\d{1,6}),(\d{1,2}\.\d{1,6})$/.exec(q.get('p') ?? ''), at = Date.parse(q.get('at') ?? ''), now = Date.now();
  if (!p || !Number.isFinite(at)) return json({ error: 'p und at nötig' }, 400);
  if (!id || !key) return json({ rows: [], off: true }); // noch keine Schlüssel: die App fragt eine Weile nicht mehr
  if (at < now - 12 * 36e5 || at > now + 20 * 36e5) return json({ rows: [] }); // die Bahn kennt nur etwa den laufenden Tag
  try {
    const evas = evasAt(await stations(), +p[1], +p[2]), hours = q.get('h') === '2' ? [0, 1] : [0];
    const per = await Promise.all(evas.map(async (eva) => {
      const [plans, chg] = await Promise.all([
        Promise.allSettled(hours.map((h) => { const [d, hh] = berlinHour(at + h * 36e5); return load(`plan/${eva}/${d}/${hh}`, 3 * 36e5, id, key); })),
        load(`fchg/${eva}`, 50_000, id, key).catch(() => null),
      ]);
      const ok = plans.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
      if (!ok.length && plans[0]?.status === 'rejected') throw plans[0].reason;
      return rowsOf(ok, chg);
    }).map((x) => x.then((v) => ({ v }), (e) => ({ e }))));
    const good = per.flatMap((x) => ('v' in x ? [x.v] : []));
    if (per.length && !good.length) throw (per[0] as { e: unknown }).e;
    return json({ rows: good.flat() });
  } catch (e) {
    console.log('GLEISE_FAIL', String(e).slice(0, 120));
    return json({ error: 'upstream' }, 502);
  }
});
