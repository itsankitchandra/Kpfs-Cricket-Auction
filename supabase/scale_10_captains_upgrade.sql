-- ============================================================================
-- Multi-Captain (10+) & Unlimited-Players Scaling, Concurrency & Sync Upgrade
-- ============================================================================

-- 1. Team Logo Column & Composite Indexes for Zero-Latency Queries at Scale
alter table public.profiles
  add column if not exists team_logo_url text;

create index if not exists idx_players_sold_user_status
  on public.players (sold_to_user_id)
  where status = 'sold' and sold_to_user_id is not null;

create index if not exists idx_players_status_tier_created
  on public.players (status, tier asc, created_at asc);

create index if not exists idx_profiles_role_approved_created
  on public.profiles (role, approved, created_at asc);

create index if not exists idx_bids_user_id
  on public.bids (user_id, created_at desc);

-- 2. Resilient 75s Presence Window for 10+ Concurrent Captains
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
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  select
    count(*)::integer,
    count(*) filter (where last_seen_at >= now() - interval '75 seconds')::integer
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
        'is_online', coalesce(last_seen_at >= now() - interval '75 seconds', false),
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

revoke all on function public.get_lobby_readiness() from public, anon;
grant execute on function public.get_lobby_readiness() to authenticated, service_role;

-- 3. Optimize Public Broadcast Snapshot (single-pass squad counts for 10+ teams + unlimited players)
create or replace function public.get_public_broadcast_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_settings public.auction_settings%rowtype;
  v_pub public.auction_public_state%rowtype;
  v_player public.players%rowtype;
  v_total integer;
  v_avail integer;
  v_sold integer;
  v_unsold integer;
  v_teams jsonb;
  v_players jsonb;
begin
  select * into v_settings from public.auction_settings where id = 1;
  select * into v_pub from public.auction_public_state where id = 1;

  select
    count(*),
    count(*) filter (where status = 'available'),
    count(*) filter (where status = 'sold'),
    count(*) filter (where status = 'unsold')
  into v_total, v_avail, v_sold, v_unsold
  from public.players;

  if v_pub.active_player_id is not null then
    select * into v_player from public.players where id = v_pub.active_player_id;
  end if;

  with team_counts as (
    select
      sold_to_user_id as user_id,
      count(*)::integer as squad_count
    from public.players
    where status = 'sold' and sold_to_user_id is not null
    group by sold_to_user_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pr.id,
        'team_name', pr.team_name,
        'team_code', pr.team_code,
        'team_color', pr.team_color,
        'team_logo_url', pr.team_logo_url,
        'captain_name', pr.display_name,
        'total_purse', pr.total_purse,
        'remaining_purse', pr.remaining_purse,
        'squad_count', coalesce(tc.squad_count, 0)
      )
      order by pr.created_at asc
    ),
    '[]'::jsonb
  )
  into v_teams
  from public.profiles pr
  left join team_counts tc on tc.user_id = pr.id
  where pr.role = 'user' and pr.approved = true;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pl.id,
        'name', pl.name,
        'employee_id', pl.employee_id,
        'role', pl.role,
        'category', coalesce(pl.category, 'Boys'),
        'tier', pl.tier,
        'country', pl.country,
        'base_price', pl.base_price,
        'matches', pl.matches,
        'runs', pl.runs,
        'wickets', pl.wickets,
        'strike_rate', pl.strike_rate,
        'economy', pl.economy,
        'photo_url', case
          when pl.id = v_pub.active_player_id or octet_length(pl.photo_url) <= 2048
            then pl.photo_url
          else null
        end,
        'photo_bytes', coalesce(octet_length(pl.photo_url), 0),
        'status', pl.status,
        'sold_to_user_id', case when pl.status = 'sold' then pl.sold_to_user_id else null end,
        'sold_price', case when pl.status = 'sold' then pl.sold_price else null end,
        'sold_at', case when pl.status = 'sold' then pl.sold_at else null end
      )
      order by pl.tier asc, pl.created_at asc
    ),
    '[]'::jsonb
  )
  into v_players
  from public.players pl;

  return jsonb_build_object(
    'settings', to_jsonb(v_settings),
    'stage', to_jsonb(v_pub),
    'active_player', case
      when v_player.id is not null then
        jsonb_build_object(
          'id', v_player.id,
          'name', v_player.name,
          'employee_id', v_player.employee_id,
          'role', v_player.role,
          'category', coalesce(v_player.category, 'Boys'),
          'tier', v_player.tier,
          'country', v_player.country,
          'base_price', v_player.base_price,
          'matches', v_player.matches,
          'runs', v_player.runs,
          'wickets', v_player.wickets,
          'strike_rate', v_player.strike_rate,
          'economy', v_player.economy,
          'photo_url', v_player.photo_url,
          'photo_bytes', coalesce(octet_length(v_player.photo_url), 0),
          'status', v_player.status,
          'sold_to_user_id', case when v_player.status = 'sold' then v_player.sold_to_user_id else null end,
          'sold_price', case when v_player.status = 'sold' then v_player.sold_price else null end
        )
      else null
    end,
    'counts', jsonb_build_object(
      'total', coalesce(v_total, 0),
      'available', coalesce(v_avail, 0),
      'sold', coalesce(v_sold, 0),
      'unsold', coalesce(v_unsold, 0)
    ),
    'teams', v_teams,
    'players', v_players
  );
end;
$$;

revoke all on function public.get_public_broadcast_snapshot() from public;
grant execute on function public.get_public_broadcast_snapshot() to anon, authenticated, service_role;

-- 4. Consistent place_bid() Lock Ordering & Role Check for 10+ Concurrent Bidders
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
  v_calc record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_state from public.auction_state where id = 1 for update;
  select * into v_settings from public.auction_settings where id = 1;
  select * into v_profile from public.profiles where id = auth.uid() for update;

  if not found or v_profile.approved = false or v_profile.role <> 'user' then
    raise exception 'Captain account is not approved to bid';
  end if;

  if v_state.status <> 'live' or v_state.active_player_id is null then
    raise exception 'Bidding is not currently live';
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
    raise exception 'Bid already moved! Minimum bid is now %', v_min_required;
  end if;

  select * into v_calc
  from public.compute_team_category_max_bid(auth.uid(), coalesce(v_player.category, 'Boys'));

  if v_calc.total_bought >= v_calc.squad_size then
    raise exception 'Squad is already full (%/% players)', v_calc.total_bought, v_calc.squad_size;
  end if;

  if v_calc.is_category_full then
    raise exception '% slots are already full (%/%). Cannot bid on another % player',
      coalesce(v_player.category, 'Boys'), v_calc.category_bought, v_calc.category_slots, coalesce(v_player.category, 'Boys');
  end if;

  if p_amount > v_calc.max_bid_allowed then
    raise exception 'Can''t bid more than Bid limit (% max allowed after reserving % for remaining unfilled slots)',
      v_calc.max_bid_allowed, v_calc.required_reserve;
  end if;

  insert into public.bids (player_id, user_id, amount)
  values (v_player.id, auth.uid(), p_amount);

  update public.auction_state
  set
    current_bid = p_amount,
    bid_count = v_state.bid_count + 1,
    highest_bidder_id = auth.uid(),
    round_started_at = coalesce(v_state.round_started_at, now()),
    round_ends_at = null,
    updated_at = now()
  where id = 1;

  return jsonb_build_object(
    'ok', true,
    'current_bid', p_amount,
    'bid_count', v_state.bid_count + 1,
    'max_bid_allowed', v_calc.max_bid_allowed
  );
end;
$$;

grant execute on function public.place_bid(numeric) to authenticated, service_role;

-- 5. Safe return_to_roulette_after_verdict & spin_casino_roulette (75s presence window, 20-player spin from unlimited pool)
create or replace function public.return_to_roulette_after_verdict(p_player_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_state public.auction_state%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select role into v_role from public.profiles where id = v_uid;
  if v_role not in ('admin', 'roulette', 'user') then
    raise exception 'Unauthorized role.';
  end if;

  select * into v_state from public.auction_state where id = 1 for update;

  if v_state.status not in ('sold', 'unsold') then
    return false;
  end if;

  if p_player_id is not null and v_state.active_player_id is distinct from p_player_id then
    return false;
  end if;

  if v_state.updated_at is not null and now() < (v_state.updated_at + interval '2.5 seconds') then
    return false;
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
    roulette_open = true,
    roulette_spin_id = null,
    roulette_player_id = null,
    roulette_pocket_color = null,
    roulette_slots = '[]'::jsonb,
    roulette_started_at = null,
    updated_at = now()
  where id = 1;

  return true;
end;
$$;

revoke all on function public.return_to_roulette_after_verdict(uuid) from public, anon;
grant execute on function public.return_to_roulette_after_verdict(uuid) to authenticated, service_role;

drop function if exists public.spin_casino_roulette(text, text, boolean);
create or replace function public.spin_casino_roulette(
  p_pocket_filter text default 'all',
  p_role_filter text default 'ALL',
  p_require_all_online boolean default true,
  p_slot_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_captains integer;
  v_active_captains integer;
  v_has_fresh boolean := false;
  v_target_status text := 'available';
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
      count(*) filter (where last_seen_at >= now() - interval '75 seconds')::integer
    into v_total_captains, v_active_captains
    from public.profiles
    where role = 'user' and approved = true;

    if coalesce(v_total_captains, 0) = 0 then
      raise exception 'Invite Captains first before starting the auction';
    end if;

    if coalesce(v_active_captains, 0) < v_total_captains then
      raise exception 'Waiting for all Captains to join (%/% active on portal)', v_active_captains, v_total_captains;
    end if;
  end if;

  select exists(
    select 1
    from public.players p
    where p.status = 'available'
      and (coalesce(p_role_filter, 'ALL') = 'ALL' or p.role = p_role_filter)
  )
  into v_has_fresh;

  v_target_status := case when v_has_fresh then 'available' else 'unsold' end;

  if p_slot_ids is not null and coalesce(array_length(p_slot_ids, 1), 0) > 0 then
    with ordered_req as (
      select u.id, u.ord
      from unnest(p_slot_ids) with ordinality as u(id, ord)
    ),
    matched as (
      select
        p.id, p.name, p.role, p.tier, p.base_price, p.photo_url, p.matches, p.runs, p.wickets,
        row_number() over (order by o.ord asc) as rn
      from ordered_req o
      join public.players p on p.id = o.id
      where p.status = v_target_status
        and (coalesce(p_role_filter, 'ALL') = 'ALL' or p.role = p_role_filter)
      limit 20
    ),
    colored as (
      select
        id, name, role, tier, base_price, photo_url, matches, runs, wickets,
        rn::integer as pocket_number,
        case when p_pocket_filter = 'black' then 'black'
             when p_pocket_filter = 'red' then 'red'
             when (rn % 2) = 1 then 'red' else 'black' end as pocket_color
      from matched
    )
    select coalesce(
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
    from colored;
  else
    v_slots := '[]'::jsonb;
  end if;

  if coalesce(jsonb_array_length(v_slots), 0) = 0 then
    with sampled as (
      select
        p.id, p.name, p.role, p.tier, p.base_price, p.photo_url, p.matches, p.runs, p.wickets
      from public.players p
      where p.status = v_target_status
        and (coalesce(p_role_filter, 'ALL') = 'ALL' or p.role = p_role_filter)
      order by random()
      limit 20
    ),
    numbered as (
      select s.*, row_number() over () as rn
      from sampled s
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
  end if;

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
    'player_id', (v_chosen->>'id')::uuid,
    'player_name', v_chosen->>'name',
    'pocket_color', v_chosen->>'pocketColor',
    'slot_count', v_slot_count
  );
end;
$$;

-- 6. Remove conflicting submit_player_registration overloads & harden for 200+ concurrent player registrations
alter table public.player_registrations
  add column if not exists employee_id text,
  add column if not exists category text not null default 'Boys';

do $$
declare
  v_con record;
begin
  for v_con in
    select conname, conrelid::regclass as tbl
    from pg_constraint
    where contype = 'c'
      and conrelid = 'public.player_registrations'::regclass
      and pg_get_constraintdef(oid) ilike '%Wicketkeeper%'
  loop
    execute format('alter table %s drop constraint if exists %I', v_con.tbl, v_con.conname);
  end loop;
end $$;

alter table public.player_registrations
  add constraint player_registrations_role_check
  check (role in ('Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper', 'None of This'));

drop function if exists public.submit_player_registration(text, text, text, text, integer, integer, integer, numeric, numeric, text);
drop function if exists public.submit_player_registration(text, text, text, text, integer, integer, integer, numeric, numeric, text, text, text);
drop function if exists public.submit_player_registration(text, text, text, text, integer, integer, integer, numeric, numeric, text, text, text, text);
drop function if exists public.submit_player_registration(text, text, text, text, integer, integer, integer, numeric, numeric, text, text, text, text, text);

create or replace function public.submit_player_registration(
  p_name text,
  p_role text default 'Batter',
  p_tier text default 'Set 1',
  p_country text default 'India',
  p_matches integer default 0,
  p_runs integer default 0,
  p_wickets integer default 0,
  p_strike_rate numeric default 130,
  p_economy numeric default 0,
  p_photo_url text default null,
  p_email text default null,
  p_phone text default null,
  p_category text default 'Boys',
  p_employee_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_category text := case when p_category = 'Girls' then 'Girls' else 'Boys' end;
  v_clean_name text := trim(coalesce(p_name, ''));
  v_clean_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_clean_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_clean_emp_id text := nullif(upper(trim(coalesce(p_employee_id, ''))), '');
  v_existing_id uuid;
  v_new_id uuid;
begin
  if v_clean_name = '' then
    raise exception 'Player name is required';
  end if;

  v_role := case
    when p_role in ('Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper', 'None of This') then p_role
    else 'Batter'
  end;

  if v_clean_email is not null then
    select id into v_existing_id
    from public.player_registrations
    where lower(email) = v_clean_email
      and status = 'pending'
      and (
        source = 'invite'
        or lower(trim(name)) = lower(v_clean_name)
        or (v_clean_emp_id is not null and upper(trim(coalesce(employee_id, ''))) = v_clean_emp_id)
      )
    order by created_at desc
    limit 1;
  end if;

  if v_existing_id is not null then
    update public.player_registrations
    set
      name = v_clean_name,
      phone = coalesce(v_clean_phone, phone),
      employee_id = coalesce(v_clean_emp_id, employee_id),
      role = v_role,
      category = v_category,
      tier = coalesce(nullif(trim(p_tier), ''), tier, 'Set 1'),
      country = coalesce(nullif(trim(p_country), ''), country, 'India'),
      matches = greatest(0, coalesce(p_matches, 0)),
      runs = greatest(0, coalesce(p_runs, 0)),
      wickets = greatest(0, coalesce(p_wickets, 0)),
      strike_rate = greatest(0, coalesce(p_strike_rate, 0)),
      economy = greatest(0, coalesce(p_economy, 0)),
      photo_url = coalesce(nullif(trim(coalesce(p_photo_url, '')), ''), photo_url),
      source = 'self'
    where id = v_existing_id
    returning id into v_new_id;
    return v_new_id;
  end if;

  insert into public.player_registrations (
    name, email, phone, employee_id, role, category, tier, country,
    matches, runs, wickets, strike_rate, economy, photo_url,
    status, source
  ) values (
    v_clean_name,
    v_clean_email,
    v_clean_phone,
    v_clean_emp_id,
    v_role,
    v_category,
    coalesce(nullif(trim(p_tier), ''), 'Set 1'),
    coalesce(nullif(trim(p_country), ''), 'India'),
    greatest(0, coalesce(p_matches, 0)),
    greatest(0, coalesce(p_runs, 0)),
    greatest(0, coalesce(p_wickets, 0)),
    greatest(0, coalesce(p_strike_rate, 0)),
    greatest(0, coalesce(p_economy, 0)),
    nullif(trim(coalesce(p_photo_url, '')), ''),
    'pending',
    'self'
  ) returning id into v_new_id;

  return v_new_id;
end;
$$;

grant execute on function public.submit_player_registration(
  text, text, text, text, integer, integer, integer, numeric, numeric, text, text, text, text, text
) to anon, authenticated, service_role;

-- 7. Non-Bidding Administrative & Registration Audit Logs Table
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  action_type text not null,
  category text not null check (category in ('player', 'registration', 'captain', 'system')) default 'system',
  title text not null,
  details text not null,
  actor_name text,
  target_name text,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_created
  on public.activity_logs (created_at desc);

create index if not exists idx_activity_logs_category_created
  on public.activity_logs (category, created_at desc);

alter table public.activity_logs enable row level security;

drop policy if exists "Admin read activity_logs" on public.activity_logs;
create policy "Admin read activity_logs"
on public.activity_logs for select
using (public.is_admin());

drop policy if exists "Admin insert activity_logs" on public.activity_logs;
create policy "Admin insert activity_logs"
on public.activity_logs for insert
with check (public.is_admin());

grant select, insert on public.activity_logs to authenticated;
grant all on public.activity_logs to service_role;

-- 8. Soft-Delete Trash Bin for Players Pool (1-click restore with photo, Emp ID & stats)
create table if not exists public.deleted_players_trash (
  id uuid primary key default gen_random_uuid(),
  original_player_id uuid,
  name text not null,
  employee_id text,
  role text not null default 'Batter',
  category text not null default 'Boys',
  tier text not null default 'Set 1',
  base_price numeric not null default 5000,
  photo_url text,
  country text default 'India',
  stats jsonb not null default '{}'::jsonb,
  deleted_by text,
  deleted_at timestamptz not null default now()
);

create index if not exists idx_deleted_players_trash_deleted_at
  on public.deleted_players_trash (deleted_at desc);

alter table public.deleted_players_trash enable row level security;

drop policy if exists "Admin full access deleted_players_trash" on public.deleted_players_trash;
create policy "Admin full access deleted_players_trash"
on public.deleted_players_trash for all
using (public.is_admin())
with check (public.is_admin());

grant all on public.deleted_players_trash to authenticated, service_role;

-- 9. Per-Device Session Tracking & Granular Device Revocation
create table if not exists public.device_sessions (
  device_session_id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  email text not null,
  display_name text not null,
  role text not null,
  team_name text,
  browser text not null default 'Browser',
  os text not null default 'Unknown OS',
  device_type text not null default 'Desktop',
  ip_address text,
  portal text,
  revoked boolean not null default false,
  revoked_at timestamptz,
  revoked_by text,
  first_seen_at timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);

create index if not exists idx_device_sessions_user_active
  on public.device_sessions (user_id, last_active_at desc);

alter table public.device_sessions enable row level security;

drop policy if exists "Admin full access device_sessions" on public.device_sessions;
create policy "Admin full access device_sessions"
on public.device_sessions for all
using (public.is_admin())
with check (public.is_admin());

grant all on public.device_sessions to authenticated, service_role;

revoke all on function public.spin_casino_roulette(text, text, boolean, uuid[]) from public, anon;
grant execute on function public.spin_casino_roulette(text, text, boolean, uuid[]) to authenticated, service_role;
