// Edge Function «disruptions»: Mitteilungen bei Störungen im öV Schweiz (SIRI-SX, ungeplant, opentransportdata.swiss).
// Wird alle 2 Minuten von pg_cron aufgerufen (Migration 20261220150000_disruptions_cron.sql). Ohne JWT aufrufbar, darum:
// - höchstens ein Lauf pro 110 s (Sperre über push_sent), sonst sofort fertig
// - meldet nur an Mitglieder mit Gerät und Einstellung «sx» (Standard: an), jede Störung pro Person nur einmal (push_sent)
// - höchstens 3 Mitteilungen pro Person und Lauf
// Die Störungsdatei ist öffentlich (kein Schlüssel). Secrets (setzt der Besitzer selbst): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { parseSx, SX_URL } from './sx.js';
import { pushPlan, pushText } from './plan.js';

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

  // Geräte mit Einstellung «sx»; nur deren Fahrten (60 Tage) ansehen
  const { data: subsRaw } = await db.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,prefs');
  const subs = ((subsRaw ?? []) as Sub[]).filter((s) => s.prefs?.sx !== false);
  const users = [...new Set(subs.map((s) => s.user_id))];
  if (!users.length || !list.length) return json({ sx: list.length, users: users.length });
  const { data: trips } = await db.from('trips').select('id,user_id,from_station,to_station,stops,dep,arr,train,category,operator,details')
    .in('user_id', users).gte('traveled_on', new Date(now - 60 * 864e5).toISOString().slice(0, 10)).limit(5000);
  const plan = pushPlan(list, trips ?? [], now);
  let sent = 0;
  const per = new Map<string, number>();
  for (const p of plan) {
    if ((per.get(p.user_id) ?? 0) >= 3) continue;
    if ((await db.from('push_sent').insert({ key: `sx:${p.user_id}:${p.sx.id}` })).error) continue; // schon gemeldet
    per.set(p.user_id, (per.get(p.user_id) ?? 0) + 1);
    const msg = pushText(p);
    await Promise.all(subs.filter((s) => s.user_id === p.user_id).map(async (s) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 1800, urgency: 'normal' }); sent++; }
      catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id);
        else console.log('PUSH_FAIL', code ?? String(e).slice(0, 120));
      }
    }));
  }
  console.log('SXPUSH', JSON.stringify({ stoerungen: list.length, personen: users.length, passend: plan.length, gesendet: sent }));
  return json({ sx: list.length, users: users.length, plan: plan.length, sent });
});
