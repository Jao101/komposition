-- Profilbild und Bio. Rein additiv: neue Tabelle, neuer privater Bucket, neue Policies.
-- Die bestehende App läuft ohne diese Migration weiter; die neue App blendet die Profilfelder aus, solange sie fehlt.
-- NICHT automatisch eingespielt. Der Besitzer führt sie selbst aus (Supabase SQL-Editor oder `supabase db push`).

create table if not exists public.profiles (
  user_id     uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  bio         text not null default '' check (char_length(bio) <= 200),
  avatar_path text check (avatar_path is null or avatar_path like user_id::text || '/%'),
  updated_at  timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- Alle Mitglieder dürfen alle Profile lesen (wie bei Fahrten im Feed).
drop policy if exists "members read profiles" on public.profiles;
create policy "members read profiles" on public.profiles for select to authenticated
  using (exists (select 1 from public.members));
-- Jede Person legt nur ihr eigenes Profil an und ändert nur dieses.
drop policy if exists "member inserts own profile" on public.profiles;
create policy "member inserts own profile" on public.profiles for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members));
drop policy if exists "member updates own profile" on public.profiles;
create policy "member updates own profile" on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "member deletes own profile" on public.profiles;
create policy "member deletes own profile" on public.profiles for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.profiles_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before insert or update on public.profiles
  for each row execute function public.profiles_touch();

-- Privater Bucket: nur Mitglieder sehen Bilder (über signierte Links), max. 512 kB, nur Bilder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 524288, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Dateien liegen unter «<user_id>/<datei>». Lesen: alle Mitglieder. Schreiben: nur im eigenen Ordner.
drop policy if exists "members read avatars" on storage.objects;
create policy "members read avatars" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and exists (select 1 from public.members));
drop policy if exists "member uploads own avatar" on storage.objects;
create policy "member uploads own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text and exists (select 1 from public.members));
drop policy if exists "member updates own avatar" on storage.objects;
create policy "member updates own avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "member deletes own avatar" on storage.objects;
create policy "member deletes own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Rückbau (nur von Hand, falls nötig):
--   drop table public.profiles;  delete from storage.objects where bucket_id='avatars';  delete from storage.buckets where id='avatars';
--   dazu die vier storage.objects-Policies «… avatar(s)» löschen.
