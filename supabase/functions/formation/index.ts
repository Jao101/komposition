// Edge Function «formation»: Zugformation aus dem Train Formation Service v2 (opentransportdata.swiss).
//   GET ?evu=<SBBP|BLSP|…>&date=YYYY-MM-DD&train=<Zugnummer>
// Nur für Mitglieder. Der Schlüssel OTD_API_KEY liegt nur als Secret in Supabase.
// Neu gegenüber v3: protokolliert bei Fehlern Status und Anfang der Antwort (ohne Schlüssel), damit wir sehen,
// warum andere Bahnen als die SBB nichts liefern. SZU ergänzt (laut Doku ein gültiger EVU-Code).
import { createClient } from 'jsr:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const EVU = ['BLSP', 'SBBP', 'MBC', 'OeBB', 'RhB', 'SOB', 'SZU', 'THURBO', 'TPF', 'TRN', 'VDBB', 'ZB'];
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data, error } = await sb.from('members').select('email').limit(1);
  if (error || !data?.length) return json({ error: 'not_a_member' }, 403);
  const u = new URL(req.url);
  const evu = u.searchParams.get('evu') ?? 'SBBP';
  const date = u.searchParams.get('date') ?? '';
  const train = u.searchParams.get('train') ?? '';
  if (!EVU.includes(evu) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,6}$/.test(train)) return json({ error: 'bad_request' }, 400);
  const key = Deno.env.get('OTD_API_KEY');
  if (!key) return json({ error: 'OTD_API_KEY_missing' }, 500);
  const q = new URLSearchParams({ evu, operationDate: date, trainNumber: train });
  let r: Response;
  try { r = await fetch('https://api.opentransportdata.swiss/formation/v2/formations_full?' + q, { headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }); }
  catch { return json({ error: 'upstream_unreachable' }, 502); }
  if (!r.ok) {
    const body = (await r.text()).slice(0, 300);
    console.log('FORMATION', JSON.stringify({ evu, date, train, status: r.status, body }));
    return json({ error: 'upstream', status: r.status, detail: body }, 502);
  }
  return json(await r.json());
});
