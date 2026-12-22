// Edge Function «trains»: Verspätungen und Ausfälle aller Züge der Schweiz für die Karte «Züge» (GTFS-Realtime, opentransportdata.swiss).
//   GET            → { at, v, t: [...] } (siehe rt.js). Nur für Mitglieder (members, RLS).
//   GET ?check=1   → { configured }: Ist der Schlüssel gespeichert? (ohne Abfrage, ohne den Schlüssel zu zeigen)
// Der Schlüssel OTD_GTFSRT_KEY liegt nur als Secret in Supabase. Erlaubt sind wenige Abfragen pro Minute: Die Antwort gilt 40 s für alle.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { parseRt } from './rt.js';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UA = 'komposition (github.com/Jao101/komposition)';
const ROUTES = 'https://raw.githubusercontent.com/Jao101/komposition/trains-data/routes.json';

let routes: Set<string> | null = null, routesAt = 0, body = '', bodyAt = 0, running: Promise<string> | null = null;
async function load(key: string): Promise<string> {
  if (!routes || Date.now() - routesAt > 6 * 36e5) {
    const r = await fetch(ROUTES, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (r?.ok) { routes = new Set(await r.json()); routesAt = Date.now(); } else if (!routes) throw new Error('routes');
  }
  const t0 = Date.now();
  const r = await fetch('https://api.opentransportdata.swiss/la/gtfs-rt', { headers: { Authorization: 'Bearer ' + key, 'User-Agent': UA, Accept: 'application/octet-stream' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('upstream ' + r.status);
  const buf = new Uint8Array(await r.arrayBuffer()), t1 = Date.now(), d = parseRt(buf, routes);
  console.log('TRAINS', JSON.stringify({ bytes: buf.length, laden: t1 - t0, lesen: Date.now() - t1, zuege: d.t.length, ohneKennung: d.t.filter((x) => !x[2]).length, ausfall: d.t.filter((x) => x[3]).length, version: d.v }));
  body = JSON.stringify(d); bodyAt = Date.now();
  return body;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const key = Deno.env.get('OTD_GTFSRT_KEY');
  if (new URL(req.url).searchParams.get('check') === '1') return json({ configured: !!key });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data, error } = await sb.from('members').select('email').limit(1);
  if (error || !data?.length) return json({ error: 'not_a_member' }, 403);
  if (!key) return json({ error: 'OTD_GTFSRT_KEY_missing' }, 503);
  if (body && Date.now() - bodyAt < 40_000) return json(body);
  try { return json(await (running ||= load(key).finally(() => { running = null; }))); }
  catch (e) {
    console.log('TRAINS_FAIL', String(e).slice(0, 120));
    return body && Date.now() - bodyAt < 300_000 ? json(body) : json({ error: 'upstream' }, 502); // lieber etwas alt als nichts
  }
});
