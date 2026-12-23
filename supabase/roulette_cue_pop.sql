-- Add roulette_cue_at timestamp for Admin -> Roulette Handler "Continue to Spin" middle screen popup

alter table public.auction_state
  add column if not exists roulette_cue_at timestamptz;

alter table public.auction_public_state
  add column if not exists roulette_cue_at timestamptz;

create or replace function public.sync_public_auction_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_team text;
  v_color text;
begin
  if new.highest_bidder_id is not null then
    select display_name, team_name, team_color
    into v_name, v_team, v_color
    from public.profiles
    where id = new.highest_bidder_id;
  end if;

  insert into public.auction_public_state (
    id, active_player_id, status, current_bid, bid_count,
    round_started_at, round_ends_at, paused_remaining_seconds, updated_at,
    roulette_spin_id, roulette_player_id, roulette_pocket_color, roulette_slots,
    roulette_started_at, roulette_open, roulette_cue_at,
    highest_bidder_id, highest_bidder_name, highest_bidder_team, highest_bidder_color
  ) values (
    new.id, new.active_player_id, new.status, new.current_bid, new.bid_count,
    new.round_started_at, new.round_ends_at, new.paused_remaining_seconds, new.updated_at,
    new.roulette_spin_id, new.roulette_player_id, new.roulette_pocket_color, new.roulette_slots,
    new.roulette_started_at, new.roulette_open, new.roulette_cue_at,
    new.highest_bidder_id, v_name, v_team, v_color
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
    roulette_open = excluded.roulette_open,
    roulette_cue_at = excluded.roulette_cue_at,
    highest_bidder_id = excluded.highest_bidder_id,
    highest_bidder_name = excluded.highest_bidder_name,
    highest_bidder_team = excluded.highest_bidder_team,
    highest_bidder_color = excluded.highest_bidder_color;

  return new;
end;
$$;

create or replace function public.admin_cue_roulette_spin()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cue timestamptz := now();
  v_state public.auction_state%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select * into v_state from public.auction_state where id = 1 for update;

  if v_state.status in ('live', 'paused') and v_state.active_player_id is not null then
    raise exception 'Finish or mark Sold/Unsold on the current player first';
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
    roulette_cue_at = v_cue,
    updated_at = v_cue
  where id = 1;

  return v_cue;
end;
$$;

grant execute on function public.admin_cue_roulette_spin() to authenticated;

create or replace function public.dismiss_roulette_cue()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_roulette_or_admin() then
    raise exception 'Only Roulette Operator or Admin can dismiss cue';
  end if;

  update public.auction_state
  set roulette_cue_at = null
  where id = 1;
end;
$$;

grant execute on function public.dismiss_roulette_cue() to authenticated;
