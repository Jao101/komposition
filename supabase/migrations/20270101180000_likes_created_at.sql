-- Wann kam ein Like? Damit live-push Likes und Kommentare gesammelt meldet. Rein additiv; alte Likes bleiben ohne Zeit und werden nicht nachgemeldet.
alter table public.likes add column if not exists created_at timestamptz;
alter table public.likes alter column created_at set default now();
-- Rückbau (nur von Hand, falls nötig):  alter table public.likes drop column created_at;
