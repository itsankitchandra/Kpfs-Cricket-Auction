-- Allow 'None of This' in players.role, player_registrations.role, and submit_player_registration RPC
do $$
declare
  v_con record;
begin
  for v_con in
    select conname, conrelid::regclass as tbl
    from pg_constraint
    where contype = 'c'
      and conrelid in ('public.players'::regclass, 'public.player_registrations'::regclass)
      and pg_get_constraintdef(oid) ilike '%Wicketkeeper%'
  loop
    execute format('alter table %s drop constraint if exists %I', v_con.tbl, v_con.conname);
  end loop;
end $$;

alter table public.players
  add constraint players_role_check
  check (role in ('Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper', 'None of This'));

alter table public.player_registrations
  add constraint player_registrations_role_check
  check (role in ('Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper', 'None of This'));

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
