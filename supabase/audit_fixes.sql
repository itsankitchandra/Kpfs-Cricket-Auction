-- Clear stale roulette_slots JSON payload when spin closes or returns to waiting wheel
-- so 1-second real-time refreshes stay tiny and fast across all connected clients.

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
    roulette_slots = '[]'::jsonb,
    updated_at = now()
  where id = 1;

  return jsonb_build_object('opened', true, 'player_id', v_player.id, 'player_name', v_player.name);
end;
$$;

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
    set status = 'unsold', sold_to_user_id = null, sold_price = null, sold_at = null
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
    round_ends_at = null,
    remaining_ms_on_pause = null,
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

-- Clear any stale slots currently lingering while idle
update public.auction_state
set roulette_slots = '[]'::jsonb
where coalesce(roulette_open, false) = false and coalesce(jsonb_array_length(roulette_slots), 0) > 0;
