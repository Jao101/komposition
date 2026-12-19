// Edge Function «route»: berechnet die Linie einer Fahrt je nach Verkehrsmittel.
//   mode=rail (Standard): Schienen (Zug, Tram, Metro) über BRouter, Profil rail
//   mode=road: Strassen (Bus) über BRouter, Profil car-fast
//   mode=ship: Fährlinien aus OpenStreetMap (Overpass), sonst gerade zwischen den Anlegestellen
// Antwort: { km, line: [[lat, lon], …], src }. Nur für Mitglieder (members, RLS).
//   recompute=1 (&id=..): Linien mit alter Streckenversion auf dem Server neu berechnen (ohne Anmeldung; macht nur Arbeit, wenn nötig)
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { ferryRoute, lengthKm } from './ferry.js';
import { pickSegment, join } from './segments.js';
import { tripInfoXML, parseTrack, sliceTrackVia, sliceTrackPart } from './ojp.js';
import { computeLine, saveFields, needsRoute, ROUTE_VERSION } from './lib/linecalc.js';
import { infoOf } from './lib/modes.js';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const PROFILE: Record<string, string> = { rail: 'rail', road: 'car-fast' };

// Jedes Teilstück einzeln bei BRouter routen; bei Ablehnung (429) oder Fehler bis zu 3 Versuche mit Pause. Jeder Versuch wird protokolliert.
async function segRoute(pts: number[][], mode: string) {
  const one = async (a: number[], b: number[], i: number) => {
    const ll = [a, b].map(([lat, lon]) => lon.toFixed(6) + ',' + lat.toFixed(6)).join('|');
    let routed: any = null, status: any = 0;
    for (let k = 0; k < 3 && !routed; k++) {
      if (k) await new Promise((res) => setTimeout(res, 800 * k * k));
      const t0 = Date.now();
      const r = await fetch(`https://brouter.de/brouter?profile=${PROFILE[mode]}&alternativeidx=0&format=geojson&lonlats=` + encodeURIComponent(ll), { headers: { 'User-Agent': 'komposition-route' }, signal: AbortSignal.timeout(25000) }).catch((e) => ({ ok: false, status: String(e?.name ?? 'error') } as any));
      status = r.status;
      const f = r.ok ? (await r.json().catch(() => null))?.features?.[0] : null;
      if (f?.geometry?.coordinates?.length) routed = { km: Number(f.properties['track-length']) / 1000, line: f.geometry.coordinates.map((c: number[]) => [+c[1].toFixed(5), +c[0].toFixed(5)]) };
      console.log('ROUTESEG', JSON.stringify({ i, versuch: k + 1, status, ms: Date.now() - t0, ok: !!routed }));
    }
    return pickSegment(a as [number, number], b as [number, number], routed);
  };
  const parts: any[] = new Array(pts.length - 1);
  let next = 0;
  // höchstens 2 gleichzeitig, damit brouter.de nicht bremst
  await Promise.all(Array.from({ length: 2 }, async () => { while (next < parts.length) { const i = next++; parts[i] = await one(pts[i], pts[i + 1], i); } }));
  const j = join(parts);
  return { km: j.km, line: j.line.map((c: number[]) => [+c[0].toFixed(5), +c[1].toFixed(5)]), straight: j.straight, failed: j.failed };
}

// SBB-Verlauf (OJP TripInfo) einer Fahrt, zugeschnitten auf die Halte
async function ojpTrack(journey: string, day: string, stops: number[][]) {
  const key = Deno.env.get('OTD_OJP_KEY') ?? Deno.env.get('OTD_API_KEY');
  if (!key) return null;
  const r = await fetch('https://api.opentransportdata.swiss/ojp20', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/xml', Accept: 'application/xml' }, body: tripInfoXML(journey, day), signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!r?.ok) return null;
  const full = parseTrack(await r.text()), line = sliceTrackVia(full, stops as [number, number][]) ?? sliceTrackPart(full, stops as [number, number][]);
  return line ? { line: line.map((c: number[]) => [+c[0].toFixed(5), +c[1].toFixed(5)]) } : null;
}

// recompute=1: Linien aller Fahrten mit alter Streckenversion auf dem Server neu berechnen und speichern (gleiche Regeln wie die App,
// lib/ ist eine Kopie von js/lib/). Macht nur Arbeit, wenn Fahrten eine neue Linie brauchen; höchstens 6 Fahrten pro Aufruf.
async function recompute(onlyId: number | null) {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: trips, error } = await db.from('trips').select('*');
  if (error || !trips) return { error: 'db' };
  const todo = trips.filter((t: any) => needsRoute(t) && infoOf(t).route && (onlyId == null || t.id === onlyId)).slice(0, 6);
  // Schiff: auf dem Server gerade zwischen den Anlegestellen (Fährlinien kommen von Overpass, das hier nicht immer antwortet)
  const io = { route: async (cs: number[][], kind: string) => (kind in PROFILE ? segRoute(cs, kind) : { km: lengthKm(cs as [number, number][]), line: cs, failed: 0 }), track: ojpTrack };
  const done = [];
  for (const t of todo) {
    const r = await computeLine(t, trips, io);
    if (!r) { done.push({ id: t.id, ok: false }); continue; }
    const f = saveFields(t, r);
    const { error: e } = await db.from('trips').update(f).eq('id', t.id);
    done.push({ id: t.id, ok: !e, final: r.final, km: r.km, punkte: r.line.length });
  }
  const rest = trips.filter((t: any) => needsRoute(t) && infoOf(t).route).length - done.filter((d) => d.ok && d.final).length;
  console.log('RECOMPUTE', JSON.stringify({ version: ROUTE_VERSION, done, rest }));
  return { version: ROUTE_VERSION, done, rest };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const q0 = new URL(req.url).searchParams;
  if (q0.get('recompute') === '1') { const id = Number(q0.get('id')); return json(await recompute(Number.isInteger(id) && id > 0 ? id : null)); }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data, error } = await sb.from('members').select('email').limit(1);
  if (error || !data?.length) return json({ error: 'not_a_member' }, 403);
  const q = new URL(req.url).searchParams;
  const mode = q.get('mode') ?? 'rail';
  const raw = q.get('points') ?? '';
  const pts = raw.split('|').map((p) => p.split(',').map(Number));
  if (!(mode in PROFILE) && mode !== 'ship') return json({ error: 'bad_mode' }, 400);
  if (pts.length < 2 || pts.length > 60 || !pts.every((p) => p.length === 2 && p.every(Number.isFinite))) return json({ error: 'bad_request' }, 400);

  if (mode === 'ship') {
    const lats = pts.map((p) => p[0]), lons = pts.map((p) => p[1]);
    const pad = 0.04, bbox = [Math.min(...lats) - pad, Math.min(...lons) - pad, Math.max(...lats) + pad, Math.max(...lons) + pad];
    if (bbox[2] - bbox[0] < 3 && bbox[3] - bbox[1] < 3) {
      const ql = `[out:json][timeout:25];way["route"="ferry"](${bbox.map((x) => x.toFixed(4)).join(',')});(._;>;);out skel qt;`;
      const r = await fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(ql), { headers: { 'User-Agent': 'komposition-route' }, signal: AbortSignal.timeout(25000) }).catch(() => null);
      const j = r && r.ok ? await r.json().catch(() => null) : null;
      const f = j ? ferryRoute(j.elements, pts as [number, number][]) : null;
      if (f) return json({ km: f.km, line: f.line.map((c) => [+c[0].toFixed(5), +c[1].toFixed(5)]), src: 'ferry' });
    }
    return json({ km: Math.round(lengthKm(pts as [number, number][])), line: pts, src: 'straight' });
  }

  // seg=1: jedes Teilstück einzeln routen; Umwege (Tunnel nicht gefunden) werden zur Luftlinie
  if (q.get('seg') === '1' && pts.length <= 40) {
    const j = await segRoute(pts, mode);
    return json({ km: Math.round(j.km), line: j.line, src: 'brouter-seg', straight: j.straight, failed: j.failed });
  }

  const lonlats = pts.map(([lat, lon]) => lon.toFixed(6) + ',' + lat.toFixed(6)).join('|');
  const r = await fetch(`https://brouter.de/brouter?profile=${PROFILE[mode]}&alternativeidx=0&format=geojson&lonlats=` + encodeURIComponent(lonlats), { signal: AbortSignal.timeout(25000) }).catch(() => null);
  if (!r || !r.ok) return json({ error: 'upstream' }, 502);
  const g = await r.json().catch(() => null);
  const f = g?.features?.[0];
  if (!f?.geometry?.coordinates?.length) return json({ error: 'no_route' }, 502);
  const line = f.geometry.coordinates.map((c: number[]) => [+c[1].toFixed(5), +c[0].toFixed(5)]);
  return json({ km: Math.round(Number(f.properties['track-length']) / 1000), line, src: 'brouter' });
});
