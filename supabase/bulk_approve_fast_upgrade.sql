-- Performance & Bulk Operations Upgrade:
-- Replaces row-by-row PL/pgSQL approval loop with single set-based CTE batch approval
-- and adds targeted admin_approve_player_registrations_batch(p_reg_ids uuid[]) RPC.

create index if not exists idx_players_lower_trim_name
  on public.players (lower(trim(name)));

create index if not exists idx_player_regs_pending_created
  on public.player_registrations (created_at asc)
  where status = 'pending';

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

  -- Lock matching pending rows deterministically before set-based insert/update
  perform 1
  from public.player_registrations r
  where r.status = 'pending'
    and (p_reg_ids is null or r.id = any(p_reg_ids))
  order by r.created_at asc
  for update;

  with target_regs as (
    select
      r.*,
      lower(trim(r.name)) as norm_name,
      case when r.category = 'Girls' then 'Girls' else 'Boys' end as resolved_cat
    from public.player_registrations r
    where r.status = 'pending'
      and (p_reg_ids is null or r.id = any(p_reg_ids))
  ),
  existing_matches as (
    select distinct on (lower(trim(p.name)))
      lower(trim(p.name)) as norm_name,
      p.id as player_id
    from public.players p
    where lower(trim(p.name)) in (select distinct norm_name from target_regs)
    order by lower(trim(p.name)), p.created_at asc
  ),
  to_insert as (
    select distinct on (t.norm_name)
      trim(t.name) as name,
      t.norm_name,
      t.role,
      t.resolved_cat as category,
      t.tier,
      t.country,
      case when t.resolved_cat = 'Girls' then v_girls_base else v_boys_base end as base_price,
      t.matches,
      t.runs,
      t.wickets,
      t.strike_rate,
      t.economy,
      t.photo_url
    from target_regs t
    left join existing_matches em on em.norm_name = t.norm_name
    where em.player_id is null
    order by t.norm_name, t.created_at asc
  ),
  inserted_players as (
    insert into public.players (
      name, role, category, tier, country, base_price,
      matches, runs, wickets, strike_rate, economy, photo_url, status
    )
    select
      ti.name,
      ti.role,
      ti.category,
      ti.tier,
      ti.country,
      ti.base_price,
      ti.matches,
      ti.runs,
      ti.wickets,
      ti.strike_rate,
      ti.economy,
      ti.photo_url,
      'available'
    from to_insert ti
    returning id, lower(trim(name)) as norm_name
  ),
  resolved_players as (
    select norm_name, player_id from existing_matches
    union all
    select norm_name, id as player_id from inserted_players
  ),
  updated_regs as (
    update public.player_registrations r
    set
      status = 'approved',
      approved_player_id = rp.player_id,
      approved_at = now()
    from target_regs t
    join resolved_players rp on rp.norm_name = t.norm_name
    where r.id = t.id
    returning r.id as reg_id, r.approved_player_id as player_id
  )
  select
    count(*)::integer,
    coalesce(jsonb_agg(jsonb_build_object('reg_id', reg_id, 'player_id', player_id)), '[]'::jsonb)
  into v_count, v_pairs
  from updated_regs;

  return jsonb_build_object('count', coalesce(v_count, 0), 'pairs', coalesce(v_pairs, '[]'::jsonb));
end;
$$;

create or replace function public.admin_approve_all_player_registrations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  return coalesce((public.admin_approve_player_registrations_batch(null)->>'count')::integer, 0);
end;
$$;

revoke all on function public.admin_approve_player_registrations_batch(uuid[]) from public;
grant execute on function public.admin_approve_player_registrations_batch(uuid[]) to authenticated, service_role;

revoke all on function public.admin_approve_all_player_registrations() from public;
grant execute on function public.admin_approve_all_player_registrations() to authenticated, service_role;
