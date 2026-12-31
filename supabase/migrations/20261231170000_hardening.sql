-- Hardening: the parts nobody would miss must never stop the part everyone needs.
-- Safe to run on the live database: nothing here rewrites a table or holds a lock for more than a moment,
-- and if a lock can't be had in five seconds it gives up and can be run again.
set lock_timeout = '5s';
set statement_timeout = '60s';

-- 1. Saving a workout never depends on notifications. tg_notice() runs inside the same transaction as the workout, so any
--    error in it (a missing table, a full queue, the web-request add-on switched off) used to refuse the workout itself.
--    Now it is caught, noted in the log, and the workout is saved. It also won't wait more than two seconds for a lock.
create or replace function public.tg_notice() returns trigger language plpgsql security definer set search_path = public set lock_timeout = '2s' as $fn$
declare who text; owner uuid; ttl text; r record;
begin
  begin
    select coalesce(nullif(display_name, ''), 'Someone') into who from public.profiles where id = new.user_id;
    who := coalesce(who, 'Someone');
    if tg_table_name = 'group_members' then
      select name into ttl from public.groups where id = new.group_id;
      for r in select user_id from public.group_members where group_id = new.group_id and user_id <> new.user_id loop
        perform public.notify_user(r.user_id, 'join', who || ' joined ' || coalesce(ttl, 'your group'), 'Say hello on the Friends tab.', '#friends');
      end loop;
    elsif tg_table_name = 'reactions' then
      select user_id, title into owner, ttl from public.activities where id = new.activity_id;
      if owner is not null and owner <> new.user_id then perform public.notify_user(owner, 'react', who || ' reacted ' || new.emoji, coalesce(ttl, ''), '#friends'); end if;
    elsif tg_table_name = 'comments' then
      if new.activity_id is not null then
        select user_id, title into owner, ttl from public.activities where id = new.activity_id;
        if owner is not null and owner <> new.user_id then perform public.notify_user(owner, 'comment', who || ' commented on ' || coalesce(ttl, 'your workout'), new.body, '#friends'); end if;
      end if;
    elsif tg_table_name = 'activities' then
      if new.ended_at is not null and (tg_op = 'INSERT' or old.ended_at is null) and new.source <> 'import' and new.domain <> 'recovery' and new.started_at > now() - interval '1 day' then
        for r in select o.user_id, bool_and(m.detail_level = 'full') as full from public.group_members m
                 join public.group_members o on o.group_id = m.group_id and o.user_id <> m.user_id where m.user_id = new.user_id group by o.user_id loop
          perform public.notify_user(r.user_id, 'workout', who || ' finished a workout', case when r.full then new.title else '' end, '#friends');
        end loop;
      end if;
    end if;
  exception when others then
    raise warning 'notice for % skipped: % (%)', tg_table_name, sqlerrm, sqlstate;
  end;
  return new;
end $fn$;
revoke execute on function public.tg_notice() from public, anon, authenticated;

-- 2. When each scheduled job last started. The jobs' web addresses are public, so this keeps extra calls cheap and stops
--    two runs overlapping. Server-only.
create table if not exists public.job_runs (job text primary key, at timestamptz not null default now());
alter table public.job_runs enable row level security;
revoke all on public.job_runs from anon, authenticated;

-- 3. A transaction left open and doing nothing is closed after a minute, so it can't hold locks or a connection for good.
--    (Time limits on queries are already set by Supabase: 8 seconds for the app, 2 minutes for the server.)
do $do$ begin
  alter role postgres set idle_in_transaction_session_timeout = '60s';
  if exists (select 1 from pg_roles where rolname = 'authenticator') then alter role authenticator set idle_in_transaction_session_timeout = '30s'; end if;
exception when insufficient_privilege then raise notice 'role settings are managed by Supabase; left as they are';
end $do$;

reset lock_timeout;
reset statement_timeout;
