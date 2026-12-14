-- Tidy-ups from the Supabase advisor.
-- 1. auth.uid() inside a policy is worked out once per row. (select auth.uid()) is worked out once per query.
drop policy if exists activities_no_imports on public.activities;
create policy activities_no_imports on public.activities as restrictive for select to authenticated using (user_id = (select auth.uid()) or source <> 'import');
drop policy if exists notices_own_read on public.notices;
create policy notices_own_read on public.notices for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists notices_own_mark on public.notices;
create policy notices_own_mark on public.notices for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- 2. tg_notice() only ever runs from triggers. Nobody needs to be able to call it directly; the triggers keep working.
revoke execute on function public.tg_notice() from public, anon, authenticated;
