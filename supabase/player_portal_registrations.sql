-- Dedicated Player Registration & Approval Queue + Player Invite Tracking
create table if not exists public.player_registrations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  role text not null check (role in ('Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper')) default 'Batter',
  tier text not null default 'Set 1',
  country text not null default 'India',
  matches integer not null default 0,
  runs integer not null default 0,
  wickets integer not null default 0,
  strike_rate numeric not null default 130,
  economy numeric not null default 0,
  photo_url text,
  status text not null check (status in ('pending', 'approved', 'rejected')) default 'pending',
  source text not null check (source in ('self', 'invite')) default 'self',
  invite_sent_at timestamptz,
  approved_player_id uuid references public.players(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_player_registrations_status on public.player_registrations(status, created_at desc);
create index if not exists idx_player_registrations_email_lower on public.player_registrations(lower(email));

alter table public.player_registrations enable row level security;

drop policy if exists "Admin full access on player_registrations" on public.player_registrations;
create policy "Admin full access on player_registrations"
on public.player_registrations for all
using (public.is_admin())
with check (public.is_admin());

grant select, insert, update, delete on public.player_registrations to authenticated;
grant all on public.player_registrations to service_role;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'player_registrations'
  ) then
    alter publication supabase_realtime add table public.player_registrations;
  end if;
end $$;

-- Drop old 10-arg overload cleanly before replacing with email/phone-aware signature
drop function if exists public.submit_player_registration(text, text, text, text, integer, integer, integer, numeric, numeric, text);

-- Public self-registration inserts into pending queue (Admin manually approves into KPFS Premiere League 2027)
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
  p_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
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

  -- If this email already has an active pending registration (e.g. from invite), update & enrich it cleanly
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
    name, email, phone, role, tier, country,
    matches, runs, wickets, strike_rate, economy, photo_url,
    status, source
  ) values (
    v_clean_name,
    v_clean_email,
    v_clean_phone,
    v_role,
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
  text, text, text, text, integer, integer, integer, numeric, numeric, text, text, text
) to anon, authenticated;

-- Admin: Manually click & enter a registered player into KPFS Premiere League 2027
create or replace function public.admin_approve_player_registration(p_reg_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reg public.player_registrations%rowtype;
  v_settings public.auction_settings%rowtype;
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

  select * into v_settings from public.auction_settings where id = 1;

  -- Link to existing player by exact case-insensitive name if present, else insert new player into available pool
  select id into v_player_id
  from public.players
  where lower(trim(name)) = lower(trim(v_reg.name))
  limit 1;

  if v_player_id is null then
    insert into public.players (
      name, role, tier, country, base_price,
      matches, runs, wickets, strike_rate, economy, photo_url, status
    ) values (
      trim(v_reg.name),
      v_reg.role,
      v_reg.tier,
      v_reg.country,
      coalesce(v_settings.default_base_price, 500),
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

grant execute on function public.admin_approve_player_registration(uuid) to authenticated;

create or replace function public.admin_approve_all_player_registrations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  for v_id in
    select id from public.player_registrations where status = 'pending' order by created_at asc
  loop
    perform public.admin_approve_player_registration(v_id);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

grant execute on function public.admin_approve_all_player_registrations() to authenticated;

create or replace function public.admin_reject_player_registration(p_reg_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  update public.player_registrations
  set status = 'rejected'
  where id = p_reg_id;
end;
$$;

grant execute on function public.admin_reject_player_registration(uuid) to authenticated;
