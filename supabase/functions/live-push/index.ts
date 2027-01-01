// Edge Function «live-push»: Mitteilungen während der eigenen Fahrt (Schweiz: OJP-Echtzeit, Ausland: Transitous).
// Wird jede Minute von pg_cron aufgerufen (Migration 20261219180000_live_push.sql). Ohne JWT aufrufbar, darum:
// - tut nur etwas, wenn seit dem letzten Lauf 50 s vergangen sind (Sperre über push_sent), sonst sofort fertig
// - meldet nur an die Besitzer laufender Fahrten mit Gerät und passender Einstellung (Standard: an)
// - jede Meldung nur einmal pro Änderung (Zustand in live_watch)
// Meldungen: Zug fällt aus, Halt fällt aus, Gleisänderung (Ein-/Ausstieg), Verspätung am Ziel ±3 Min., «gleich da» (3 Min. vorher),
// Anschluss-Wächter: eingecheckte Folgefahrt wird knapp, ist weg (mit Alternativen) oder wieder sicher.
// Gespeicherte Reisen (Einstellung «plan», Standard: an): ab 90 Min. vor der Abfahrt Ausfall, Verspätung, Gleisänderung, Anschluss (mit Ersatz bis ans Ziel) und 7 Min. vorher «Einchecken», solange nicht eingecheckt.
// Reisen mit «auto»: zur Abfahrt von selbst einchecken (Zeile in trips), dazu eine Meldung mit «Rückgängig». Auch ohne angemeldetes Gerät. 2 Min. nach der Abfahrt auch zu Träwelling (trwl.js).
// Live-Mitteilung (Einstellung «ticker», Standard: an): ein stiller Text mit Countdown, der sich jede Minute ersetzt.
//   Weggewischt: der Service Worker ruft ?quiet=<Fahrt>.<Schlüssel> auf, dann bleibt sie für diese Fahrt weg.
// Android-App (android/): holt mit ?open= die Schlüssel eigener Fahrten und fragt dann mit ?app=<Fahrt>.<Schlüssel> jede Minute den Stand.
//   Solange sie fragt, zeigt sie alles selbst; Web Push für diese Fahrt pausiert (und übernimmt nach spätestens 20 Min. wieder).
// Pünktlichkeit: nach der Ankunft die echte Verspätung am Ziel in die Fahrt schreiben (delay_min, details.rt), auch ohne Gerät.
// Secrets (setzt der Besitzer selbst): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, OTD_OJP_KEY (oder OTD_API_KEY).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { tripLiveXML, parseTripLive, requestXML, parseBoard } from './ojp.js';
import { liveEvents, connWatch, tickerOf, lineName, appView } from './watch.js';
import { AHEAD, ms, findLeg, planStep, legRow, legCid, autoMsg, failMsg, rideOf } from './planwatch.js';
import { trwlPush } from './trwl.js';
import { nummernPush, askWith } from './nummern.js';
import { tafel, tafelXML } from './umlauf.js';
import { fotoPush } from './fotos.js';
import { nextTrip } from './connections.js';
import { joinLive } from './joinlive.js';
import { abroadOf, callsFromTr, trDue } from './abroad.js';

const MIN = 60_000;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
// Schlüssel einer Fahrt: nur mit dem Server-Geheimnis berechenbar, nirgends gespeichert
let hmac: Promise<CryptoKey> | null = null;
const secretOf = async (id: number) => {
  hmac ??= crypto.subtle.importKey('raw', new TextEncoder().encode(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const b = new Uint8Array(await crypto.subtle.sign('HMAC', await hmac, new TextEncoder().encode(`live:${id}`)));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 36);
};
const appKey = (id: number, at: number) => `app:${id}:${Math.floor(at / (10 * MIN))}`;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const hm = (ms: number) => new Date(ms).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich' });
const nn = (n: string) => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
type Out = { to: Sub[]; p: Record<string, unknown>; urgency: 'high' | 'normal'; topic?: string };
type Sub = { id: number; user_id: string; endpoint: string; p256dh: string; auth: string; prefs: Record<string, boolean> | null };

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const now = Date.now();
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const ask = new URL(req.url).searchParams;
  // Android-App: Schlüssel für eigene Fahrten holen (nur angemeldet, nur eigene)
  if (ask.get('open')) {
    const { data: u } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace(/^Bearer /, ''));
    if (!u?.user) return json({ error: 'nicht angemeldet' }, 401);
    const ids = ask.get('open')!.split(',').filter((x) => /^\d{1,15}$/.test(x)).slice(0, 20).map(Number);
    const { data: own } = await db.from('trips').select('id').eq('user_id', u.user.id).in('id', ids);
    return json({ k: Object.fromEntries(await Promise.all((own ?? []).map(async (t: { id: number }) => [t.id, await secretOf(t.id)]))) });
  }
  // Mit dem Schlüssel einer Fahrt: quiet = Live-Mitteilung weggewischt (nicht mehr senden), app = Stand für die Android-App
  const pass = /^(\d{1,15})\.([0-9a-f]{36})$/.exec(ask.get('quiet') ?? ask.get('app') ?? '');
  if (pass) {
    if ((await secretOf(+pass[1])) !== pass[2]) return json({ error: 'falscher Schlüssel' }, 403);
    if (ask.has('quiet')) { await db.from('push_sent').insert({ key: `quiet:${pass[1]}` }); return json({ ok: true }); }
    const [{ data: w }] = await Promise.all([db.from('live_watch').select('state').eq('trip_id', +pass[1]).maybeSingle(), db.from('push_sent').upsert({ key: appKey(+pass[1], now) }, { onConflict: 'key', ignoreDuplicates: true })]);
    return json({ v: w?.state?.v ?? null, ms: w?.state?.ms ?? [], done: !!w?.state?.done });
  }
  // Sperre: höchstens ein Lauf pro 50 s, egal wer aufruft
  if ((await db.from('push_sent').insert({ key: `liverun:${Math.floor(now / 50_000)}` })).error) return json({ skip: 'busy' });
  const pub = Deno.env.get('VAPID_PUBLIC_KEY'), priv = Deno.env.get('VAPID_PRIVATE_KEY'), key = Deno.env.get('OTD_OJP_KEY') ?? Deno.env.get('OTD_API_KEY');
  if (!pub || !priv || !key) return json({ skip: 'not_configured' });
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'https://github.com/Jao101/komposition', pub, priv);
  if (Math.floor(now / 50_000) % 60 === 0) await db.from('push_sent').delete().or('key.like.liverun:%,key.like.quiet:%,key.like.app:%').lt('sent_at', new Date(now - 864e5).toISOString()); // alte Sperren aufräumen

  const ojp = async (body: string) => {
    const r = await fetch('https://api.opentransportdata.swiss/ojp20', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/xml', Accept: 'application/xml' }, body, signal: AbortSignal.timeout(8000) });
    return r.ok ? await r.text() : null;
  };
  type Ref = { j?: string; d?: string };
  const journey = async (oj?: Ref) => {
    if (!oj?.j || !oj?.d) return null;
    try {
      const x = await ojp(tripLiveXML(oj.j, oj.d)); if (x) return parseTripLive(x);
    } catch { /* nächstes Mal */ }
    return null;
  };
  // Umsteigezeiten und Fusswege aus der App (öffentliche Datei), nur wenn es eine Folgefahrt gibt; ohne sie gelten 5 Min.
  let umP: Promise<unknown> | null = null;
  const umOf = () => umP ??= fetch('https://jao101.github.io/komposition/data/umsteig.json', { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // Alternativen, wenn der Anschluss weg ist: nächste Abfahrten ab dem Umsteigehalt, die am Ziel der Folgefahrt halten
  const altsFor = async (stop: string, ae: number, to: string, not = '') => {
    try {
      const x = await ojp(requestXML(stop, new Date(ae + 2 * MIN).toISOString(), 30)); if (!x) return [];
      // deno-lint-ignore no-explicit-any
      return (parseBoard(x, null) as any[])
        .filter((j) => j.ojp?.j !== not && j.passList.slice(1).some((p: { station: { name: string } }) => nn(p.station.name) === nn(to)))
        .map((j) => ({ j, dep: Date.parse(j.stop.departure) + (j.stop.delay || 0) * MIN })).filter((x) => x.dep >= ae + 2 * MIN)
        .sort((a, b) => a.dep - b.dep).slice(0, 2)
        .map(({ j, dep }) => `${lineName({ category: j.category, train: j.number }) || j.name} um ${hm(dep)}${j.stop.platform ? ` ab Gleis ${j.stop.platform}` : ''}`);
    } catch { return []; }
  };
  let sent = 0;
  const send = async (out: Out[]) => {
    for (const m of out) {
      await Promise.all(m.to.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(m.p), { TTL: m.topic && !String(m.p.title).startsWith('Angekommen') ? 120 : 600, urgency: m.urgency, ...(m.topic ? { topic: m.topic } : {}) });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id);
          else console.log('PUSH_FAIL', code ?? String(e).slice(0, 120));
        }
      }));
    }
  };
  // Gespeicherte Reisen: Abschnitte, die noch nicht eingecheckt sind, ab 90 Min. vor der Abfahrt (planwatch.js). Fehler hier dürfen die Fahrten nicht stören.
  const watchPlans = async () => {
    const { data: all } = await db.from('plans').select('id,user_id,dep,arr,legs,auto').lte('dep', new Date(now + AHEAD).toISOString()).gte('arr', new Date(now).toISOString()).order('dep').limit(40);
    if (!all?.length) return;
    const users = [...new Set(all.map((p) => p.user_id))];
    const { data: sr } = await db.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,prefs').in('user_id', users);
    const ps = ((sr ?? []) as Sub[]).filter((s) => s.prefs?.plan !== false), plans = all.filter((p) => p.auto || ps.some((s) => s.user_id === p.user_id));
    if (!plans.length) return;
    const [{ data: pw }, { data: tr }] = await Promise.all([db.from('plan_watch').select('plan_id,state').in('plan_id', plans.map((p) => p.id)),
      db.from('trips').select('id,user_id,dep,arr').in('user_id', users).gte('dep', new Date(now - 720 * MIN).toISOString()).lte('dep', new Date(now + AHEAD).toISOString())]);
    const { data: tw } = tr?.length ? await db.from('live_watch').select('trip_id,state').in('trip_id', tr.map((t) => t.id)) : { data: [] };
    let asked = 0, n = 0, autos = 0;
    for (const p of plans) {
      if (asked >= 20) break; // Rest nächstes Mal
      const prev = pw?.find((w) => w.plan_id === p.id)?.state ?? null;
      // eingecheckt: über die Reise oder von Hand (eigene Fahrt mit der gleichen Abfahrt)
      const own = p.legs.map((l: { dep: string; trip?: number }) => (tr ?? []).find((t) => t.user_id === p.user_id && (t.id === Number(l.trip) || Math.abs(Date.parse(t.dep) - ms(l.dep)) < MIN)) ?? null);
      const r = await planStep(p, prev, {
        now, done: p.legs.map((l: { trip?: number }, i: number) => !!(l.trip || own[i])), has: (i: number) => !!own[i],
        busy: (i: number, de: number) => (tr ?? []).some((t) => t.user_id === p.user_id && t.id !== own[i - 1]?.id && t.arr && Date.parse(t.dep) <= de && Date.parse(t.arr) > de + 2 * MIN),
        tripOf: (i: number) => (tw ?? []).find((w) => w.trip_id === own[i]?.id)?.state ?? null,
        find: async (l: { from: { id?: string }; dep: string }) => {
          if (!/^85\d{5}$/.test(l.from.id ?? '')) return null;
          try { const x = await ojp(requestXML(l.from.id, new Date(ms(l.dep)).toISOString(), 40)); const j = x ? findLeg(parseBoard(x, null), l) : null; return j ? { ...j.ojp, row: legRow(l, j) } : null; } catch { return null; }
        },
        // Ersatz bis ans Ziel der Reise: gleicher Dienst wie die Suche in der App, nur bei Ausfall oder verpasstem Anschluss
        next: async (l: { from: { id?: string; n: string } }, at: number) => {
          const [date, time] = new Date(at).toLocaleString('sv-SE', { timeZone: 'Europe/Zurich' }).split(' '), end = p.legs.at(-1).to;
          try { const r = await fetch('https://transport.opendata.ch/v1/connections?' + new URLSearchParams({ from: l.from.id || l.from.n, to: end.id || end.n, date, time: time.slice(0, 5), limit: '5' }), { headers: { 'User-Agent': 'komposition (github.com/Jao101/komposition)' }, signal: AbortSignal.timeout(8000) }); return r.ok ? (await r.json()).connections : []; } catch { return []; }
        },
        live: journey, um: umOf, alts: (l: { from: { id?: string }; to: { n: string } }, ae: number) => (l.from.id ? altsFor(l.from.id, ae, l.to.n) : []),
      });
      asked += r.asked; n += r.msgs.length + r.ckin.length;
      if (JSON.stringify(r.state) !== JSON.stringify(prev)) { const { error } = await db.from('plan_watch').upsert({ plan_id: p.id, state: r.state, updated_at: new Date().toISOString() }); if (error) { console.log('PLAN_FAIL', error.message.slice(0, 120)); continue; } } // ohne Zustand käme die Meldung jede Minute
      const msgs: Record<string, unknown>[] = [...r.msgs];
      for (const c of r.ckin) { // höchstens ein Versuch pro Zug: der Zustand ist schon gespeichert
        const row = { ...c.row, user_id: p.user_id, client_id: legCid(p.id, c.i), previous_id: own[c.i - 1]?.id ?? null };
        const { data: neu, error } = await db.from('trips').insert(row).select('id').single();
        if (error?.code === '23505') continue; // eben selber eingecheckt
        if (error || !neu) { console.log('AUTO_FAIL', error?.message.slice(0, 120)); msgs.push(failMsg(p, c.i, 'Das Speichern hat nicht geklappt.')); continue; }
        autos++; tr?.push({ id: neu.id, user_id: p.user_id, dep: row.dep, arr: row.arr });
        const { data: cur } = await db.from('plans').select('legs').eq('id', p.id).maybeSingle(); // nur diesen Abschnitt ändern
        if (cur?.legs?.[c.i]) await db.from('plans').update({ legs: cur.legs.map((l: Record<string, unknown>, k: number) => (k === c.i ? { ...l, trip: neu.id } : l)) }).eq('id', p.id);
        msgs.push({ ...autoMsg(p, c.i, neu.id, c.ae), fahrt: rideOf(neu.id, row, await secretOf(neu.id)) });
      }
      await send(msgs.map((m) => ({ to: ps.filter((s) => s.user_id === p.user_id), p: { title: m.title, body: m.body, tile: m.tile, acts: m.acts, url: m.url ?? './#/reise', ...(m.fahrt ? { fahrt: m.fahrt } : {}), tag: `plan-${p.id}-${m.i}-${m.kind}` }, urgency: 'high' as const })));
    }
    console.log('PLANPUSH', JSON.stringify({ reisen: plans.length, anfragen: asked, meldungen: n, eingecheckt: autos }));
  };
  // Automatische Check-ins kurz nach der Abfahrt auch zu Träwelling, im Hintergrund: hält die Mitteilungen nicht auf
  // @ts-ignore EdgeRuntime gibt es nur bei Supabase
  EdgeRuntime.waitUntil(trwlPush(db).catch((e: unknown) => console.log('TRWLPUSH_FAIL', String(e).slice(0, 120))));
  // Fehlende Fahrzeugnummern am Tag der Fahrt nachtragen, auch im Hintergrund
  // @ts-ignore EdgeRuntime gibt es nur bei Supabase
  EdgeRuntime.waitUntil(nummernPush(db, { ask: askWith(Deno.env.get('OTD_API_KEY')), ojp }).catch((e: unknown) => console.log('NUMMER_FAIL', String(e).slice(0, 120))));
  // PROBE (einmalig, nur Protokoll)
  // @ts-ignore EdgeRuntime gibt es nur bei Supabase
  EdgeRuntime.waitUntil((async () => {
    if ((await db.from('push_sent').insert({ key: 'probe:fz6' })).error) return;
    const hol = async (no: string, tag: string, kind: string) => { try { const r = await fetch(`https://api.opentransportdata.swiss/formation/v2/formations_${kind}?` + new URLSearchParams({ evu: 'SBBP', operationDate: tag, trainNumber: no }), { headers: { Authorization: 'Bearer ' + Deno.env.get('OTD_API_KEY'), Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); const t = await r.text(); let d: any = null; try { d = JSON.parse(t); } catch { /* */ } return { d, t, s: r.status }; } catch (e) { return { d: null, t: String(e), s: 0 }; } };
    const kurz = (d: any) => { const m: any = {}; for (const f of d?.formations ?? []) for (const v of f.formationVehicles ?? []) { const R = v.vehicleProperties?.vehicleRelation ?? {}, g = (k: string) => R[k]?.trainMetaInformation?.trainNumber ?? '-', e = String(v.vehicleIdentifier?.evn ?? '?'); (m[g('previousVehicleJourney') + '>' + g('nextVehicleJourney')] ||= new Set()).add(e.slice(-9, -2).trim()); } return Object.fromEntries(Object.entries(m).map(([k, x]: any) => [k, [...x]])); };
    for (const no of ['18590', '18588', '18592', '18591', '18593', '18595']) for (const kind of ['full', 'vehicle_based', 'stop_based']) { const r = await hol(no, '2026-12-31', kind); console.log('PROBE31', no, kind, r.s, r.d?.formations?.length ? JSON.stringify(kurz(r.d)) : r.t.slice(0, 160)); if (r.d?.formations?.length) break; }
    for (const no of ['14756', '14753', '18519']) { const r = await hol(no, '2027-01-01', 'stop_based'); console.log('PROBESB', no, JSON.stringify((r.d?.formationsAtScheduledStops ?? []).map((h: any) => [h.scheduledStop?.stopPoint?.name, h.formationShort?.formationShortString, h.formationShort?.vehicleGoals])).slice(0, 2600)); }
    const z = await hol('14756', '2027-01-01', 'full'); console.log('PROBEFEHLER', z.t.slice(0, 1500));
    const L = new Map<string, string>();
    for (const [uic, um, dauer] of [[8502204, '03:10', 5], [8503209, '01:25', 5], [8503110, '01:25', 5]] as any) for (const h of [0, 1.5]) { const ab = Date.parse('2027-01-01T' + um + ':00Z') + h * 36e5; for (const e of tafel((await ojp(tafelXML(uic, ab, 'departure'))) || '', 'departure')) if (/^(S|SN|RE|IR|R)\d*$/.test(e.l)) L.set(e.no, e.l + '@' + uic + ' ' + new Date(e.t).toISOString().slice(11, 16)); }
    console.log('PROBELISTE', L.size, JSON.stringify([...L]).slice(0, 2500));
    for (const [no, w] of [...L].slice(0, 45)) { const r = await hol(no, '2027-01-01', 'full'), k = kurz(r.d); if (Object.keys(k).length) console.log('PROBEZUG', no, w, JSON.stringify(k).slice(0, 400), /14753|14756/.test(JSON.stringify(k)) ? 'TREFFER' : ''); else console.log('PROBEZUG', no, w, r.s, r.t.slice(0, 90)); await new Promise((f) => setTimeout(f, 150)); }
  })().catch((e) => console.log('PROBE', String(e).slice(0, 200))));
  // Neue Fotos im Sammelalbum den Prüfenden melden; einen Tag lang zustellbar, falls das Gerät gerade aus ist
  // @ts-ignore EdgeRuntime gibt es nur bei Supabase
  EdgeRuntime.waitUntil(fotoPush(db, async (s: Sub, p: unknown) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: 86400, urgency: 'normal' }); }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id); else console.log('PUSH_FAIL', code ?? String(e).slice(0, 120)); }
  }).catch((e: unknown) => console.log('FOTO_FAIL', String(e).slice(0, 120))));
  const plansDone = watchPlans().catch((e) => console.log('PLAN_FAIL', String(e).slice(0, 160)));

  // Laufende Fahrten (30 Min. vor Abfahrt bis 60 Min. nach geplanter Ankunft) mit OJP-Fahrt; dazu Folgefahrten (Abfahrt bis 150 Min.)
  const { data: all } = await db.from('trips').select('id,user_id,from_station,to_station,stops,dep,arr,train,category,previous_id,details')
    .lte('dep', new Date(now + 150 * MIN).toISOString()).gte('arr', new Date(now - 60 * MIN).toISOString())
    .or('details->ojp->>j.not.is.null,details->tr->>trip.not.is.null').limit(60);
  const trips = (all ?? []).filter((t) => Date.parse(t.dep) <= now + 30 * MIN);
  if (!trips.length) { await plansDone; return json({ trips: 0, sent }); }
  const { data: subsRaw } = await db.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,prefs').in('user_id', [...new Set(trips.map((t) => t.user_id))]);
  const subs = ((subsRaw ?? []) as Sub[]).filter((s) => s.prefs?.live !== false || s.prefs?.ticker !== false);
  const { data: watch } = await db.from('live_watch').select('trip_id,state').in('trip_id', trips.map((t) => t.id));
  const prevOf = new Map((watch ?? []).map((w: { trip_id: number; state: Record<string, unknown> }) => [w.trip_id, w.state]));
  const { data: qk } = await db.from('push_sent').select('key').in('key', trips.flatMap((t) => [`quiet:${t.id}`, appKey(t.id, now), appKey(t.id, now - 10 * MIN)]));
  const quietOf = new Set((qk ?? []).map((x: { key: string }) => x.key));
  let checked = 0, saved = 0;
  // OJP-Live pro Fahrt, höchstens einmal pro Lauf
  const cache = new Map<number, ReturnType<typeof parseTripLive>>();
  // Ausland: Transitous, pro Zug höchstens einmal pro Lauf
  const trCache = new Map<string, Promise<unknown>>();
  const trTrip = (id: string) => {
    if (!trCache.has(id)) trCache.set(id, fetch('https://api.transitous.org/api/v5/trip?' + new URLSearchParams({ tripId: id }), { headers: { 'User-Agent': 'komposition (github.com/Jao101/komposition)' }, signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    return trCache.get(id)!;
  };
  // deno-lint-ignore no-explicit-any
  const liveOf = async (t: { id: number; stops?: any[]; details?: { ojp?: Ref; ojp2?: Ref; tr?: { trip?: string } } }) => {
    if (cache.has(t.id)) return cache.get(t.id);
    const tr = abroadOf(t);
    if (tr) {
      const x = callsFromTr(await trTrip(tr), t.stops);
      if (x || !t.details?.ojp?.j || prevOf.get(t.id)?.hasB) { cache.set(t.id, x); return x; }
    }
    const o2 = t.details?.ojp2, [a, b] = await Promise.all([journey(t.details?.ojp), journey(o2)]);
    // Weiterlauf ab dem Trennbahnhof (ojp2) anhängen. Fehlt er nur diesmal, auslassen: sonst ginge der Zustand am Ziel verloren und Meldungen kämen doppelt.
    const live = o2?.j && !b?.calls?.length && prevOf.get(t.id)?.hasB ? null : joinLive(a, b);
    cache.set(t.id, live); return live;
  };
  for (const t of trips.slice(0, 25)) {
    const mine = subs.filter((s) => s.user_id === t.user_id), prev = prevOf.get(t.id) as { done?: boolean; tk?: string; at?: number; ms?: unknown[]; cl?: ReturnType<typeof parseTripLive>; conn?: unknown } | undefined;
    if (prev?.done) continue; // auch ohne Gerät: für die echte Ankunft (Pünktlichkeit)
    const oj = t.details?.ojp, tr = abroadOf(t);
    if (!tr && (!oj?.j || !oj?.d)) continue;
    // Ohne neue Daten (Ausland nur alle 3 Min., Dienst antwortet nicht) läuft der Countdown mit den letzten weiter, höchstens 10 Min.
    const fresh = !tr || trDue(prev, prev?.at, now) ? await liveOf(t) : null;
    const live = fresh ?? (prev?.at && now - prev.at < 10 * MIN ? prev.cl : null);
    if (!live) continue;
    checked++;
    const { state, msgs } = liveEvents(t, live, prev ?? null, now);
    Object.assign(state, { v: appView(t, live), at: fresh ? now : prev?.at, cl: { cancelled: live.cancelled, calls: live.calls } });
    if (!fresh) { state.done = false; (state as Record<string, unknown>).conn = prev?.conn; } // «fertig» nur mit frischen Daten
    // Anschluss-Wächter: eingecheckte Folgefahrt, solange der Zubringer noch nicht da ist (höchstens 60 Min. voraus)
    const n = fresh && nextTrip(t, all ?? [], (all ?? []).some((o) => o.user_id === t.user_id && o.id !== t.id) ? await umOf() : null);
    if (n && state.ae > now && state.ae - now < 60 * MIN) {
      const ln = await liveOf(n);
      if (ln) {
        const sn = liveEvents(n, ln, null, now).state;
        const pc = (prev as { conn?: { s: string; id: number } } | undefined)?.conn;
        const base = { t, n, ae: state.ae, de: sn.de, plA: sn.plA, plB: state.plB, prev: pc?.id === n.id ? pc : null, um: await umOf(), now };
        let cw = connWatch(base);
        if (cw.msgs.length && cw.conn.s === 'weg' && sn.refA) cw = connWatch({ ...base, alts: await altsFor(sn.refA, state.ae, n.to_station, n.details?.ojp?.j) });
        (state as Record<string, unknown>).conn = cw.conn;
        msgs.push(...cw.msgs);
      }
    }
    (state as Record<string, unknown>).ms = [...(prev?.ms ?? []), ...msgs.map((m) => ({ k: m.kind, t: m.title, b: m.body, at: now, u: m.acts?.[0]?.[1] ?? '', ut: m.acts?.[0]?.[0] ?? '' }))].slice(-6);
    const tk = tickerOf(t, live, now);
    if (tk) (state as Record<string, unknown>).tk = tk.key;
    else if (prev?.tk) (state as Record<string, unknown>).tk = prev.tk;
    await db.from('live_watch').upsert({ trip_id: t.id, state, updated_at: new Date().toISOString() });
    // Angekommen: echte Verspätung am Ziel in die Fahrt schreiben (einmal, nur mit Echtzeit am Ziel)
    if (state.done && state.hasB && state.liveB && !t.details?.rt) {
      const { error: ue } = await db.from('trips').update({ delay_min: state.d, details: { ...(t.details || {}), rt: { d: state.d, arr: new Date(state.ae).toISOString(), src: tr ? 'tr' : 'ojp' } } }).eq('id', t.id);
      if (ue) console.log('RT_FAIL', ue.message.slice(0, 120)); else saved++;
    }
    if (quietOf.has(appKey(t.id, now)) || quietOf.has(appKey(t.id, now - 10 * MIN))) continue; // die Android-App zeigt es selbst
    const out: Out[] = msgs.map((m) => ({ to: mine.filter((s) => s.prefs?.live !== false), p: { title: m.title, body: m.body, tile: m.tile, acts: m.acts, url: `./#/live/${t.id}`, tag: `live-${t.id}-${m.kind}` }, urgency: 'high' }));
    if (tk && tk.key !== prev?.tk && !quietOf.has(`quiet:${t.id}`)) out.push({ to: mine.filter((s) => s.prefs?.ticker !== false), p: { title: tk.title, body: tk.body, tile: tk.tile, pic: tk.pic, acts: tk.acts, url: `./#/live/${t.id}`, tag: `ticker-${t.id}`, silent: true, sticky: true, quiet: `${Deno.env.get('SUPABASE_URL')}/functions/v1/live-push?quiet=${t.id}.${await secretOf(t.id)}` }, urgency: 'normal', topic: `ticker-${t.id}` });
    await send(out);
  }
  await plansDone;
  console.log('LIVEPUSH', JSON.stringify({ fahrten: trips.length, geprueft: checked, gesendet: sent, gespeichert: saved }));
  return json({ trips: trips.length, checked, sent, saved });
});
