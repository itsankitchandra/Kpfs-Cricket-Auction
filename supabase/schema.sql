-- ============================================================================
-- KPFS PREMIERE LEAGUE 2027 - LIVE CRICKET PLAYER AUCTION
-- Supabase Postgres Schema, Strict RLS Policies & Atomic Bidding RPCs
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  display_name text not null,
  team_name text not null,
  team_code text not null default 'TEAM',
  team_color text not null default '#0DC0E8',
  role text not null check (role in ('admin', 'user')) default 'user',
  approved boolean not null default true,
  total_purse numeric not null default 1000000 check (total_purse >= 0),
  remaining_purse numeric not null default 1000000 check (remaining_purse >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role text not null check (role in ('Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper')),
  tier text not null default 'Set 1',
  country text default 'India',
  base_price numeric not null default 500 check (base_price >= 0),
  matches integer not null default 0 check (matches >= 0),
  runs integer not null default 0 check (runs >= 0),
  wickets integer not null default 0 check (wickets >= 0),
  strike_rate numeric not null default 0 check (strike_rate >= 0),
  economy numeric not null default 0 check (economy >= 0),
  photo_url text,
  status text not null check (status in ('available', 'sold', 'unsold')) default 'available',
  sold_to_user_id uuid references public.profiles(id) on delete set null,
  sold_price numeric,
  sold_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.auction_settings (
  id integer primary key default 1 check (id = 1),
  auction_name text not null default 'KPFS PREMIERE LEAGUE 2027',
  currency_label text not null default '₹',
  timer_duration integer not null default 30 check (timer_duration >= 5),
  auto_reset_last_5s boolean not null default true,
  auto_reset_seconds integer not null default 10 check (auto_reset_seconds >= 3),
  default_base_price numeric not null default 500 check (default_base_price >= 0),
  slabs jsonb not null default '[
    {"id":"s1","upTo":1000,"increment":100},
    {"id":"s2","upTo":10000,"increment":500},
    {"id":"s3","upTo":null,"increment":1000}
  ]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Private Admin-only authoritative auction state (contains highest_bidder_id)
create table if not exists public.auction_state (
  id integer primary key default 1 check (id = 1),
  active_player_id uuid references public.players(id) on delete set null,
  status text not null check (status in ('waiting', 'live', 'paused', 'sold', 'unsold')) default 'waiting',
  current_bid numeric not null default 0 check (current_bid >= 0),
  bid_count integer not null default 0 check (bid_count >= 0),
  highest_bidder_id uuid references public.profiles(id) on delete set null,
  round_started_at timestamptz,
  round_ends_at timestamptz,
  paused_remaining_seconds integer,
  updated_at timestamptz not null default now()
);

-- Public Anonymous auction state synced to Bidders via Realtime (ZERO bidder identity fields)
create table if not exists public.auction_public_state (
  id integer primary key default 1 check (id = 1),
  active_player_id uuid references public.players(id) on delete set null,
  status text not null check (status in ('waiting', 'live', 'paused', 'sold', 'unsold')) default 'waiting',
  current_bid numeric not null default 0,
  bid_count integer not null default 0,
  round_started_at timestamptz,
  round_ends_at timestamptz,
  paused_remaining_seconds integer,
  updated_at timestamptz not null default now()
);

create table if not exists public.bids (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric not null check (amount > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_bids_player_created on public.bids(player_id, created_at desc);
create index if not exists idx_players_status on public.players(status);

-- Seed singleton rows
insert into public.auction_settings (id) values (1) on conflict (id) do nothing;
insert into public.auction_state (id) values (1) on conflict (id) do nothing;
insert into public.auction_public_state (id) values (1) on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 2. HELPER FUNCTIONS & TRIGGERS
-- ----------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- Keep auction_public_state automatically mirrored WITHOUT highest_bidder_id
create or replace function public.sync_public_auction_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.auction_public_state (
    id, active_player_id, status, current_bid, bid_count,
    round_started_at, round_ends_at, paused_remaining_seconds, updated_at
  ) values (
    new.id, new.active_player_id, new.status, new.current_bid, new.bid_count,
    new.round_started_at, new.round_ends_at, new.paused_remaining_seconds, new.updated_at
  )
  on conflict (id) do update set
    active_player_id = excluded.active_player_id,
    status = excluded.status,
    current_bid = excluded.current_bid,
    bid_count = excluded.bid_count,
    round_started_at = excluded.round_started_at,
    round_ends_at = excluded.round_ends_at,
    paused_remaining_seconds = excluded.paused_remaining_seconds,
    updated_at = excluded.updated_at;
  return new;
end;
$$;

drop trigger if exists trg_sync_public_auction_state on public.auction_state;
create trigger trg_sync_public_auction_state
after insert or update on public.auction_state
for each row execute function public.sync_public_auction_state();

-- Automatically create profile on Supabase Auth signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_display text;
  v_team text;
  v_role text;
begin
  v_display := coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1));
  v_team := coalesce(new.raw_user_meta_data->>'team_name', v_display || ' XI');
  v_role := case
    when (new.raw_user_meta_data->>'role') = 'admin' then 'admin'
    else 'user'
  end;

  insert into public.profiles (
    id, email, display_name, team_name, team_code, role, approved, total_purse, remaining_purse
  ) values (
    new.id,
    new.email,
    v_display,
    v_team,
    upper(coalesce(nullif(left(regexp_replace(v_team, '[^a-zA-Z0-9]', '', 'g'), 4), ''), 'TEAM')),
    v_role,
    true,
    1000000,
    1000000
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Compute dynamic bid increment from auction_settings.slabs
create or replace function public.compute_next_increment(p_current_bid numeric, p_slabs jsonb)
returns numeric
language plpgsql
immutable
as $$
declare
  v_slab record;
begin
  for v_slab in
    select
      (elem->>'upTo')::numeric as up_to,
      (elem->>'increment')::numeric as inc
    from jsonb_array_elements(p_slabs) as elem
    order by (elem->>'upTo') is null asc, (elem->>'upTo')::numeric asc
  loop
    if v_slab.up_to is null or p_current_bid < v_slab.up_to then
      return greatest(1, v_slab.inc);
    end if;
  end loop;
  return 100;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (STRICT ANONYMITY FOR USER ROLE)
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.players enable row level security;
alter table public.auction_settings enable row level security;
alter table public.auction_state enable row level security;
alter table public.auction_public_state enable row level security;
alter table public.bids enable row level security;

-- PROFILES: Admins see all; Users ONLY see their own profile row
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
for select to authenticated
using (public.is_admin() or auth.uid() = id);

drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_admin" on public.profiles
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

-- PLAYERS: Admins see full pool; Users ONLY see active live stage player or players they personally won
drop policy if exists "players_select" on public.players;
create policy "players_select" on public.players
for select to authenticated
using (
  public.is_admin()
  or id = (select active_player_id from public.auction_public_state where id = 1)
  or sold_to_user_id = auth.uid()
);

drop policy if exists "players_admin_write" on public.players;
create policy "players_admin_write" on public.players
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- AUCTION SETTINGS: Readable by all authenticated users, writable only by admin
drop policy if exists "settings_select" on public.auction_settings;
create policy "settings_select" on public.auction_settings
for select to authenticated
using (true);

drop policy if exists "settings_admin_write" on public.auction_settings;
create policy "settings_admin_write" on public.auction_settings
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- AUCTION STATE (PRIVATE WITH HIGHEST_BIDDER_ID): Admin ONLY
drop policy if exists "auction_state_admin_only" on public.auction_state;
create policy "auction_state_admin_only" on public.auction_state
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- AUCTION PUBLIC STATE (ANONYMOUS): Readable by all authenticated users
drop policy if exists "auction_public_state_read" on public.auction_public_state;
create policy "auction_public_state_read" on public.auction_public_state
for select to authenticated
using (true);

-- BIDS: Admins see all bids; Users ONLY see their own bids
drop policy if exists "bids_select" on public.bids;
create policy "bids_select" on public.bids
for select to authenticated
using (public.is_admin() or user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 4. ATOMIC POSTGRES RPC FUNCTIONS (PREVENT RACE CONDITIONS)
-- ----------------------------------------------------------------------------

-- Returns caller's personal bid status without exposing any other bidder's identity
create or replace function public.get_my_bid_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_profile public.profiles%rowtype;
  v_is_highest boolean := false;
  v_did_win boolean := false;
begin
  select * into v_state from public.auction_state where id = 1;
  select * into v_profile from public.profiles where id = auth.uid();

  if v_state.highest_bidder_id = auth.uid() then
    v_is_highest := (v_state.status in ('live', 'paused'));
    v_did_win := (v_state.status = 'sold');
  end if;

  return jsonb_build_object(
    'is_highest_bidder', v_is_highest,
    'did_i_win', v_did_win,
    'remaining_purse', coalesce(v_profile.remaining_purse, 0),
    'server_now', now()
  );
end;
$$;

-- Atomic bid placement with row-level lock
create or replace function public.place_bid(p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_settings public.auction_settings%rowtype;
  v_profile public.profiles%rowtype;
  v_player public.players%rowtype;
  v_min_required numeric;
  v_next_ends_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_state from public.auction_state where id = 1 for update;
  select * into v_settings from public.auction_settings where id = 1;
  select * into v_profile from public.profiles where id = auth.uid() for update;

  if not found or v_profile.approved = false then
    raise exception 'Account is not approved to bid';
  end if;

  if v_state.status <> 'live' or v_state.active_player_id is null then
    raise exception 'Bidding is not currently live';
  end if;

  if v_state.round_ends_at is not null and now() >= v_state.round_ends_at then
    raise exception 'Bidding timer has expired';
  end if;

  if v_state.highest_bidder_id = auth.uid() then
    raise exception 'You are already the highest bidder';
  end if;

  select * into v_player from public.players where id = v_state.active_player_id;
  if not found or v_player.status <> 'available' then
    raise exception 'Active player is no longer available';
  end if;

  if v_state.bid_count = 0 then
    v_min_required := v_player.base_price;
  else
    v_min_required := v_state.current_bid + public.compute_next_increment(v_state.current_bid, v_settings.slabs);
  end if;

  if p_amount < v_min_required then
    raise exception 'Bid must be at least %', v_min_required;
  end if;

  if p_amount > v_profile.remaining_purse then
    raise exception 'Insufficient remaining purse';
  end if;

  v_next_ends_at := v_state.round_ends_at;
  if v_settings.auto_reset_last_5s and v_state.round_ends_at is not null then
    if (v_state.round_ends_at - now()) <= interval '5 seconds' then
      v_next_ends_at := greatest(v_state.round_ends_at, now() + make_interval(secs => v_settings.auto_reset_seconds));
    end if;
  end if;

  insert into public.bids (player_id, user_id, amount)
  values (v_player.id, auth.uid(), p_amount);

  update public.auction_state
  set
    current_bid = p_amount,
    bid_count = v_state.bid_count + 1,
    highest_bidder_id = auth.uid(),
    round_ends_at = v_next_ends_at,
    updated_at = now()
  where id = 1;

  return jsonb_build_object(
    'ok', true,
    'current_bid', p_amount,
    'round_ends_at', v_next_ends_at
  );
end;
$$;

-- Atomic settlement when timer hits 0 (idempotent)
create or replace function public.finalize_expired_round()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
begin
  select * into v_state from public.auction_state where id = 1 for update;

  if v_state.status <> 'live' then
    return jsonb_build_object('settled', false, 'status', v_state.status);
  end if;

  if v_state.round_ends_at is not null and now() < v_state.round_ends_at and not public.is_admin() then
    return jsonb_build_object('settled', false, 'status', 'still_live');
  end if;

  if v_state.bid_count > 0 and v_state.highest_bidder_id is not null then
    update public.profiles
    set remaining_purse = greatest(0, remaining_purse - v_state.current_bid)
    where id = v_state.highest_bidder_id;

    update public.players
    set
      status = 'sold',
      sold_to_user_id = v_state.highest_bidder_id,
      sold_price = v_state.current_bid,
      sold_at = now()
    where id = v_state.active_player_id;

    update public.auction_state
    set status = 'sold', updated_at = now()
    where id = 1;

    return jsonb_build_object('settled', true, 'verdict', 'sold', 'price', v_state.current_bid);
  else
    update public.players
    set status = 'unsold', sold_to_user_id = null, sold_price = null, sold_at = null
    where id = v_state.active_player_id;

    update public.auction_state
    set status = 'unsold', highest_bidder_id = null, updated_at = now()
    where id = 1;

    return jsonb_build_object('settled', true, 'verdict', 'unsold');
  end if;
end;
$$;

-- Admin: Push a player live to all screens
create or replace function public.admin_push_player(p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player public.players%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;

  select * into v_player from public.players where id = p_player_id;
  if not found then raise exception 'Player not found'; end if;

  if v_player.status = 'unsold' then
    update public.players set status = 'available' where id = p_player_id;
  end if;

  update public.auction_state
  set
    active_player_id = p_player_id,
    status = 'waiting',
    current_bid = v_player.base_price,
    bid_count = 0,
    highest_bidder_id = null,
    round_started_at = null,
    round_ends_at = null,
    paused_remaining_seconds = null,
    updated_at = now()
  where id = 1;
end;
$$;

-- Admin: Start bidding countdown
create or replace function public.admin_start_bidding()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_settings public.auction_settings%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_state from public.auction_state where id = 1 for update;
  select * into v_settings from public.auction_settings where id = 1;

  if v_state.active_player_id is null then raise exception 'No player pushed to stage'; end if;

  update public.auction_state
  set
    status = 'live',
    round_started_at = now(),
    round_ends_at = now() + make_interval(secs => v_settings.timer_duration),
    paused_remaining_seconds = null,
    updated_at = now()
  where id = 1;
end;
$$;

-- Admin: Pause / Resume bidding
create or replace function public.admin_pause_bidding()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_rem integer;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_state from public.auction_state where id = 1 for update;
  if v_state.status <> 'live' then return; end if;

  v_rem := greatest(1, ceil(extract(epoch from (v_state.round_ends_at - now())))::integer);
  update public.auction_state
  set
    status = 'paused',
    paused_remaining_seconds = v_rem,
    round_ends_at = null,
    updated_at = now()
  where id = 1;
end;
$$;

create or replace function public.admin_resume_bidding()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_settings public.auction_settings%rowtype;
  v_rem integer;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_state from public.auction_state where id = 1 for update;
  select * into v_settings from public.auction_settings where id = 1;
  if v_state.status <> 'paused' then return; end if;

  v_rem := coalesce(v_state.paused_remaining_seconds, v_settings.timer_duration);
  update public.auction_state
  set
    status = 'live',
    round_ends_at = now() + make_interval(secs => v_rem),
    paused_remaining_seconds = null,
    updated_at = now()
  where id = 1;
end;
$$;

-- Admin: Undo last bid
create or replace function public.admin_undo_last_bid()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_player public.players%rowtype;
  v_last_bid public.bids%rowtype;
  v_prev_bid public.bids%rowtype;
  v_count integer;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_state from public.auction_state where id = 1 for update;
  if v_state.active_player_id is null or v_state.status not in ('live', 'paused') then
    raise exception 'Cannot undo in current stage state';
  end if;

  select * into v_player from public.players where id = v_state.active_player_id;
  select * into v_last_bid from public.bids
  where player_id = v_state.active_player_id
  order by created_at desc limit 1;

  if not found then
    raise exception 'No bids to undo';
  end if;

  delete from public.bids where id = v_last_bid.id;

  select count(*) into v_count from public.bids where player_id = v_state.active_player_id;
  select * into v_prev_bid from public.bids
  where player_id = v_state.active_player_id
  order by created_at desc limit 1;

  update public.auction_state
  set
    current_bid = coalesce(v_prev_bid.amount, v_player.base_price),
    bid_count = v_count,
    highest_bidder_id = v_prev_bid.user_id,
    updated_at = now()
  where id = 1;
end;
$$;

-- Admin: Revert a mistakenly sold player and refund purse
create or replace function public.admin_revert_sold_player(p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player public.players%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_player from public.players where id = p_player_id for update;
  if not found or v_player.status <> 'sold' or v_player.sold_to_user_id is null then
    return;
  end if;

  update public.profiles
  set remaining_purse = least(total_purse, remaining_purse + coalesce(v_player.sold_price, 0))
  where id = v_player.sold_to_user_id;

  update public.players
  set status = 'available', sold_to_user_id = null, sold_price = null, sold_at = null
  where id = p_player_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. EXPLICIT SCHEMA, TABLE & RPC GRANTS (RLS ENFORCES ROW/ROLE ACCESS)
-- ----------------------------------------------------------------------------

grant usage on schema public to anon, authenticated, service_role;

grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant all privileges on all functions in schema public to service_role;

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.players to authenticated;
grant select, insert, update, delete on public.auction_settings to authenticated;
grant select, insert, update, delete on public.auction_state to authenticated;
grant select on public.auction_public_state to authenticated;
grant select on public.bids to authenticated;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.compute_next_increment(numeric, jsonb) to authenticated;
grant execute on function public.get_my_bid_status() to authenticated;
grant execute on function public.place_bid(numeric) to authenticated;
grant execute on function public.finalize_expired_round() to authenticated;
grant execute on function public.admin_push_player(uuid) to authenticated;
grant execute on function public.admin_start_bidding() to authenticated;
grant execute on function public.admin_pause_bidding() to authenticated;
grant execute on function public.admin_resume_bidding() to authenticated;
grant execute on function public.admin_undo_last_bid() to authenticated;
grant execute on function public.admin_revert_sold_player(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. ENABLE SUPABASE REALTIME
-- ----------------------------------------------------------------------------

alter publication supabase_realtime add table public.auction_public_state;
alter publication supabase_realtime add table public.auction_state;
alter publication supabase_realtime add table public.players;
alter publication supabase_realtime add table public.bids;
alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.auction_settings;
