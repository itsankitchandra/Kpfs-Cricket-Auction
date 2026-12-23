-- ============================================================================
-- CricAuction Feature Parity Upgrade Migration
-- Adds Themes, OBS Overlay settings, Sponsors, Squad Limits,
-- Floor Bidding RPC, Booster/Penalty RPC, Public Broadcast & Self-Registration
-- ============================================================================

alter table public.auction_settings
  add column if not exists min_squad_size integer not null default 5,
  add column if not exists max_squad_size integer not null default 11,
  add column if not exists auction_theme text not null default 'classic',
  add column if not exists overlay_theme text not null default 'ribbon',
  add column if not exists order_mode text not null default 'random',
  add column if not exists auto_next_player boolean not null default false,
  add column if not exists show_sponsor boolean not null default true,
  add column if not exists sponsors jsonb not null default '[{"id":"sp_1","name":"Kalpa Prisha Fund Services","tagline":"Title Sponsor","amount":500000},{"id":"sp_2","name":"KPFS Wealth Partners","tagline":"Broadcast Partner","amount":250000}]'::jsonb;

-- Allow anon (OBS Browser Source) to subscribe to anonymous auction_public_state & settings
drop policy if exists "settings_select" on public.auction_settings;
create policy "settings_select" on public.auction_settings
for select to anon, authenticated
using (true);

drop policy if exists "auction_public_state_read" on public.auction_public_state;
create policy "auction_public_state_read" on public.auction_public_state
for select to anon, authenticated
using (true);

grant select on public.auction_settings to anon, authenticated;
grant select on public.auction_public_state to anon, authenticated;

-- Admin: Place floor bid on behalf of a team/bidder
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
  v_next_ends_at timestamptz;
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

  v_next_ends_at := v_state.round_ends_at;
  if v_state.status = 'waiting' then
    v_next_ends_at := now() + make_interval(secs => v_settings.timer_duration);
  elsif v_settings.auto_reset_last_5s and v_state.round_ends_at is not null then
    if (v_state.round_ends_at - now()) <= interval '5 seconds' then
      v_next_ends_at := greatest(v_state.round_ends_at, now() + make_interval(secs => v_settings.auto_reset_seconds));
    end if;
  end if;

  insert into public.bids (player_id, user_id, amount)
  values (v_player.id, p_user_id, p_amount);

  update public.auction_state
  set
    status = case when v_state.status = 'waiting' then 'live' else v_state.status end,
    round_started_at = coalesce(v_state.round_started_at, now()),
    round_ends_at = v_next_ends_at,
    current_bid = p_amount,
    bid_count = v_state.bid_count + 1,
    highest_bidder_id = p_user_id,
    updated_at = now()
  where id = 1;

  return jsonb_build_object('ok', true, 'current_bid', p_amount);
end;
$$;

-- Admin: Booster (+) or Penalty (-) adjustment on bidder purse
create or replace function public.admin_booster_penalty(p_user_id uuid, p_delta numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  update public.profiles
  set
    total_purse = greatest(0, total_purse + p_delta),
    remaining_purse = greatest(0, remaining_purse + p_delta)
  where id = p_user_id and role = 'user';
end;
$$;

-- Public Anonymous Broadcast Snapshot (OBS Overlay & Public Projector without leaking bidder PII)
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

  return jsonb_build_object(
    'settings', to_jsonb(v_settings),
    'stage', to_jsonb(v_pub),
    'active_player', case
      when v_player.id is not null then
        jsonb_build_object(
          'id', v_player.id,
          'name', v_player.name,
          'role', v_player.role,
          'tier', v_player.tier,
          'country', v_player.country,
          'base_price', v_player.base_price,
          'matches', v_player.matches,
          'runs', v_player.runs,
          'wickets', v_player.wickets,
          'strike_rate', v_player.strike_rate,
          'economy', v_player.economy,
          'photo_url', v_player.photo_url,
          'status', v_player.status,
          'sold_price', v_player.sold_price
        )
      else null
    end,
    'counts', jsonb_build_object(
      'total', coalesce(v_total, 0),
      'available', coalesce(v_avail, 0),
      'sold', coalesce(v_sold, 0),
      'unsold', coalesce(v_unsold, 0)
    )
  );
end;
$$;

-- Public Player Self-Registration RPC (Add Player Link)
create or replace function public.submit_player_registration(
  p_name text,
  p_role text,
  p_tier text,
  p_country text,
  p_matches integer,
  p_runs integer,
  p_wickets integer,
  p_strike_rate numeric,
  p_economy numeric,
  p_photo_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.auction_settings%rowtype;
  v_role text;
  v_new_id uuid;
begin
  if trim(coalesce(p_name, '')) = '' then
    raise exception 'Player name is required';
  end if;

  select * into v_settings from public.auction_settings where id = 1;
  v_role := case
    when p_role in ('Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper') then p_role
    else 'Batter'
  end;

  insert into public.players (
    name, role, tier, country, base_price,
    matches, runs, wickets, strike_rate, economy, photo_url, status
  ) values (
    trim(p_name),
    v_role,
    coalesce(nullif(trim(p_tier), ''), 'Set 1'),
    coalesce(nullif(trim(p_country), ''), 'India'),
    coalesce(v_settings.default_base_price, 500),
    greatest(0, coalesce(p_matches, 0)),
    greatest(0, coalesce(p_runs, 0)),
    greatest(0, coalesce(p_wickets, 0)),
    greatest(0, coalesce(p_strike_rate, 0)),
    greatest(0, coalesce(p_economy, 0)),
    nullif(trim(coalesce(p_photo_url, '')), ''),
    'available'
  ) returning id into v_new_id;

  return v_new_id;
end;
$$;

grant execute on function public.admin_place_bid_for_team(uuid, numeric) to authenticated;
grant execute on function public.admin_booster_penalty(uuid, numeric) to authenticated;
grant execute on function public.get_public_broadcast_snapshot() to anon, authenticated;
grant execute on function public.submit_player_registration(text, text, text, text, integer, integer, integer, numeric, numeric, text) to anon, authenticated;
