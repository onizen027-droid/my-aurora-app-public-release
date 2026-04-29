create extension if not exists pgcrypto;

create table if not exists public.daily_summaries (
  id uuid primary key default gen_random_uuid(),
  summary_date date not null unique,
  title text not null,
  mood text not null default '',
  body text not null,
  highlights jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_daily_summaries_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists set_daily_summaries_updated_at on public.daily_summaries;

create trigger set_daily_summaries_updated_at
before update on public.daily_summaries
for each row
execute function public.set_daily_summaries_updated_at();

alter table public.daily_summaries enable row level security;

drop policy if exists "daily summaries read" on public.daily_summaries;
drop policy if exists "daily summaries insert" on public.daily_summaries;
drop policy if exists "daily summaries update" on public.daily_summaries;
drop policy if exists "daily summaries delete" on public.daily_summaries;

create policy "daily summaries read"
on public.daily_summaries
for select
using (true);

create policy "daily summaries insert"
on public.daily_summaries
for insert
with check (true);

create policy "daily summaries update"
on public.daily_summaries
for update
using (true)
with check (true);

create policy "daily summaries delete"
on public.daily_summaries
for delete
using (true);
