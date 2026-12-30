-- The Almanac link: lets Almanac (the planner app) show this person's workouts and sleep.
-- Spotter makes a code, the person types it into Almanac, and Almanac sends it with each request.
-- Only a fingerprint (SHA-256) of the code is kept. One code per person: a new one stops the old one.
-- No policies: only the almanac server function reads or writes it.
create table if not exists public.almanac_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  hash    text not null unique,
  made_at timestamptz not null default now(),
  used_at timestamptz
);
alter table public.almanac_links enable row level security;
revoke all on public.almanac_links from anon, authenticated;
