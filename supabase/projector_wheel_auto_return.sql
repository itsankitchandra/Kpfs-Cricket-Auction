-- Auto-return stage/projector back to the centered Roulette Wheel ~3s after SOLD / UNSOLD verdict
create or replace function public.return_to_roulette_after_verdict(p_player_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_state public.auction_state%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select role into v_role from public.profiles where id = v_uid;
  if v_role not in ('admin', 'roulette', 'user') then
    raise exception 'Unauthorized role.';
  end if;

  select * into v_state from public.auction_state where id = 1 for update;

  if v_state.status not in ('sold', 'unsold') then
    return false;
  end if;

  if p_player_id is not null and v_state.active_player_id is distinct from p_player_id then
    return false;
  end if;

  -- Keep verdict visible for at least 2.5 seconds before returning to the wheel
  if v_state.updated_at is not null and now() < (v_state.updated_at + interval '2.5 seconds') then
    return false;
  end if;

  update public.auction_state
  set
    active_player_id = null,
    status = 'waiting',
    current_bid = 0,
    bid_count = 0,
    highest_bidder_id = null,
    round_ends_at = null,
    remaining_ms_on_pause = null,
    roulette_open = true,
    roulette_spin_id = null,
    roulette_player_id = null,
    roulette_pocket_color = null,
    roulette_started_at = null,
    updated_at = now()
  where id = 1;

  return true;
end;
$$;

grant execute on function public.return_to_roulette_after_verdict(uuid) to authenticated;
