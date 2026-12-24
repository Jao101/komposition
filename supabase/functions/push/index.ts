// Mitteilungen (Web Push) verschicken. Nur für Mitglieder.
//   GET ?key=1                → { key }: öffentlicher VAPID-Schlüssel für die Anmeldung im Browser
//   GET ?event=test           → Testmitteilung an die eigenen Geräte
//   GET ?event=checkin&id=    → an Follower, wenn eine eigene, nicht private Fahrt gerade läuft (live eingecheckt)
//   GET ?event=like&id=       → an den Besitzer der Fahrt (Like muss existieren)
//   GET ?event=comment&id=    → an den Besitzer der Fahrt (id = Kommentar, eigener, höchstens 10 Min. alt)
// Jedes Ereignis meldet höchstens einmal (Tabelle push_sent). Abgelaufene Geräte werden entfernt.
// Secrets (setzt der Besitzer selbst): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, optional VAPID_SUBJECT.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const MIN = 60_000;
// Linie wie in der App: details.line, sonst train; reine Zugnummern (ab drei Ziffern) bei Schweizer Zügen weglassen
const lineName = (t: { category?: string; train?: string; details?: { line?: string } }) => {
  const c = String(t.category ?? '').trim(), n = String(t.details?.line || t.train || '').trim(), bus = ({ B: 'Bus ', T: 'Tram ' } as Record<string, string>)[c.toUpperCase()];
  const l = !t.details?.line && /^\d{3,}$/.test(n) && !bus && ['S', 'SN', 'R', 'RE', 'PE', 'IR', 'IRE', 'IC'].includes(c.toUpperCase()) ? '' : n;
  return ((bus ?? (l.toUpperCase().startsWith(c.toUpperCase()) ? '' : c)) + l).replace(/^([A-Z]+) (\d)/, '$1$2').trim();
};

type Sub = { id: number; endpoint: string; p256dh: string; auth: string; prefs: Record<string, boolean> | null };
type Msg = { title: string; body: string; url: string; tag: string; tile?: string[]; av?: string; pic?: Record<string, unknown>; acts?: string[][] }; // Aussehen: js/noti.js

async function send(db: ReturnType<typeof admin>, subs: Sub[], msg: Msg) {
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 3600, urgency: 'normal' });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id); // Gerät abgemeldet
      else console.log('PUSH_FAIL', code ?? String(e).slice(0, 120));
    }
  }));
  return sent;
}

const subsOf = async (db: ReturnType<typeof admin>, users: string[], pref?: string) => {
  if (!users.length) return [];
  const { data } = await db.from('push_subscriptions').select('id,endpoint,p256dh,auth,prefs').in('user_id', users);
  return ((data ?? []) as Sub[]).filter((s) => !pref || s.prefs?.[pref] !== false);
};

// Ereignis nur einmal melden: Schlüssel eintragen, bei Konflikt schon gemeldet
const once = async (db: ReturnType<typeof admin>, key: string) => !(await db.from('push_sent').insert({ key })).error;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: mem, error } = await sb.from('members').select('user_id,display_name').limit(1);
  if (error || !mem?.length) return json({ error: 'not_a_member' }, 403);
  const me = mem[0] as { user_id: string; display_name: string };
  const q = new URL(req.url).searchParams;
  const pub = Deno.env.get('VAPID_PUBLIC_KEY'), priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (q.get('key') === '1') return json({ key: pub ?? null });
  if (!pub || !priv) return json({ error: 'not_configured' }, 503);
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'https://github.com/Jao101/komposition', pub, priv);

  const db = admin(), ev = q.get('event') ?? '', id = Number(q.get('id'));
  if (ev === 'test') return json({ sent: await send(db, await subsOf(db, [me.user_id]), { title: 'Mitteilungen funktionieren', body: 'So sieht eine Fahrt aus (Beispiel)', url: './#/einstellungen', tag: 'test', tile: ['Gleis', '1'], pic: { l: 'RE1', k: 're', h: 'Nächster Halt Kandersteg', ht: '10:40', z: '10:51', zt: 'Ankunft Goppenstein', d: 0, n: 6, i: 4, a: ['Bern', '09:39'], b: ['Goppenstein', '10:51'] } }) });
  if (!Number.isInteger(id) || id <= 0) return json({ error: 'bad_request' }, 400);

  if (ev === 'checkin') {
    const { data: t } = await db.from('trips').select('id,user_id,is_private,from_station,to_station,train,category,details,rider,dep,arr').eq('id', id).maybeSingle();
    if (!t || t.user_id !== me.user_id || t.is_private || !t.dep || !t.arr) return json({ sent: 0, skip: 'not_allowed' });
    const now = Date.now();
    if (now < +new Date(t.dep) - 60 * MIN || now > +new Date(t.arr) + 10 * MIN) return json({ sent: 0, skip: 'not_live' }); // nachgetragen: keine Mitteilung
    if (!(await once(db, `checkin:${id}`))) return json({ sent: 0, skip: 'dup' });
    const { data: f } = await db.from('follows').select('follower_id').eq('followee_id', me.user_id);
    const subs = await subsOf(db, (f ?? []).map((x: { follower_id: string }) => x.follower_id), 'checkin');
    return json({ sent: await send(db, subs, { title: `${t.rider || me.display_name} ist eingecheckt`, body: `${lineName(t) ? lineName(t) + ' ab ' : ''}${t.from_station} → ${t.to_station}`, url: `./#/fahrt/${id}`, tag: `checkin-${id}`, av: t.rider || me.display_name, acts: [['Live ansehen', `./#/live/${id}`]] }) });
  }
  if (ev === 'like') {
    const { data: t } = await db.from('trips').select('id,user_id,is_private,from_station,to_station').eq('id', id).maybeSingle();
    if (!t || t.user_id === me.user_id) return json({ sent: 0, skip: 'not_allowed' });
    const { data: l } = await db.from('likes').select('trip_id').eq('trip_id', id).eq('user_id', me.user_id).limit(1);
    if (!l?.length) return json({ sent: 0, skip: 'no_like' });
    if (!(await once(db, `like:${id}:${me.user_id}`))) return json({ sent: 0, skip: 'dup' });
    return json({ sent: await send(db, await subsOf(db, [t.user_id], 'social'), { title: `${me.display_name} gefällt deine Fahrt`, body: `${t.from_station} → ${t.to_station}`, url: `./#/fahrt/${id}`, tag: `like-${id}`, av: me.display_name }) });
  }
  if (ev === 'comment') {
    const { data: c } = await db.from('comments').select('id,trip_id,user_id,body,created_at').eq('id', id).maybeSingle();
    if (!c || c.user_id !== me.user_id || Date.now() - +new Date(c.created_at) > 10 * MIN) return json({ sent: 0, skip: 'not_allowed' });
    const { data: t } = await db.from('trips').select('id,user_id,from_station,to_station').eq('id', c.trip_id).maybeSingle();
    if (!t || t.user_id === me.user_id) return json({ sent: 0, skip: 'own_trip' });
    if (!(await once(db, `comment:${id}`))) return json({ sent: 0, skip: 'dup' });
    const body = String(c.body ?? '').slice(0, 120);
    return json({ sent: await send(db, await subsOf(db, [t.user_id], 'social'), { title: `${me.display_name} hat kommentiert`, body: `«${body}»\n${t.from_station} → ${t.to_station}`, url: `./#/fahrt/${t.id}`, tag: `comment-${t.id}`, av: me.display_name, acts: [['Antworten', `./#/fahrt/${t.id}`]] }) });
  }
  return json({ error: 'bad_event' }, 400);
});
