-- Enforce exact Per-Captain Max Bid rule matching Sheet1:
-- Balance    = remaining_purse (Budget Bg - Total Purchase)
-- Balance Pl = greatest(0, max_squad_size (Pl) - bought_count)
-- Maxx Bid   = floor(Balance / Balance Pl) = ROUNDDOWN(Balance / Balance Pl, 0)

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
  v_squad_count integer;
  v_balance_pl integer;
  v_max_bid numeric;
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

  select count(*)::integer into v_squad_count
  from public.players
  where sold_to_user_id = auth.uid() and status = 'sold';

  v_balance_pl := greatest(0, coalesce(v_settings.max_squad_size, 11) - v_squad_count);
  if v_balance_pl <= 0 then
    raise exception 'All % player slots are already filled', v_settings.max_squad_size;
  end if;

  v_max_bid := floor(v_profile.remaining_purse / v_balance_pl);
  if p_amount > v_max_bid then
    raise exception 'Can''t bid more than Bid limit (% for % remaining player slots)', v_max_bid, v_balance_pl;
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
    'current_bid', p_amount,
    'max_bid_allowed', v_max_bid
  );
end;
$$;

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
  v_squad_count integer;
  v_balance_pl integer;
  v_max_bid numeric;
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

  select count(*)::integer into v_squad_count
  from public.players
  where sold_to_user_id = p_user_id and status = 'sold';

  v_balance_pl := greatest(0, coalesce(v_settings.max_squad_size, 11) - v_squad_count);
  if v_balance_pl <= 0 then
    raise exception '% has filled all % player slots', v_profile.team_name, v_settings.max_squad_size;
  end if;

  v_max_bid := floor(v_profile.remaining_purse / v_balance_pl);
  if p_amount > v_max_bid then
    raise exception 'Can''t bid more than Bid limit (% for % remaining player slots) for %', v_max_bid, v_balance_pl, v_profile.team_name;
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

  return jsonb_build_object(
    'ok', true,
    'current_bid', p_amount,
    'max_bid_allowed', v_max_bid
  );
end;
$$;
