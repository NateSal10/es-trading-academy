-- ShadowWick database. Paste the whole file into Supabase > SQL Editor and press Run.
--
-- Safe to run again at any time: it creates what is missing, replaces the access rules, and never
-- removes anyone's data. It ends with a table of checks, and every row should say "ok".

begin;

-- ── Tables: one row per person in each ───────────────────────────────────────
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  indicators jsonb, smc_layers jsonb, sessions jsonb, drawings jsonb,
  magnet_enabled boolean, br_strategy boolean,
  updated_at timestamptz default now()
);
create table if not exists public.accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  starting_balance numeric, balance numeric, peak_balance numeric, daily_pnl jsonb,
  updated_at timestamptz default now()
);
create table if not exists public.paper_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  starting_balance numeric, balance numeric, trades jsonb,
  updated_at timestamptz default now()
);

-- ── Who can see what: you, and only your own row ─────────────────────────────
do $$
declare
  t text;
  p record;
begin
  foreach t in array array['user_settings', 'accounts', 'paper_accounts'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Rules add up, so one loose rule left over from earlier would undo the rest. Start clean.
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('create policy "Only your own row" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);

    -- Deleting a person takes their row along, and nobody can write a row for someone who is gone.
    if not exists (
      select 1 from pg_constraint where conrelid = format('public.%I', t)::regclass and contype = 'f' and confrelid = 'auth.users'::regclass and confdeltype = 'c'
    ) then
      execute format('alter table public.%I add constraint %I foreign key (user_id) references auth.users (id) on delete cascade not valid', t, t || '_person');
    end if;
  end loop;

  -- Left over from an earlier version. The app doesn't use them, so nobody can reach them from
  -- outside. What is in them stays where it is.
  foreach t in array array['journal_trades', 'quiz_history'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;

-- ── Room for about ten thousand trades each, so one person can't fill the database ──
alter table public.paper_accounts drop constraint if exists paper_accounts_size;
alter table public.paper_accounts add constraint paper_accounts_size check (octet_length(trades::text) <= 5000000) not valid;
alter table public.accounts drop constraint if exists accounts_size;
alter table public.accounts add constraint accounts_size check (octet_length(daily_pnl::text) <= 1000000) not valid;
alter table public.user_settings drop constraint if exists user_settings_size;
alter table public.user_settings add constraint user_settings_size check (
  octet_length(concat(indicators::text, smc_layers::text, sessions::text, drawings::text)) <= 1000000
) not valid;

-- ── "Delete my account" in the app ───────────────────────────────────────────
-- Takes no name or id, so there is no way to ask it to delete anyone but yourself.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t text;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  foreach t in array array['user_settings', 'accounts', 'paper_accounts', 'journal_trades', 'quiz_history'] loop
    if to_regclass('public.' || t) is not null then
      execute format('delete from public.%I where user_id = $1', t) using me;
    end if;
  end loop;
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;

-- Tell the API about the new function.
notify pgrst, 'reload schema';

-- ── Checks ───────────────────────────────────────────────────────────────────
-- Reads each table as a signed-in stranger who has no row, and as someone not signed in at all.
create or replace function pg_temp.checks() returns table (what text, result text) language plpgsql as $$
declare
  t text;
  n bigint;
begin
  foreach t in array array['user_settings', 'accounts', 'paper_accounts', 'journal_trades', 'quiz_history'] loop
    continue when to_regclass('public.' || t) is null;
    what := t || ': another signed-in person';
    begin
      perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000000","role":"authenticated"}', true);
      set local role authenticated;
      execute format('select count(*) from public.%I', t) into n;
      reset role;
      result := case when n = 0 then 'ok, sees nothing' else 'PROBLEM: sees ' || n || ' rows' end;
    exception when insufficient_privilege then
      reset role;
      result := 'ok, refused';
    end;
    return next;
    what := t || ': someone not signed in';
    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      set local role anon;
      execute format('select count(*) from public.%I', t) into n;
      reset role;
      result := case when n = 0 then 'ok, sees nothing' else 'PROBLEM: sees ' || n || ' rows' end;
    exception when insufficient_privilege then
      reset role;
      result := 'ok, refused';
    end;
    return next;
  end loop;
  what := 'Any other table without access rules';
  select string_agg(c.relname, ', ') into result from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity;
  result := coalesce('PROBLEM: ' || result, 'ok, none');
  return next;
end $$;
select * from pg_temp.checks();
