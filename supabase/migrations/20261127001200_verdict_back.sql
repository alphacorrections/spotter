-- A set logged in the first week back after an easy week is marked "back" instead of "down".
-- The check on efforts.verdict did not allow it, so those sessions could not sync.
alter table public.efforts drop constraint if exists efforts_verdict_check;
alter table public.efforts add constraint efforts_verdict_check
  check (verdict = any (array['first', 'beat', 'held', 'big_jump', 'down', 'back']));
