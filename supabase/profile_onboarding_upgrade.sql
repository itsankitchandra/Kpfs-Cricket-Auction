-- ============================================================================
-- Captain First-Login Profile Completion Upgrade
-- Requires newly invited Captains to confirm/update Captain Name & Team Name
-- on first sign-in before entering the live bidding arena.
-- ============================================================================

alter table public.profiles
  add column if not exists profile_completed boolean not null default true;

create or replace function public.complete_captain_profile(
  p_display_name text,
  p_team_name text,
  p_team_code text default null,
  p_team_color text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_display text;
  v_team text;
  v_code text;
  v_profile public.profiles%rowtype;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_display := trim(coalesce(p_display_name, ''));
  v_team := trim(coalesce(p_team_name, ''));
  if v_display = '' or v_team = '' then
    raise exception 'Captain Name and Team Name are required';
  end if;

  v_code := upper(left(regexp_replace(coalesce(nullif(trim(p_team_code), ''), v_team), '[^a-zA-Z0-9]', '', 'g'), 4));
  if v_code = '' then
    v_code := 'CAPT';
  end if;

  update public.profiles
  set
    display_name = v_display,
    team_name = v_team,
    team_code = v_code,
    team_color = coalesce(nullif(trim(p_team_color), ''), team_color),
    profile_completed = true,
    last_seen_at = now()
  where id = v_uid
  returning * into v_profile;

  if not found then
    raise exception 'Profile not found';
  end if;

  return to_jsonb(v_profile);
end;
$$;

grant execute on function public.complete_captain_profile(text, text, text, text) to authenticated;
