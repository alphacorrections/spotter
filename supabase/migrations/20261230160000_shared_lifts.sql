-- Lifts Coach has researched, shared with everyone.
-- Only the coach function writes them (it runs as the server). Everyone signed in can read them, because
-- exercises_read already lets anyone read a row with no owner. A person's own lift that gets shared keeps
-- its u_ id, so the sets, plans and swaps that point at it carry on working.
alter table public.exercises
  add column if not exists tips     text[]  not null default '{}',
  add column if not exists aliases  text[]  not null default '{}',
  add column if not exists sources  jsonb   not null default '[]',
  add column if not exists added_by uuid    references public.profiles (id) on delete set null,
  add column if not exists retired  boolean not null default false;   -- taken off the lists, name kept for history

alter table public.exercises drop constraint if exists exercises_source_check;
alter table public.exercises add constraint exercises_source_check
  check (source in ('free-exercise-db', 'builtin', 'user', 'coach'));
alter table public.exercises drop constraint if exists exercises_check1;
alter table public.exercises add constraint exercises_id_space_check check (
  case source when 'user'  then id like 'u\_%'
              when 'coach' then id like 'u\_%' or id like 'c\_%'
              else id not like 'u\_%' and id not like 'c\_%' end);
create index if not exists exercises_added_by_idx on public.exercises (added_by) where added_by is not null;

-- What Coach wrote up, waiting for the person to say yes. The app only ever sends back the draft's id, so
-- nobody can put their own text on everyone's list. Server-only: row level security on, no policies.
create table if not exists public.exercise_drafts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  for_exercise text,                       -- the person's own lift this would replace, if any
  data         jsonb not null,
  created_at   timestamptz not null default now()
);
create index if not exists exercise_drafts_user_idx on public.exercise_drafts (user_id);
alter table public.exercise_drafts enable row level security;
revoke all on public.exercise_drafts from anon, authenticated;
