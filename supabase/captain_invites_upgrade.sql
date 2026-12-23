-- ============================================================================
-- Invite-Only Captain Portal & Username/Password Authentication Upgrade
-- ============================================================================

alter table public.profiles
  add column if not exists username text,
  add column if not exists invite_token text,
  add column if not exists invited_at timestamptz default now();

create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username))
  where username is not null;

create unique index if not exists idx_profiles_invite_token
  on public.profiles (invite_token)
  where invite_token is not null;

-- Backfill usernames and invite tokens for existing profiles
update public.profiles
set
  username = coalesce(username, lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9._-]', '', 'g'))),
  invite_token = coalesce(invite_token, encode(gen_random_bytes(10), 'hex'))
where username is null or invite_token is null;

-- Resolve Username or Email -> Email for Supabase Auth signInWithPassword
create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_clean text;
  v_email text;
begin
  v_clean := lower(trim(coalesce(p_identifier, '')));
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

  return v_email;
end;
$$;

-- Safe Invite Preview (never returns passwords)
create or replace function public.get_invite_preview(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  select * into v_profile
  from public.profiles
  where invite_token = trim(coalesce(p_token, ''))
  limit 1;

  if not found then
    return jsonb_build_object('valid', false);
  end if;

  return jsonb_build_object(
    'valid', true,
    'display_name', v_profile.display_name,
    'team_name', v_profile.team_name,
    'username', v_profile.username,
    'email', v_profile.email,
    'approved', v_profile.approved
  );
end;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated;
grant execute on function public.get_invite_preview(text) to anon, authenticated;
