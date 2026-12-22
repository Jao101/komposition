-- Billett (und Klasse) für eine oder viele eigene Fahrten auf einmal setzen, ohne andere Angaben in «details» anzufassen.
-- security invoker: Es gelten die Regeln (RLS) der Tabelle trips, dazu ausdrücklich nur eigene Fahrten.
-- p_ticket: leer = Angabe entfernen. p_class: null = nicht ändern, leer = entfernen.
create or replace function public.set_trip_tickets(p_ids bigint[], p_ticket text, p_class text default null)
returns integer language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  if coalesce(array_length(p_ids, 1), 0) > 1000 then raise exception 'too_many'; end if;
  if length(coalesce(p_ticket, '')) > 60 or coalesce(p_class, '') not in ('', '1. Klasse', '2. Klasse') then raise exception 'bad_value'; end if;
  update public.trips t set details =
    (coalesce(t.details, '{}'::jsonb) - 'ticket' - (case when p_class is null then '' else 'class' end))
    || (case when coalesce(btrim(p_ticket), '') = '' then '{}'::jsonb else jsonb_build_object('ticket', btrim(p_ticket)) end)
    || (case when coalesce(p_class, '') = '' then '{}'::jsonb else jsonb_build_object('class', p_class) end)
  where t.id = any(p_ids) and t.user_id = (select auth.uid());
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.set_trip_tickets(bigint[], text, text) from public, anon;
grant execute on function public.set_trip_tickets(bigint[], text, text) to authenticated;
