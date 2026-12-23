-- Security Hardening: Role & Auth Guards on Broadcast/Lobby RPCs and Tables
-- Prevents unauthenticated (anon) or unauthorized roles from accessing live auction data via direct RPC/REST calls.

-- 1. Sanitized Public Broadcast Snapshot for Projector Big-Screen (no PII)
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

revoke all on function public.get_public_broadcast_snapshot() from public;
grant execute on function public.get_public_broadcast_snapshot() to anon, authenticated, service_role;

-- 2. Lock down get_lobby_readiness() to authenticated users only
create or replace function public.get_lobby_readiness()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total integer;
  v_active integer;
  v_captains jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  select
    count(*)::integer,
    count(*) filter (where last_seen_at >= now() - interval '60 seconds')::integer
  into v_total, v_active
  from public.profiles
  where role = 'user' and approved = true;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'display_name', display_name,
        'team_name', team_name,
        'team_code', team_code,
        'team_color', team_color,
        'is_online', coalesce(last_seen_at >= now() - interval '60 seconds', false),
        'last_seen_at', last_seen_at
      )
      order by created_at asc
    ),
    '[]'::jsonb
  )
  into v_captains
  from public.profiles
  where role = 'user' and approved = true;

  return jsonb_build_object(
    'total_captains', coalesce(v_total, 0),
    'active_captains', coalesce(v_active, 0),
    'pending_captains', greatest(0, coalesce(v_total, 0) - coalesce(v_active, 0)),
    'all_ready', (coalesce(v_total, 0) > 0 and coalesce(v_active, 0) = coalesce(v_total, 0)),
    'captains', v_captains
  );
end;
$$;

revoke all on function public.get_lobby_readiness() from public, anon;
grant execute on function public.get_lobby_readiness() to authenticated, service_role;

revoke all on function public.open_roulette_winner(uuid) from public, anon;
grant execute on function public.open_roulette_winner(uuid) to authenticated, service_role;

revoke all on function public.return_to_roulette_after_verdict(uuid) from public, anon;
grant execute on function public.return_to_roulette_after_verdict(uuid) to authenticated, service_role;

-- 3. Allow public Projector Realtime on auction_public_state & auction_settings; keep player_registrations locked
drop policy if exists "auction_public_state_read" on public.auction_public_state;
create policy "auction_public_state_read"
on public.auction_public_state for select
to anon, authenticated
using (true);

grant select on public.auction_public_state to anon, authenticated;

drop policy if exists "settings_select" on public.auction_settings;
create policy "settings_select"
on public.auction_settings for select
to anon, authenticated
using (true);

grant select on public.auction_settings to anon, authenticated;

revoke all on public.player_registrations from anon;

-- 4. Forgiving username/email lookup (handles spaces vs dots and optional leading @)
create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_clean text;
  v_norm text;
  v_email text;
begin
  v_clean := ltrim(lower(trim(coalesce(p_identifier, ''))), '@');
  if v_clean = '' then
    return null;
  end if;

  if position('@' in v_clean) > 0 then
    select email into v_email
    from public.profiles
    where lower(email) = v_clean and approved = true
    limit 1;
    return coalesce(v_email, v_clean);
  end if;

  select email into v_email
  from public.profiles
  where lower(username) = v_clean and approved = true
  limit 1;

  if v_email is not null then
    return v_email;
  end if;

  v_norm := regexp_replace(v_clean, '[._\s]+', '.', 'g');
  select email into v_email
  from public.profiles
  where regexp_replace(lower(coalesce(username, '')), '[._\s]+', '.', 'g') = v_norm
    and approved = true
  limit 1;

  return v_email;
end;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated, service_role;
