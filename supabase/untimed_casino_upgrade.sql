-- ============================================================================
-- Remove Bidding Timer & Support Instant Casino Roulette Live Push
-- ============================================================================

-- Allow admin_push_player to optionally open bidding immediately (p_start_live = true)
drop function if exists public.admin_push_player(uuid);

create or replace function public.admin_push_player(p_player_id uuid, p_start_live boolean default false)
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
    status = case when p_start_live then 'live' else 'waiting' end,
    current_bid = v_player.base_price,
    bid_count = 0,
    highest_bidder_id = null,
    round_started_at = case when p_start_live then now() else null end,
    round_ends_at = null,
    paused_remaining_seconds = null,
    updated_at = now()
  where id = 1;
end;
$$;

-- Untimed start bidding
create or replace function public.admin_start_bidding()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_state from public.auction_state where id = 1 for update;

  if v_state.active_player_id is null then raise exception 'No player pushed to stage'; end if;

  update public.auction_state
  set
    status = 'live',
    round_started_at = coalesce(round_started_at, now()),
    round_ends_at = null,
    paused_remaining_seconds = null,
    updated_at = now()
  where id = 1;
end;
$$;

-- Untimed pause / resume
create or replace function public.admin_pause_bidding()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_state from public.auction_state where id = 1 for update;
  if v_state.status <> 'live' then return; end if;

  update public.auction_state
  set
    status = 'paused',
    paused_remaining_seconds = null,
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
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into v_state from public.auction_state where id = 1 for update;
  if v_state.status <> 'paused' then return; end if;

  update public.auction_state
  set
    status = 'live',
    round_ends_at = null,
    paused_remaining_seconds = null,
    updated_at = now()
  where id = 1;
end;
$$;

-- Untimed atomic place_bid (bidding stays open until Admin marks SOLD/UNSOLD)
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

  insert into public.bids (player_id, user_id, amount)
  values (v_player.id, auth.uid(), p_amount);

  update public.auction_state
  set
    current_bid = p_amount,
    bid_count = v_state.bid_count + 1,
    highest_bidder_id = auth.uid(),
    round_ends_at = null,
    updated_at = now()
  where id = 1;

  return jsonb_build_object(
    'ok', true,
    'current_bid', p_amount
  );
end;
$$;

-- Untimed admin floor bid
create or replace function public.admin_place_bid_for_team(p_user_id uuid, p_amount numeric)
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
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select * into v_state from public.auction_state where id = 1 for update;
  select * into v_settings from public.auction_settings where id = 1;
  select * into v_profile from public.profiles where id = p_user_id for update;

  if not found or v_profile.role <> 'user' then
    raise exception 'Valid bidder team not found';
  end if;

  if v_state.active_player_id is null or v_state.status not in ('waiting', 'live', 'paused') then
    raise exception 'Stage is not open for bidding';
  end if;

  if v_state.highest_bidder_id = p_user_id then
    raise exception 'This team is already the highest bidder';
  end if;

  select * into v_player from public.players where id = v_state.active_player_id;
  if not found then
    raise exception 'Active player not found';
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
    raise exception 'Insufficient remaining purse for %', v_profile.team_name;
  end if;

  insert into public.bids (player_id, user_id, amount)
  values (v_player.id, p_user_id, p_amount);

  update public.auction_state
  set
    status = case when v_state.status = 'waiting' then 'live' else v_state.status end,
    round_started_at = coalesce(v_state.round_started_at, now()),
    round_ends_at = null,
    current_bid = p_amount,
    bid_count = v_state.bid_count + 1,
    highest_bidder_id = p_user_id,
    updated_at = now()
  where id = 1;

  return jsonb_build_object('ok', true, 'current_bid', p_amount);
end;
$$;

-- Clear any leftover round_ends_at on singleton state
update public.auction_state set round_ends_at = null, paused_remaining_seconds = null where id = 1;

grant execute on function public.admin_push_player(uuid, boolean) to authenticated, service_role;
