// Edge Function «timetable»: Abfahrtstafel aus OJP 2.0 (opentransportdata.swiss).
//   GET ?stop=<Bahnhofsnummer>&when=<ISO-Zeit, optional>&transport=<train|tram|bus|ship|cableway, optional>
// Antwort: { stationboard: [...] } im Format von transport.opendata.ch. Nur für Mitglieder (members, RLS).
// Der Schlüssel OTD_OJP_KEY (sonst OTD_API_KEY) liegt nur als Secret in Supabase, nie im Browser.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { requestXML, parseBoard, debugPlaces } from './ojp.js';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data, error } = await sb.from('members').select('email').limit(1);
  if (error || !data?.length) return json({ error: 'not_a_member' }, 403);
  const q = new URL(req.url).searchParams;
  const stop = q.get('stop') ?? '';
  const when = q.get('when') || new Date().toISOString();
  const transport = q.get('transport') || 'train';
  if (!/^\d{4,9}$/.test(stop) || Number.isNaN(Date.parse(when)) || !['train', 'tram', 'bus', 'ship', 'cableway'].includes(transport)) return json({ error: 'bad_request' }, 400);
  const key = Deno.env.get('OTD_OJP_KEY') ?? Deno.env.get('OTD_API_KEY');
  if (!key) return json({ error: 'OTD_OJP_KEY_missing' }, 500);
  let r: Response;
  try {
    r = await fetch('https://api.opentransportdata.swiss/ojp20', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/xml', Accept: 'application/xml' },
      body: requestXML(stop, new Date(when).toISOString()),
      signal: AbortSignal.timeout(8000),
    });
  } catch { return json({ error: 'upstream_unreachable' }, 502); }
  if (!r.ok) return json({ error: 'upstream', status: r.status }, 502);
  const xml = await r.text();
  const board = parseBoard(xml, transport);
  console.log('OJPDBG', JSON.stringify({ stop, places: debugPlaces(xml), first: board[0]?.passList.map((p: any) => [p.station.name, p.station.coordinate?.x, p.station.coordinate?.y]) }));
  if (!board.length) return json({ error: 'empty_or_unparsed' }, 502); // lieber Fehler als falsch leer: die App nimmt dann den nächsten Dienst
  // Ohne Koordinaten gäbe es keine Linie auf der Karte: dann lieber den nächsten Dienst nehmen
  if (!board.some((b: any) => b.passList.some((p: any) => p.station.coordinate))) return json({ error: 'no_coordinates' }, 502);
  return json({ stationboard: board });
});
