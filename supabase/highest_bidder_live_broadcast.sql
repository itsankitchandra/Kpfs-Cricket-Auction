-- Expose non-sensitive Highest Bidder Name/Team/Color cleanly to Live Projector,
-- Roulette Handler, and Captain screens for fast live popups, under-photo plate,
-- and "Sold to (Captain Name)" verdicts across all screens.

alter table public.auction_public_state
  add column if not exists highest_bidder_id uuid,
  add column if not exists highest_bidder_name text,
  add column if not exists highest_bidder_team text,
  add column if not exists highest_bidder_color text;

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
    roulette_started_at, roulette_open,
    highest_bidder_id, highest_bidder_name, highest_bidder_team, highest_bidder_color
  ) values (
    new.id, new.active_player_id, new.status, new.current_bid, new.bid_count,
    new.round_started_at, new.round_ends_at, new.paused_remaining_seconds, new.updated_at,
    new.roulette_spin_id, new.roulette_player_id, new.roulette_pocket_color, new.roulette_slots,
    new.roulette_started_at, new.roulette_open,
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
    highest_bidder_id = excluded.highest_bidder_id,
    highest_bidder_name = excluded.highest_bidder_name,
    highest_bidder_team = excluded.highest_bidder_team,
    highest_bidder_color = excluded.highest_bidder_color;

  return new;
end;
$$;

-- Backfill current row immediately
update public.auction_state set updated_at = now() where id = 1;
