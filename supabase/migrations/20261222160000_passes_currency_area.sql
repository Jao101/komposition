-- Billette und Pässe: Währung und wo sie gelten. Rein additiv.
alter table public.passes add column if not exists currency text not null default 'CHF' check (currency in ('CHF', 'EUR', 'GBP'));
alter table public.passes add column if not exists area text not null default 'all' check (area in ('all', 'ch', 'abroad'));
