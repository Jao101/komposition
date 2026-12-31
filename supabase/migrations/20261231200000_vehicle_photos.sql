-- Mitmachen im Sammelalbum: Mitglieder laden eigene Fotos für Fahrzeuge ohne Bild hoch. Rein additiv.
-- Neue Fotos («neu») sehen nur die Person selbst und wer prüft (photo_reviewers), freigegebene («ja») alle Mitglieder.
create table if not exists public.photo_reviewers (
  user_id uuid primary key references public.members (user_id) on delete cascade
);
alter table public.photo_reviewers enable row level security;
revoke all on public.photo_reviewers from anon, authenticated;
grant select on public.photo_reviewers to authenticated;
drop policy if exists "reviewer sees own row" on public.photo_reviewers;
create policy "reviewer sees own row" on public.photo_reviewers for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.vehicle_photos (
  id         bigint generated always as identity primary key,
  card       text not null check (card ~ '^[a-z0-9-]{3,80}$'),  -- Schlüssel der Karte im Album (js/lib/album.js)
  user_id    uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  path       text not null unique,                              -- Datei im Bucket «fahrzeugfotos», Ordner = user_id
  rider      text not null default '',                          -- Name für «Foto: …», setzt der Server
  status     text not null default 'neu' check (status in ('neu', 'ja')),
  created_at timestamptz not null default now(),
  unique (card, user_id),
  check (path ~ ('^' || user_id::text || '/[a-z0-9-]+\.jpg$'))
);
create unique index if not exists vehicle_photos_one_per_card on public.vehicle_photos (card) where status = 'ja';
create index if not exists vehicle_photos_user on public.vehicle_photos (user_id);

-- Name und Status bestimmt der Server, nicht das Gerät
create or replace function public.vehicle_photos_server_fields() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.user_id := auth.uid(); new.created_at := now();
  select m.display_name into new.rider from public.members m where m.user_id = new.user_id;
  new.rider := coalesce(new.rider, '');
  new.status := case when exists (select 1 from public.photo_reviewers r where r.user_id = new.user_id) then 'ja' else 'neu' end;
  if (select count(*) from public.vehicle_photos v where v.user_id = new.user_id and v.status = 'neu') >= 20 then
    raise exception 'Es warten schon 20 Fotos von dir auf die Prüfung.';
  end if;
  return new;
end $$;
revoke all on function public.vehicle_photos_server_fields() from public, anon, authenticated;
drop trigger if exists vehicle_photos_server_fields on public.vehicle_photos;
create trigger vehicle_photos_server_fields before insert on public.vehicle_photos for each row execute function public.vehicle_photos_server_fields();

alter table public.vehicle_photos enable row level security;
revoke all on public.vehicle_photos from anon, authenticated;
grant select, delete on public.vehicle_photos to authenticated;
grant insert (card, path) on public.vehicle_photos to authenticated;
grant update (status) on public.vehicle_photos to authenticated;
drop policy if exists "photos visible" on public.vehicle_photos;
create policy "photos visible" on public.vehicle_photos for select to authenticated using (
  exists (select 1 from public.members m where m.user_id = (select auth.uid()))
  and (status = 'ja' or user_id = (select auth.uid()) or exists (select 1 from public.photo_reviewers)));
drop policy if exists "member adds own photo" on public.vehicle_photos;
create policy "member adds own photo" on public.vehicle_photos for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members m where m.user_id = (select auth.uid())));
drop policy if exists "reviewer approves" on public.vehicle_photos;
create policy "reviewer approves" on public.vehicle_photos for update to authenticated
  using (exists (select 1 from public.photo_reviewers)) with check (exists (select 1 from public.photo_reviewers));
drop policy if exists "own or reviewer deletes" on public.vehicle_photos;
create policy "own or reviewer deletes" on public.vehicle_photos for delete to authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.photo_reviewers));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fahrzeugfotos', 'fahrzeugfotos', false, 1048576, array['image/jpeg']) on conflict (id) do nothing;
drop policy if exists "vehicle photos read" on storage.objects;
create policy "vehicle photos read" on storage.objects for select to authenticated using (
  bucket_id = 'fahrzeugfotos' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.photo_reviewers) or exists (select 1 from public.vehicle_photos v where v.path = name)));  -- die Regeln der Tabelle gelten mit
drop policy if exists "vehicle photos upload" on storage.objects;
create policy "vehicle photos upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'fahrzeugfotos' and (storage.foldername(name))[1] = (select auth.uid())::text and exists (select 1 from public.members m where m.user_id = (select auth.uid())));
drop policy if exists "vehicle photos delete" on storage.objects;
create policy "vehicle photos delete" on storage.objects for delete to authenticated using (
  bucket_id = 'fahrzeugfotos' and ((storage.foldername(name))[1] = (select auth.uid())::text or exists (select 1 from public.photo_reviewers)));
