-- Performance Upgrade: Prevent 57014 statement timeouts on 1s/1.5s live snapshot polls
-- Eliminates multi-megabyte inline data-URL photo TOAST reads from recurring broadcast/wheel polls
-- while keeping active_player.photo_url immediate and adding chunked get_player_photos() hydration.

-- 1. Lean Public Broadcast Snapshot for Projector Big-Screen (keeps exact zero-arg signature & active_player photo)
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

  -- Skip reading large inline base64 TOAST photo blobs for non-active players on 1s poll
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

revoke all on function public.get_public_broadcast_snapshot() from public;
grant execute on function public.get_public_broadcast_snapshot() to anon, authenticated, service_role;

-- 2. Lean Wheel Pool Players RPC (metadata + photo_bytes fingerprint; photos cached client-side)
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

revoke all on function public.get_wheel_pool_players() from public;
grant execute on function public.get_wheel_pool_players() to authenticated, service_role;

-- 3. Chunked Player Photo Hydration RPC (fetched once per unknown/changed player ID)
create or replace function public.get_player_photos(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_ids is null or array_length(p_ids, 1) is null then
    return '[]'::jsonb;
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'photo_url', p.photo_url,
          'photo_bytes', coalesce(octet_length(p.photo_url), 0)
        )
      )
      from public.players p
      where p.id = any(p_ids)
    ),
    '[]'::jsonb
  );
end;
$$;

revoke all on function public.get_player_photos(uuid[]) from public;
grant execute on function public.get_player_photos(uuid[]) to anon, authenticated, service_role;
