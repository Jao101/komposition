// Edge Function «live-push»: Mitteilungen während der eigenen Fahrt (Schweiz, OJP-Echtzeit).
// Wird jede Minute von pg_cron aufgerufen (Migration 20261219180000_live_push.sql). Ohne JWT aufrufbar, darum:
// - tut nur etwas, wenn seit dem letzten Lauf 50 s vergangen sind (Sperre über push_sent), sonst sofort fertig
// - meldet nur an die Besitzer laufender Fahrten mit Gerät und Einstellung «live» (Standard: an)
// - jede Meldung nur einmal pro Änderung (Zustand in live_watch)
// Meldungen: Zug fällt aus, Halt fällt aus, Gleisänderung (Ein-/Ausstieg), Verspätung am Ziel ±3 Min., «gleich da» (3 Min. vorher).
// Secrets (setzt der Besitzer selbst): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, OTD_OJP_KEY (oder OTD_API_KEY).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { tripLiveXML, parseTripLive } from './ojp.js';
import { liveEvents } from './watch.js';

const MIN = 60_000;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
type Sub = { id: number; user_id: string; endpoint: string; p256dh: string; auth: string; prefs: Record<string, boolean> | null };

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const now = Date.now();
  // Sperre: höchstens ein Lauf pro 50 s, egal wer aufruft
  if ((await db.from('push_sent').insert({ key: `liverun:${Math.floor(now / 50_000)}` })).error) return json({ skip: 'busy' });
  const pub = Deno.env.get('VAPID_PUBLIC_KEY'), priv = Deno.env.get('VAPID_PRIVATE_KEY'), key = Deno.env.get('OTD_OJP_KEY') ?? Deno.env.get('OTD_API_KEY');
  if (!pub || !priv || !key) return json({ skip: 'not_configured' });
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'https://github.com/Jao101/komposition', pub, priv);
  if (Math.floor(now / 50_000) % 60 === 0) await db.from('push_sent').delete().like('key', 'liverun:%').lt('sent_at', new Date(now - 864e5).toISOString()); // alte Sperren aufräumen

  // Laufende Fahrten (30 Min. vor Abfahrt bis 60 Min. nach geplanter Ankunft) mit OJP-Fahrt
  const { data: trips } = await db.from('trips').select('id,user_id,from_station,to_station,stops,dep,arr,train,details')
    .lte('dep', new Date(now + 30 * MIN).toISOString()).gte('arr', new Date(now - 60 * MIN).toISOString())
    .not('details->ojp->>j', 'is', null).limit(60);
  if (!trips?.length) return json({ trips: 0 });
  const { data: subsRaw } = await db.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,prefs').in('user_id', [...new Set(trips.map((t) => t.user_id))]);
  const subs = ((subsRaw ?? []) as Sub[]).filter((s) => s.prefs?.live !== false);
  const { data: watch } = await db.from('live_watch').select('trip_id,state').in('trip_id', trips.map((t) => t.id));
  const prevOf = new Map((watch ?? []).map((w: { trip_id: number; state: Record<string, unknown> }) => [w.trip_id, w.state]));
  let checked = 0, sent = 0;
  for (const t of trips.slice(0, 25)) {
    const mine = subs.filter((s) => s.user_id === t.user_id), prev = prevOf.get(t.id) as { done?: boolean } | undefined;
    if (!mine.length || prev?.done) continue;
    const oj = t.details?.ojp;
    if (!oj?.j || !oj?.d) continue;
    let live = null;
    try {
      const r = await fetch('https://api.opentransportdata.swiss/ojp20', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/xml', Accept: 'application/xml' }, body: tripLiveXML(oj.j, oj.d), signal: AbortSignal.timeout(8000) });
      if (r.ok) live = parseTripLive(await r.text());
    } catch { /* nächstes Mal */ }
    if (!live) continue;
    checked++;
    const { state, msgs } = liveEvents(t, live, prev ?? null, now);
    await db.from('live_watch').upsert({ trip_id: t.id, state, updated_at: new Date().toISOString() });
    for (const m of msgs) {
      await Promise.all(mine.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: m.title, body: m.body, url: `./#/live/${t.id}`, tag: `live-${t.id}-${m.kind}` }), { TTL: 600, urgency: 'high' });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id);
          else console.log('PUSH_FAIL', code ?? String(e).slice(0, 120));
        }
      }));
    }
  }
  console.log('LIVEPUSH', JSON.stringify({ fahrten: trips.length, geprueft: checked, gesendet: sent }));
  return json({ trips: trips.length, checked, sent });
});
