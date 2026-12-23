-- Restrict Roulette wheel to 20 randomly sampled players per spin,
-- drawing strictly from 'available' (fresh) players first,
-- and only entering the 'unsold' pool once zero 'available' players remain.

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
      raise exception 'Invite Captains via Excel first before starting the auction';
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

  with sampled as (
    select
      p.id,
      p.name,
      p.role,
      p.tier,
      p.base_price,
      p.photo_url,
      p.matches,
      p.runs,
      p.wickets
    from public.players p
    where p.status = v_target_status
      and (coalesce(p_role_filter, 'ALL') = 'ALL' or p.role = p_role_filter)
    order by random()
    limit 20
  ),
  numbered as (
    select
      s.*,
      row_number() over () as rn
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
