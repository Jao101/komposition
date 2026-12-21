// Edge Function «timetable»: Abfahrtstafel aus OJP 2.0 (opentransportdata.swiss).
//   GET ?live=1&journey=<JourneyRef>&day=<JJJJ-MM-TT> → Live-Daten einer Fahrt (Halte mit Echtzeit, Gleis, Ausfälle, Störungen)
//   GET ?stop=<Bahnhofsnummer>&when=<ISO-Zeit, optional>&transport=<train|tram|bus|ship|cableway|all, optional>
// Antwort: { stationboard: [...] } im Format von transport.opendata.ch. Nur für Mitglieder (members, RLS).
// Der Schlüssel OTD_OJP_KEY (sonst OTD_API_KEY) liegt nur als Secret in Supabase, nie im Browser.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { requestXML, parseBoard, tripInfoXML, parseTrack, sliceTrackVia, sliceTrackPart, tripLiveXML, parseTripLive } from './ojp.js';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data, error } = await sb.from('members').select('email').limit(1);
  if (error || !data?.length) return json({ error: 'not_a_member' }, 403);
  const q = new URL(req.url).searchParams;
  if (q.get('live') === '1') {
    const journey = q.get('journey') ?? '', day = q.get('day') ?? '';
    if (!journey || journey.length > 200 || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: 'bad_request' }, 400);
    const k = Deno.env.get('OTD_OJP_KEY') ?? Deno.env.get('OTD_API_KEY');
    if (!k) return json({ error: 'OTD_OJP_KEY_missing' }, 500);
    let rl: Response;
    try { rl = await fetch('https://api.opentransportdata.swiss/ojp20', { method: 'POST', headers: { Authorization: 'Bearer ' + k, 'Content-Type': 'application/xml', Accept: 'application/xml' }, body: tripLiveXML(journey, day), signal: AbortSignal.timeout(8000) }); }
    catch { return json({ error: 'upstream_unreachable' }, 502); }
    if (!rl.ok) return json({ error: 'upstream', status: rl.status }, 502);
    const xml = await rl.text(), live = parseTripLive(xml);
    console.log('OJPLIVE', JSON.stringify({ halte: live?.calls.length ?? 0, echtzeit: live?.calls.filter((c) => c.arrEst || c.depEst).length ?? 0, ausfall: live?.cancelled ?? null, meldungen: live?.situations.length ?? 0, bytes: xml.length }));
    if (!live) return json({ error: 'no_calls' }, 502);
    return json(live);
  }
  if (q.get('track') === '1') {
    // Streckenverlauf einer Fahrt, zugeschnitten auf Ein- und Ausstieg: ?track=1&journey=..&day=YYYY-MM-DD&from=lat,lon&to=lat,lon
    const journey = q.get('journey') ?? '', day = q.get('day') ?? '';
    // pts=lat,lon|lat,lon|... (alle Halte der Fahrt in Reihenfolge); sonst nur from/to
    const raw = q.get('pts') || [q.get('from'), q.get('to')].join('|');
    const pts = raw.split('|').map((p) => p.split(',').map(Number));
    if (!journey || journey.length > 200 || !/^\d{4}-\d{2}-\d{2}$/.test(day) || pts.length < 2 || pts.length > 80 || pts.some((c) => c.length !== 2 || !c.every(Number.isFinite))) return json({ error: 'bad_request' }, 400);
    const key0 = Deno.env.get('OTD_OJP_KEY') ?? Deno.env.get('OTD_API_KEY');
    if (!key0) return json({ error: 'OTD_OJP_KEY_missing' }, 500);
    let rr: Response;
    try { rr = await fetch('https://api.opentransportdata.swiss/ojp20', { method: 'POST', headers: { Authorization: 'Bearer ' + key0, 'Content-Type': 'application/xml', Accept: 'application/xml' }, body: tripInfoXML(journey, day), signal: AbortSignal.timeout(8000) }); } catch { return json({ error: 'upstream_unreachable' }, 502); }
    if (!rr.ok) return json({ error: 'upstream', status: rr.status }, 502);
    const full = parseTrack(await rr.text());
    const line = sliceTrackVia(full, pts as [number, number][]) ?? sliceTrackPart(full, pts as [number, number][]); // Zug ins Ausland: SBB-Verlauf bis zur Grenze
    console.log('OJPTRACK', JSON.stringify({ punkte: full.length, zugeschnitten: line?.length ?? 0 }));
    if (!line) return json({ error: 'no_track' }, 502);
    return json({ line: line.map((c) => [+c[0].toFixed(5), +c[1].toFixed(5)]) });
  }
  const stop = q.get('stop') ?? '';
  const when = q.get('when') || new Date().toISOString();
  const transport = q.get('transport') || 'train';
  if (!/^\d{4,9}$/.test(stop) || Number.isNaN(Date.parse(when)) || !['train', 'tram', 'bus', 'ship', 'cableway', 'all'].includes(transport)) return json({ error: 'bad_request' }, 400);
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
  const board = parseBoard(await r.text(), transport === 'all' ? '' : transport); // all: alle Verkehrsmittel
  const unknown = [...new Set(board.filter((b: any) => !b.operator && b.operatorRef).map((b: any) => b.operatorRef + ' ' + b.name))];
  if (unknown.length) console.log('OJPOPS', JSON.stringify(unknown.slice(0, 20))); // unbekannte Betreiber-Nummern (zum Ergänzen der Liste)
  if (!board.length) return json({ error: 'empty_or_unparsed' }, 502); // lieber Fehler als falsch leer: die App nimmt dann den nächsten Dienst
  // Ohne Koordinaten gäbe es keine Linie auf der Karte: dann lieber den nächsten Dienst nehmen
  if (!board.some((b: any) => b.passList.some((p: any) => p.station.coordinate))) return json({ error: 'no_coordinates' }, 502);
  return json({ stationboard: board });
});
