-- Träwelling-Zugang erneuern: immer nur einer gleichzeitig (App oder Server). Rein additiv.
alter table public.trwl_link add column if not exists lock_at timestamptz;
