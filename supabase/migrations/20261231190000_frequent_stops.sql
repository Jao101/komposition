-- Oft gefahrene Bahnhöfe pro Person (mind. 3x Ein- oder Ausstieg in 60 Tagen, höchstens 10) für die Störungs-Mitteilungen.
-- Vorher holte die Funktion «disruptions» alle 2 Minuten alle Fahrten: unnötig viel Datenverkehr. Nur für den Server (service_role).
create or replace function public.frequent_stops(users uuid[])
returns table (user_id uuid, stop text) language sql stable set search_path = '' as $$
  select x.user_id, x.stop from (
    select t.user_id, s.stop, row_number() over (partition by t.user_id order by count(*) desc, s.stop) as n
    from public.trips t cross join lateral (values (t.from_station), (t.to_station)) s(stop)
    where t.user_id = any (users) and t.traveled_on >= current_date - 60 and s.stop <> ''
    group by t.user_id, s.stop having count(*) >= 3
  ) x where x.n <= 10 order by x.user_id, x.n
$$;
revoke all on function public.frequent_stops(uuid[]) from public, anon, authenticated;
grant execute on function public.frequent_stops(uuid[]) to service_role;
