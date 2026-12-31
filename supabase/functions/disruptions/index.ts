// Edge Function «disruptions»: Mitteilungen bei Störungen im öV Schweiz (SIRI-SX, ungeplant, opentransportdata.swiss).
// Wird alle 2 Minuten von pg_cron aufgerufen (Migration 20261220150000_disruptions_cron.sql). Ohne JWT aufrufbar, darum:
// - höchstens ein Lauf pro 110 s (Sperre über push_sent), sonst sofort fertig
// - meldet nur an Mitglieder mit Gerät und Einstellung «sx» (Standard: an), jede Störung pro Person nur einmal (push_sent)
// - höchstens 3 Mitteilungen pro Person und Lauf
// - zwischen 19 und 20 Uhr: geplante Störungen für morgen an oft gefahrenen Bahnhöfen (jede nur einmal, höchstens 2 pro Person)
// Die Störungsdatei ist öffentlich (kein Schlüssel). Secrets (setzt der Besitzer selbst): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { parseSx, SX_URL } from './sx.js';
import { pushPlan, pushText, eveningPlan, eveningText, zurichHour } from './plan.js';

const SXP_URL = 'https://raw.githubusercontent.com/Jao101/komposition/sx-data/sx-planned.json'; // geplante, stündlich von der GitHub Action «Geplante Störungen»

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
type Sub = { id: number; user_id: string; endpoint: string; p256dh: string; auth: string; prefs: Record<string, boolean> | null };

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const now = Date.now();
  if ((await db.from('push_sent').insert({ key: `sxrun:${Math.floor(now / 110_000)}` })).error) return json({ skip: 'busy' });
  const pub = Deno.env.get('VAPID_PUBLIC_KEY'), priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!pub || !priv) return json({ skip: 'not_configured' });
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'https://github.com/Jao101/komposition', pub, priv);
  if (Math.floor(now / 110_000) % 30 === 0) await db.from('push_sent').delete().like('key', 'sxrun:%').lt('sent_at', new Date(now - 864e5).toISOString()); // alte Sperren

  let list;
  try {
    const r = await fetch(SX_URL, { headers: { 'User-Agent': 'komposition (github.com/Jao101/komposition)' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return json({ skip: 'sx_' + r.status });
    list = parseSx(await r.text(), now);
  } catch (e) { console.log('SX_FAIL', String(e).slice(0, 120)); return json({ skip: 'sx_fail' }); }

  // Geräte mit Einstellung «sx»: nur deren laufende oder bald startende Fahrten holen, die oft gefahrenen Bahnhöfe (60 Tage) zählt die Datenbank
  const { data: subsRaw } = await db.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,prefs');
  const subs = ((subsRaw ?? []) as Sub[]).filter((s) => s.prefs?.sx !== false);
  const users = [...new Set(subs.map((s) => s.user_id))];
  if (!users.length) return json({ sx: list.length, users: 0 });
  const { data: trips } = await db.from('trips').select('id,user_id,from_station,to_station,stops,dep,arr,train,category,operator,details')
    .in('user_id', users).lte('dep', new Date(now + 60 * 6e4).toISOString()).gte('arr', new Date(now).toISOString()).limit(200);
  const { data: stops, error } = await db.rpc('frequent_stops', { users });
  if (error) console.log('STOPS_FAIL', error.message.slice(0, 120));
  const often = new Map<string, string[]>();
  for (const s of (stops ?? []) as { user_id: string; stop: string }[]) often.set(s.user_id, [...(often.get(s.user_id) ?? []), s.stop]);
  const plan = pushPlan(list, trips ?? [], now, { often });
  // Vorabend: geplante für morgen
  let evening: { user_id: string; sx: { id: string }; at: number }[] = [];
  if (zurichHour(now) === 19) {
    try {
      const r = await fetch(SXP_URL, { headers: { 'User-Agent': 'komposition (github.com/Jao101/komposition)' }, signal: AbortSignal.timeout(15000) });
      if (r.ok) evening = eveningPlan((await r.json()).list ?? [], [], now, { often });
    } catch (e) { console.log('SXP_FAIL', String(e).slice(0, 120)); }
  }
  let sent = 0;
  const per = new Map<string, number>();
  const send = async (user: string, key: string, msg: unknown) => {
    if ((per.get(user) ?? 0) >= 3) return;
    if ((await db.from('push_sent').insert({ key })).error) return; // schon gemeldet
    per.set(user, (per.get(user) ?? 0) + 1);
    await Promise.all(subs.filter((s) => s.user_id === user).map(async (s) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 1800, urgency: 'normal' }); sent++; }
      catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id);
        else console.log('PUSH_FAIL', code ?? String(e).slice(0, 120));
      }
    }));
  };
  for (const p of plan) await send(p.user_id, `sx:${p.user_id}:${p.sx.id}`, pushText(p));
  for (const p of evening) await send(p.user_id, `sxp:${p.user_id}:${p.sx.id}`, eveningText(p));
  console.log('SXPUSH', JSON.stringify({ stoerungen: list.length, personen: users.length, passend: plan.length, vorabend: evening.length, gesendet: sent }));
  return json({ sx: list.length, users: users.length, plan: plan.length, evening: evening.length, sent });
});
