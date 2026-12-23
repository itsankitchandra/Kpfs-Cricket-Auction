-- ============================================================================
-- Workflow V2 Upgrade:
-- 1. Add 'roulette' role (Divya Shinde) + Captain Presence heartbeat
-- 2. Synced Casino Black & Red Roulette broadcast columns & RPCs
-- 3. All-Captains-Online readiness gate before Roulette spin / Auction start
-- 4. Unsold -> Re-open Roulette Next loop + Sold assignment
-- ============================================================================

-- 1. Allow 'roulette' role on profiles + track live last_seen_at presence
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('admin', 'user', 'roulette'));

alter table public.profiles
  add column if not exists last_seen_at timestamptz;

create or replace function public.is_roulette_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'roulette')
  );
$$;

-- Update handle_new_user trigger so 'roulette' role metadata is preserved too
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
    when (new.raw_user_meta_data->>'role') = 'roulette' then 'roulette'
    else 'user'
  end;

  insert into public.profiles (
    id, email, display_name, team_name, team_code, team_color, role, approved, total_purse, remaining_purse
  ) values (
    new.id,
    new.email,
    v_display,
    v_team,
    upper(left(regexp_replace(v_team, '[^a-zA-Z0-9]', '', 'g'), 4)),
    coalesce(new.raw_user_meta_data->>'team_color', '#0DC0E8'),
    v_role,
    true,
    1000000,
    1000000
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 2. Add Live Synced Roulette Columns to auction_state & auction_public_state
alter table public.auction_state
  add column if not exists roulette_spin_id uuid,
  add column if not exists roulette_player_id uuid references public.players(id) on delete set null,
  add column if not exists roulette_pocket_color text,
  add column if not exists roulette_slots jsonb default '[]'::jsonb,
  add column if not exists roulette_started_at timestamptz,
  add column if not exists roulette_open boolean not null default false;

alter table public.auction_public_state
  add column if not exists roulette_spin_id uuid,
  add column if not exists roulette_player_id uuid references public.players(id) on delete set null,
  add column if not exists roulette_pocket_color text,
  add column if not exists roulette_slots jsonb default '[]'::jsonb,
  add column if not exists roulette_started_at timestamptz,
  add column if not exists roulette_open boolean not null default false;

create or replace function public.sync_public_auction_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.auction_public_state (
    id, active_player_id, status, current_bid, bid_count,
    round_started_at, round_ends_at, paused_remaining_seconds, updated_at,
    roulette_spin_id, roulette_player_id, roulette_pocket_color, roulette_slots,
    roulette_started_at, roulette_open
  ) values (
    new.id, new.active_player_id, new.status, new.current_bid, new.bid_count,
    new.round_started_at, new.round_ends_at, new.paused_remaining_seconds, new.updated_at,
    new.roulette_spin_id, new.roulette_player_id, new.roulette_pocket_color, new.roulette_slots,
    new.roulette_started_at, new.roulette_open
  )
  on conflict (id) do update set
    active_player_id = excluded.active_player_id,
    status = excluded.status,
    current_bid = excluded.current_bid,
    bid_count = excluded.bid_count,
    round_started_at = excluded.round_started_at,
    round_ends_at = excluded.round_ends_at,
    paused_remaining_seconds = excluded.paused_remaining_seconds,
    updated_at = excluded.updated_at,
    roulette_spin_id = excluded.roulette_spin_id,
    roulette_player_id = excluded.roulette_player_id,
    roulette_pocket_color = excluded.roulette_pocket_color,
    roulette_slots = excluded.roulette_slots,
    roulette_started_at = excluded.roulette_started_at,
    roulette_open = excluded.roulette_open;
  return new;
end;
$$;

-- Sync current singleton row immediately
update public.auction_state set updated_at = now() where id = 1;

-- 3. Heartbeat & Captain Lobby Readiness RPCs
create or replace function public.heartbeat_presence()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return; end if;
  update public.profiles
  set last_seen_at = now()
  where id = auth.uid();
end;
$$;

create or replace function public.get_lobby_readiness()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total integer;
  v_active integer;
  v_captains jsonb;
begin
  select
    count(*)::integer,
    count(*) filter (where last_seen_at >= now() - interval '60 seconds')::integer
  into v_total, v_active
  from public.profiles
  where role = 'user' and approved = true;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'display_name', display_name,
        'team_name', team_name,
        'team_code', team_code,
        'team_color', team_color,
        'is_online', coalesce(last_seen_at >= now() - interval '60 seconds', false),
        'last_seen_at', last_seen_at
      )
      order by created_at asc
    ),
    '[]'::jsonb
  )
  into v_captains
  from public.profiles
  where role = 'user' and approved = true;

  return jsonb_build_object(
    'total_captains', coalesce(v_total, 0),
    'active_captains', coalesce(v_active, 0),
    'pending_captains', greatest(0, coalesce(v_total, 0) - coalesce(v_active, 0)),
    'all_ready', (coalesce(v_total, 0) > 0 and coalesce(v_active, 0) = coalesce(v_total, 0)),
    'captains', v_captains
  );
end;
$$;

-- 4. Synced Live Casino Black & Red Roulette Spin RPC (Roulette Handler or Admin)
create or replace function public.spin_casino_roulette(
  p_pocket_filter text default 'all',
  p_role_filter text default 'ALL',
  p_require_all_online boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_captains integer;
  v_active_captains integer;
  v_slots jsonb;
  v_slot_count integer;
  v_chosen jsonb;
  v_spin_id uuid;
begin
  if not public.is_roulette_or_admin() then
    raise exception 'Only Roulette Operator or Admin can spin the wheel';
  end if;

  if p_require_all_online then
    select
      count(*)::integer,
      count(*) filter (where last_seen_at >= now() - interval '60 seconds')::integer
    into v_total_captains, v_active_captains
    from public.profiles
    where role = 'user' and approved = true;

    if coalesce(v_total_captains, 0) = 0 then
      raise exception 'Invite Captains via Excel first before starting the auction';
    end if;

    if coalesce(v_active_captains, 0) < v_total_captains then
      raise exception 'Waiting for all Captains to join (%/% active on portal)', v_active_captains, v_total_captains;
    end if;
  end if;

  with numbered as (
    select
      p.id,
      p.name,
      p.role,
      p.tier,
      p.base_price,
      p.photo_url,
      p.matches,
      p.runs,
      p.wickets,
      row_number() over (order by p.created_at asc, p.id asc) as rn
    from public.players p
    where p.status in ('available', 'unsold')
      and (coalesce(p_role_filter, 'ALL') = 'ALL' or p.role = p_role_filter)
    limit 36
  ),
  colored as (
    select
      id, name, role, tier, base_price, photo_url, matches, runs, wickets,
      rn::integer as pocket_number,
      case when (rn % 2) = 1 then 'red' else 'black' end as pocket_color
    from numbered
  ),
  filtered as (
    select * from colored
    where p_pocket_filter = 'all' or pocket_color = p_pocket_filter
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', id,
          'name', name,
          'role', role,
          'tier', tier,
          'basePrice', base_price,
          'photoUrl', photo_url,
          'matches', matches,
          'runs', runs,
          'wickets', wickets,
          'pocketNumber', pocket_number,
          'pocketColor', pocket_color
        )
        order by pocket_number asc
      ),
      '[]'::jsonb
    )
  into v_slots
  from filtered;

  v_slot_count := jsonb_array_length(v_slots);
  if v_slot_count = 0 then
    raise exception 'No available players match this wheel filter';
  end if;

  v_chosen := v_slots -> floor(random() * v_slot_count)::integer;
  v_spin_id := gen_random_uuid();

  update public.auction_state
  set
    active_player_id = null,
    status = 'waiting',
    current_bid = 0,
    bid_count = 0,
    highest_bidder_id = null,
    round_started_at = null,
    round_ends_at = null,
    paused_remaining_seconds = null,
    roulette_spin_id = v_spin_id,
    roulette_player_id = (v_chosen->>'id')::uuid,
    roulette_pocket_color = v_chosen->>'pocketColor',
    roulette_slots = v_slots,
    roulette_started_at = now(),
    roulette_open = true,
    updated_at = now()
  where id = 1;

  return jsonb_build_object(
    'spin_id', v_spin_id,
    'player_id', v_chosen->>'id',
    'player_name', v_chosen->>'name',
    'pocket_color', v_chosen->>'pocketColor',
    'slot_count', v_slot_count
  );
end;
$$;

-- 5. Open Winning Roulette Player into Untimed Live Bidding (Idempotent after 2.6s spin)
create or replace function public.open_roulette_winner(p_spin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_player public.players%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_state from public.auction_state where id = 1 for update;
  if v_state.roulette_spin_id is distinct from p_spin_id then
    return jsonb_build_object('opened', false, 'reason', 'stale_spin');
  end if;

  if v_state.active_player_id = v_state.roulette_player_id and v_state.status in ('live', 'sold', 'unsold') then
    return jsonb_build_object('opened', false, 'reason', 'already_opened');
  end if;

  select * into v_player from public.players where id = v_state.roulette_player_id;
  if not found then
    return jsonb_build_object('opened', false, 'reason', 'player_missing');
  end if;

  if v_player.status = 'unsold' then
    update public.players set status = 'available' where id = v_player.id;
  end if;

  update public.auction_state
  set
    active_player_id = v_player.id,
    status = 'live',
    current_bid = v_player.base_price,
    bid_count = 0,
    highest_bidder_id = null,
    round_started_at = now(),
    round_ends_at = null,
    paused_remaining_seconds = null,
    roulette_open = false,
    updated_at = now()
  where id = 1;

  return jsonb_build_object('opened', true, 'player_id', v_player.id, 'player_name', v_player.name);
end;
$$;

-- 6. Admin: Mark Unsold OR Advance After Sold -> Re-Open Roulette for Roulette Handler
create or replace function public.admin_request_next_roulette(p_mark_unsold boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select * into v_state from public.auction_state where id = 1 for update;

  if p_mark_unsold and v_state.active_player_id is not null and v_state.status not in ('sold', 'unsold') then
    update public.players
    set status = 'unsold'
    where id = v_state.active_player_id;
  end if;

  update public.auction_state
  set
    active_player_id = null,
    status = 'waiting',
    current_bid = 0,
    bid_count = 0,
    highest_bidder_id = null,
    round_started_at = null,
    round_ends_at = null,
    paused_remaining_seconds = null,
    roulette_spin_id = null,
    roulette_player_id = null,
    roulette_pocket_color = null,
    roulette_slots = '[]'::jsonb,
    roulette_started_at = null,
    roulette_open = true,
    updated_at = now()
  where id = 1;
end;
$$;

-- 7. Roulette Operator Snapshot (Strict Privacy: NEVER exposes admin highest_bidder_id or captain emails)
create or replace function public.get_roulette_operator_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_base jsonb;
  v_readiness jsonb;
begin
  if not public.is_roulette_or_admin() then
    raise exception 'Roulette Operator or Admin access required';
  end if;

  v_base := public.get_public_broadcast_snapshot();
  v_readiness := public.get_lobby_readiness();
  return v_base || jsonb_build_object('readiness', v_readiness);
end;
$$;

grant execute on function public.heartbeat_presence() to authenticated;
grant execute on function public.get_lobby_readiness() to anon, authenticated;
grant execute on function public.spin_casino_roulette(text, text, boolean) to authenticated;
grant execute on function public.open_roulette_winner(uuid) to authenticated;
grant execute on function public.admin_request_next_roulette(boolean) to authenticated;
grant execute on function public.get_roulette_operator_snapshot() to authenticated;
