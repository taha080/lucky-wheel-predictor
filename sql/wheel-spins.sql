-- Lucky Wheel Predictor — wheel_spins table.
-- Run this ONCE in the Supabase dashboard SQL editor for project
-- alqqhzbgcodgdbbcrinm (same project as Lucky Race Predictor).
-- Until it is run, the app saves spins on the device only and offers
-- a one-tap sync afterwards. Safe to re-run (IF NOT EXISTS / DROP
-- POLICY IF EXISTS guards).

create table if not exists public.wheel_spins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  number int not null check (number >= 0 and number <= 27),
  source text not null default 'live'
    check (source in ('live', 'seed', 'import')),
  created_at timestamptz not null default now()
);

create index if not exists wheel_spins_user_created_idx
  on public.wheel_spins (user_id, created_at, id);

alter table public.wheel_spins enable row level security;

-- Each user sees / edits ONLY their own spins (same pattern as races).
drop policy if exists "wheel_spins_select_own" on public.wheel_spins;
create policy "wheel_spins_select_own"
  on public.wheel_spins for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "wheel_spins_insert_own" on public.wheel_spins;
create policy "wheel_spins_insert_own"
  on public.wheel_spins for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "wheel_spins_delete_own" on public.wheel_spins;
create policy "wheel_spins_delete_own"
  on public.wheel_spins for delete
  to authenticated
  using (user_id = auth.uid());
