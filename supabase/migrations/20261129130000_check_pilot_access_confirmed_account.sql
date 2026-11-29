-- Nie traktuj niepotwierdzonego rekordu auth.users (email_confirmed_at IS NULL
-- i last_sign_in_at IS NULL) jako istniejącego aktywnego konta w check_pilot_access,
-- aby użytkownik po wygaśnięciu lub błędzie linku aktywacyjnego mógł ponownie wysłać link.
create or replace function public.check_pilot_access(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_norm text := lower(btrim(p_email));
  v_is_whitelisted boolean := false;
  v_has_invitation boolean := false;
  v_has_recovery boolean := false;
  v_has_account boolean := false;
  v_has_household_access boolean := false;
begin
  if v_norm is null or v_norm = '' or v_norm !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    return jsonb_build_object('eligible', false, 'reason', 'invalid_email');
  end if;

  select exists(
    select 1 from public.pilot_whitelist where lower(email) = v_norm
  ) into v_is_whitelisted;

  select exists(
    select 1
    from public.zaproszenie_gospodarstwa
    where lower(email) = v_norm
      and status in ('pending', 'accepted')
  ) into v_has_invitation;

  select exists(
    select 1
    from private.household_recovery_claim
    where lower(target_email) = v_norm
      and confirmed_at is null
      and revoked_at is null
      and expires_at > now()
  ) into v_has_recovery;

  select exists(
    select 1
    from auth.users
    where lower(email) = v_norm
      and (email_confirmed_at is not null or last_sign_in_at is not null)
  ) into v_has_account;

  select exists(
    select 1
    from auth.users u
    where lower(u.email) = v_norm
      and (
        exists(select 1 from public.gospodarstwo g where g.owner_id = u.id)
        or exists(select 1 from public.czlonek_gospodarstwa c where c.user_id = u.id)
      )
  ) into v_has_household_access;

  if v_is_whitelisted or v_has_invitation or v_has_recovery or v_has_household_access then
    return jsonb_build_object(
      'eligible', true,
      'has_account', v_has_account,
      'is_invitation', (v_has_invitation or v_has_recovery) and not v_is_whitelisted
    );
  else
    return jsonb_build_object(
      'eligible', false,
      'reason', 'not_whitelisted'
    );
  end if;
end;
$$;

revoke all on function public.check_pilot_access(text) from public;
grant execute on function public.check_pilot_access(text) to anon, authenticated, service_role;
