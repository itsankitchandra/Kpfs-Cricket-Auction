-- Live Category Reserve & Budget Rules Enforcement (Boys / Girls configurable rules)
-- Replaces flat ROUNDDOWN(Balance / BalancePl) with exact category slot reserves:
--   requiredReserve   = SUM over categories of remainingReserve[c]
--   balance           = remaining_purse - requiredReserve
--   maxBidNextPlayer  = (category full or squad full) ? 0 : max(0, balance + basePrice[c])

alter table public.players
  add column if not exists category text not null default 'Boys'
  check (category in ('Boys', 'Girls'));

alter table public.player_registrations
  add column if not exists category text not null default 'Boys'
  check (category in ('Boys', 'Girls'));

alter table public.auction_settings
  add column if not exists category_rules jsonb not null default '{
    "teamBudget": 300000,
    "squadSize": 11,
    "categories": {
      "Boys": { "slots": 7, "basePrice": 5000 },
      "Girls": { "slots": 4, "basePrice": 2500 }
    }
  }'::jsonb;

create or replace function public.get_effective_category_rules()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_settings public.auction_settings%rowtype;
  v_sponsor jsonb;
  v_rules jsonb;
begin
  select * into v_settings from public.auction_settings where id = 1;
  v_rules := v_settings.category_rules;

  -- Also check system tag in sponsors jsonb if synced before DDL migration
  if v_settings.sponsors is not null and jsonb_typeof(v_settings.sponsors) = 'array' then
    for v_sponsor in select * from jsonb_array_elements(v_settings.sponsors)
    loop
      if (v_sponsor->>'id') = '__kpfs_category_rules__' and (v_sponsor->>'name') is not null then
        begin
          v_rules := (v_sponsor->>'name')::jsonb;
        exception when others then
          null;
        end;
      end if;
    end loop;
  end if;

  return coalesce(
    v_rules,
    '{
      "teamBudget": 300000,
      "squadSize": 11,
      "categories": {
        "Boys": { "slots": 7, "basePrice": 5000 },
        "Girls": { "slots": 4, "basePrice": 2500 }
      }
    }'::jsonb
  );
end;
$$;

create or replace function public.compute_team_category_max_bid(
  p_user_id uuid,
  p_active_category text default 'Boys'
)
returns table (
  max_bid_allowed numeric,
  required_reserve numeric,
  available_balance numeric,
  total_bought integer,
  squad_size integer,
  category_bought integer,
  category_slots integer,
  is_category_full boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rules jsonb;
  v_profile public.profiles%rowtype;
  v_boys_slots integer;
  v_boys_base numeric;
  v_girls_slots integer;
  v_girls_base numeric;
  v_squad_size integer;
  v_boys_bought integer;
  v_girls_bought integer;
  v_rem_boys numeric;
  v_rem_girls numeric;
  v_req_res numeric;
  v_avail numeric;
  v_cat text := case when p_active_category = 'Girls' then 'Girls' else 'Boys' end;
  v_cat_slots integer;
  v_cat_bought integer;
  v_cat_base numeric;
  v_total integer;
  v_full boolean;
begin
  select * into v_profile from public.profiles where id = p_user_id;
  v_rules := public.get_effective_category_rules();

  v_boys_slots := greatest(0, coalesce((v_rules->'categories'->'Boys'->>'slots')::integer, 7));
  v_boys_base := greatest(0, coalesce((v_rules->'categories'->'Boys'->>'basePrice')::numeric, 5000));
  v_girls_slots := greatest(0, coalesce((v_rules->'categories'->'Girls'->>'slots')::integer, 4));
  v_girls_base := greatest(0, coalesce((v_rules->'categories'->'Girls'->>'basePrice')::numeric, 2500));
  v_squad_size := greatest(0, coalesce((v_rules->>'squadSize')::integer, v_boys_slots + v_girls_slots));

  select
    count(*) filter (where coalesce(category, 'Boys') <> 'Girls')::integer,
    count(*) filter (where category = 'Girls')::integer
  into v_boys_bought, v_girls_bought
  from public.players
  where sold_to_user_id = p_user_id and status = 'sold';

  v_boys_bought := coalesce(v_boys_bought, 0);
  v_girls_bought := coalesce(v_girls_bought, 0);
  v_total := v_boys_bought + v_girls_bought;

  v_rem_boys := greatest(0, v_boys_slots - v_boys_bought) * v_boys_base;
  v_rem_girls := greatest(0, v_girls_slots - v_girls_bought) * v_girls_base;
  v_req_res := v_rem_boys + v_rem_girls;
  v_avail := coalesce(v_profile.remaining_purse, 0) - v_req_res;

  if v_cat = 'Girls' then
    v_cat_slots := v_girls_slots;
    v_cat_bought := v_girls_bought;
    v_cat_base := v_girls_base;
  else
    v_cat_slots := v_boys_slots;
    v_cat_bought := v_boys_bought;
    v_cat_base := v_boys_base;
  end if;

  v_full := (v_total >= v_squad_size) or (v_cat_bought >= v_cat_slots);

  max_bid_allowed := case when v_full then 0 else greatest(0, v_avail + v_cat_base) end;
  required_reserve := v_req_res;
  available_balance := v_avail;
  total_bought := v_total;
  squad_size := v_squad_size;
  category_bought := v_cat_bought;
  category_slots := v_cat_slots;
  is_category_full := v_full;
  return next;
end;
$$;

-- Enforce live Category Reserve rule inside Captain bidding RPC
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
    round_ends_at = null,
    updated_at = now()
  where id = 1;

  return jsonb_build_object(
    'ok', true,
    'current_bid', p_amount,
    'max_bid_allowed', v_calc.max_bid_allowed
  );
end;
$$;

-- Enforce live Category Reserve rule inside Admin quick-bid RPC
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
  v_calc record;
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

  select * into v_calc
  from public.compute_team_category_max_bid(p_user_id, coalesce(v_player.category, 'Boys'));

  if v_calc.total_bought >= v_calc.squad_size then
    raise exception '% has filled all % squad slots', v_profile.team_name, v_calc.squad_size;
  end if;

  if v_calc.is_category_full then
    raise exception '% has already filled all %/% % slots',
      v_profile.team_name, v_calc.category_bought, v_calc.category_slots, coalesce(v_player.category, 'Boys');
  end if;

  if p_amount > v_calc.max_bid_allowed then
    raise exception 'Can''t bid more than Bid limit (% max allowed after reserving %) for %',
      v_calc.max_bid_allowed, v_calc.required_reserve, v_profile.team_name;
  end if;

  insert into public.bids (player_id, user_id, amount)
  values (v_player.id, p_user_id, p_amount);

  update public.auction_state
  set
    status = 'live',
    current_bid = p_amount,
    bid_count = v_state.bid_count + 1,
    highest_bidder_id = p_user_id,
    round_ends_at = null,
    updated_at = now()
  where id = 1;

  return jsonb_build_object('ok', true, 'current_bid', p_amount);
end;
$$;

-- Apply updated Team Budget cleanly across all Captains preserving spent amounts
create or replace function public.admin_apply_team_budget(p_team_budget numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_budget numeric := greatest(0, coalesce(p_team_budget, 300000));
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  update public.profiles pr
  set
    total_purse = v_budget,
    remaining_purse = v_budget - coalesce((
      select sum(coalesce(pl.sold_price, 0))
      from public.players pl
      where pl.sold_to_user_id = pr.id and pl.status = 'sold'
    ), 0)
  where pr.role = 'user';
end;
$$;

revoke all on function public.admin_apply_team_budget(numeric) from public, anon;
grant execute on function public.admin_apply_team_budget(numeric) to authenticated, service_role;

-- Update broadcast & registration RPCs to include player.category cleanly
drop function if exists public.submit_player_registration(text, text, text, text, integer, integer, integer, numeric, numeric, text, text, text);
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
  p_photo_url text default null,
  p_email text default null,
  p_phone text default null,
  p_category text default 'Boys'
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
  v_existing_id uuid;
  v_new_id uuid;
begin
  if v_clean_name = '' then
    raise exception 'Player name is required';
  end if;

  v_role := case
    when p_role in ('Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper') then p_role
    else 'Batter'
  end;

  if v_clean_email is not null then
    select id into v_existing_id
    from public.player_registrations
    where lower(email) = v_clean_email and status = 'pending'
    order by created_at desc
    limit 1;
  end if;

  if v_existing_id is not null then
    update public.player_registrations
    set
      name = v_clean_name,
      phone = coalesce(v_clean_phone, phone),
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
    name, email, phone, role, category, tier, country,
    matches, runs, wickets, strike_rate, economy, photo_url,
    status, source
  ) values (
    v_clean_name,
    v_clean_email,
    v_clean_phone,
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
  text, text, text, text, integer, integer, integer, numeric, numeric, text, text, text, text
) to anon, authenticated;

create or replace function public.admin_approve_player_registration(p_reg_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reg public.player_registrations%rowtype;
  v_rules jsonb;
  v_cat text;
  v_base numeric;
  v_player_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  select * into v_reg from public.player_registrations where id = p_reg_id for update;
  if not found then
    raise exception 'Registration record not found';
  end if;

  if v_reg.status = 'approved' and v_reg.approved_player_id is not null then
    return v_reg.approved_player_id;
  end if;

  v_cat := case when v_reg.category = 'Girls' then 'Girls' else 'Boys' end;
  v_rules := public.get_effective_category_rules();
  v_base := coalesce(
    (v_rules->'categories'->v_cat->>'basePrice')::numeric,
    case when v_cat = 'Girls' then 2500 else 5000 end
  );

  select id into v_player_id
  from public.players
  where lower(trim(name)) = lower(trim(v_reg.name))
  limit 1;

  if v_player_id is null then
    insert into public.players (
      name, role, category, tier, country, base_price,
      matches, runs, wickets, strike_rate, economy, photo_url, status
    ) values (
      trim(v_reg.name),
      v_reg.role,
      v_cat,
      v_reg.tier,
      v_reg.country,
      v_base,
      v_reg.matches,
      v_reg.runs,
      v_reg.wickets,
      v_reg.strike_rate,
      v_reg.economy,
      v_reg.photo_url,
      'available'
    ) returning id into v_player_id;
  end if;

  update public.player_registrations
  set
    status = 'approved',
    approved_player_id = v_player_id,
    approved_at = now()
  where id = p_reg_id;

  return v_player_id;
end;
$$;

-- Include category on broadcast and wheel player snapshots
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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pr.id,
        'team_name', pr.team_name,
        'team_code', pr.team_code,
        'team_color', pr.team_color,
        'captain_name', pr.display_name,
        'total_purse', pr.total_purse,
        'remaining_purse', pr.remaining_purse,
        'squad_count', (
          select count(*)::integer
          from public.players pl
          where pl.sold_to_user_id = pr.id and pl.status = 'sold'
        )
      )
      order by pr.created_at asc
    ),
    '[]'::jsonb
  )
  into v_teams
  from public.profiles pr
  where pr.role = 'user' and pr.approved = true;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pl.id,
        'name', pl.name,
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
        'photo_url', pl.photo_url,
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
          'category', coalesce(p.category, 'Boys'),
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
