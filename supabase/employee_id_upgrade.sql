-- KPFS Employee ID Support & Duplicate Lookup Migration
-- Adds optional nullable employee_id column to player_registrations and players
-- WITHOUT touching, modifying, or enforcing constraints on existing registered employees.

alter table public.player_registrations
  add column if not exists employee_id text;

alter table public.players
  add column if not exists employee_id text;

create index if not exists idx_players_upper_emp_id
  on public.players (upper(trim(employee_id)))
  where employee_id is not null and trim(employee_id) <> '';

create index if not exists idx_regs_upper_emp_id
  on public.player_registrations (upper(trim(employee_id)))
  where employee_id is not null and trim(employee_id) <> '';

-- Update submit_player_registration with trailing optional p_employee_id parameter (keeps None of This role intact)
drop function if exists public.submit_player_registration(
  text, text, text, text, integer, integer, integer, numeric, numeric, text, text, text, text
);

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
    where lower(email) = v_clean_email and status = 'pending'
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
) to anon, authenticated;

-- Approve single pending registration preserving employee_id without colliding across distinct Employee IDs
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
  v_emp_id text;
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
  v_emp_id := nullif(upper(trim(coalesce(v_reg.employee_id, ''))), '');
  v_rules := public.get_effective_category_rules();
  v_base := coalesce(
    (v_rules->'categories'->v_cat->>'basePrice')::numeric,
    case when v_cat = 'Girls' then 2500 else 5000 end
  );

  insert into public.players (
    name, employee_id, role, category, tier, country, base_price,
    matches, runs, wickets, strike_rate, economy, photo_url, status
  ) values (
    trim(v_reg.name),
    v_emp_id,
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

  update public.player_registrations
  set
    status = 'approved',
    approved_player_id = v_player_id,
    approved_at = now()
  where id = p_reg_id;

  return v_player_id;
end;
$$;

grant execute on function public.admin_approve_player_registration(uuid) to authenticated, service_role;

-- Fast set-based batch approval inserting approved pending registrations cleanly with employee_id
create or replace function public.admin_approve_player_registrations_batch(p_reg_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rules jsonb;
  v_boys_base numeric;
  v_girls_base numeric;
  v_pairs jsonb;
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  if p_reg_ids is not null and coalesce(array_length(p_reg_ids, 1), 0) = 0 then
    return jsonb_build_object('count', 0, 'pairs', '[]'::jsonb);
  end if;

  v_rules := public.get_effective_category_rules();
  v_boys_base := coalesce((v_rules->'categories'->'Boys'->>'basePrice')::numeric, 5000);
  v_girls_base := coalesce((v_rules->'categories'->'Girls'->>'basePrice')::numeric, 2500);

  perform 1
  from public.player_registrations r
  where r.status = 'pending'
    and (p_reg_ids is null or r.id = any(p_reg_ids))
  order by r.created_at asc
  for update;

  create temp table if not exists _kpfs_batch_approve_map (
    reg_id uuid primary key,
    player_id uuid not null
  ) on commit drop;
  truncate _kpfs_batch_approve_map;

  with target_regs as (
    select
      r.*,
      case when r.category = 'Girls' then 'Girls' else 'Boys' end as resolved_cat,
      nullif(upper(trim(coalesce(r.employee_id, ''))), '') as clean_emp_id
    from public.player_registrations r
    where r.status = 'pending'
      and (p_reg_ids is null or r.id = any(p_reg_ids))
    order by r.created_at asc
  ),
  paired as (
    select
      t.*,
      gen_random_uuid() as new_player_id
    from target_regs t
  ),
  ins_players as (
    insert into public.players (
      id, name, employee_id, role, category, tier, country, base_price,
      matches, runs, wickets, strike_rate, economy, photo_url, status
    )
    select
      p.new_player_id,
      trim(p.name),
      p.clean_emp_id,
      p.role,
      p.resolved_cat,
      p.tier,
      p.country,
      case when p.resolved_cat = 'Girls' then v_girls_base else v_boys_base end,
      p.matches,
      p.runs,
      p.wickets,
      p.strike_rate,
      p.economy,
      p.photo_url,
      'available'
    from paired p
    returning id
  ),
  save_pairs as (
    insert into _kpfs_batch_approve_map (reg_id, player_id)
    select p.id, p.new_player_id
    from paired p
    returning reg_id, player_id
  )
  select count(*)::integer into v_count from (select id from ins_players) x;

  update public.player_registrations r
  set
    status = 'approved',
    approved_player_id = m.player_id,
    approved_at = now()
  from _kpfs_batch_approve_map m
  where r.id = m.reg_id;

  select coalesce(jsonb_agg(jsonb_build_object('reg_id', reg_id, 'player_id', player_id)), '[]'::jsonb)
  into v_pairs
  from _kpfs_batch_approve_map;

  return jsonb_build_object('count', coalesce(v_count, 0), 'pairs', coalesce(v_pairs, '[]'::jsonb));
end;
$$;

revoke all on function public.admin_approve_player_registrations_batch(uuid[]) from public;
grant execute on function public.admin_approve_player_registrations_batch(uuid[]) to authenticated, service_role;

-- Include employee_id in lean public broadcast and wheel snapshots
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
          'employee_id', p.employee_id,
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
          'photo_url', case when octet_length(p.photo_url) <= 2048 then p.photo_url else null end,
          'photo_bytes', coalesce(octet_length(p.photo_url), 0),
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
