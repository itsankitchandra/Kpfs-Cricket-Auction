-- ============================================================================
-- CricAuction Full Parity Live View Snapshot RPC (Strictly Anonymized Active Bids)
-- Returns public franchise summary + player roster for the 5-tab Live Projector
-- without exposing bidder emails, usernames, invite tokens, or active highest bidder.
-- ============================================================================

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

  -- Sanitized Franchise Summary (no PII: no email, username, password, invite_token)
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

  -- Public Player Pool (sold_to_user_id only revealed after status = 'sold')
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

grant execute on function public.get_public_broadcast_snapshot() to anon, authenticated;
