-- Complete Audit Fix:
-- 1. Fix broken column name `remaining_ms_on_pause` -> `paused_remaining_seconds` in return_to_roulette_after_verdict
-- 2. Add get_wheel_pool_players() so Captains see the exact live wheel players (zero PII, zero bidder data)
-- 3. Update spin_casino_roulette() to preserve the exact 20 visible wheel slots when valid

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

-- Sanitized eligible wheel pool for authenticated users (Captains, Operator, Admin) — zero emails/phones/winners
create or replace function public.get_wheel_pool_players()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'name', p.name,
          'role', p.role,
          'tier', p.tier,
          'country', p.country,
          'base_price', p.base_price,
          'matches', p.matches,
          'runs', p.runs,
          'wickets', p.wickets,
          'strike_rate', p.strike_rate,
          'economy', p.economy,
          'photo_url', p.photo_url,
          'status', p.status
        )
        order by p.tier asc, p.created_at asc
      )
      from public.players p
      where p.status in ('available', 'unsold')
    ),
    '[]'::jsonb
  );
end;
$$;

revoke all on function public.get_wheel_pool_players() from public, anon;
grant execute on function public.get_wheel_pool_players() to authenticated, service_role;

-- Replace 3-arg overload cleanly so there is no ambiguity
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
      count(*) filter (where last_seen_at >= now() - interval '60 seconds')::integer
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

  -- Fresh-first priority: only switch to 'unsold' after ALL fresh 'available' players are auctioned
  select exists(
    select 1
    from public.players p
    where p.status = 'available'
      and (coalesce(p_role_filter, 'ALL') = 'ALL' or p.role = p_role_filter)
  )
  into v_has_fresh;

  v_target_status := case when v_has_fresh then 'available' else 'unsold' end;

  -- Prefer the exact visible wheel slots passed from Operator if still valid & eligible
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

revoke all on function public.spin_casino_roulette(text, text, boolean, uuid[]) from public, anon;
grant execute on function public.spin_casino_roulette(text, text, boolean, uuid[]) to authenticated, service_role;

-- Recover current auction_state if it was left stuck on an expired sold/unsold verdict by the old remaining_ms_on_pause bug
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
where id = 1
  and status in ('sold', 'unsold')
  and updated_at < now() - interval '3 seconds';
