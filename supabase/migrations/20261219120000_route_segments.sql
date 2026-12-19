-- Linienstücke. Rein additiv: eine neue Tabelle, ändert keine bestehende Tabelle und keine Sichtbarkeit.
-- Jedes Stück ist der Linienverlauf zwischen zwei Halten (oder Via-Punkten). Die Funktion «route» liest und schreibt
-- die Tabelle mit dem Service-Schlüssel; für die App selbst gibt es bewusst keine Policy (RLS an, kein Zugriff).
-- Ohne diese Migration läuft die Funktion «route» wie vorher (ohne Linienstücke).
-- NICHT automatisch eingespielt. Der Besitzer gibt sie frei.

create table if not exists public.route_segments (
  id         bigint generated always as identity primary key,
  mode       text not null check (mode in ('rail', 'road')),
  a_lat      double precision not null,
  a_lon      double precision not null,
  b_lat      double precision not null,
  b_lon      double precision not null,
  line       jsonb not null,             -- [[lat, lon], …] von a nach b
  km         real not null,
  rank       smallint not null,          -- Qualität der Quelle: 4 SBB-Verlauf, 3 Transitous / SBB gemischt, 2 BRouter
  src        text,                       -- ojp | tr | mix | brouter
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists route_segments_lookup_idx on public.route_segments (mode, a_lat, a_lon);
alter table public.route_segments enable row level security;
-- Keine Policies: nur der Service-Schlüssel (Edge Function) hat Zugriff.

-- Rückbau (nur von Hand, falls nötig):  drop table public.route_segments;
