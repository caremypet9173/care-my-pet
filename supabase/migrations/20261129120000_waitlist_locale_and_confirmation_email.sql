-- Język komunikacji (pl/en) dla listy oczekujących i białej listy pilotażu
-- oraz automatyczne wyzwalanie e-maila potwierdzającego zapis na listę oczekujących.

-- 1. Kolumny języka i potwierdzenia zapisu w public.waitlist
alter table public.waitlist
  add column if not exists locale text not null default 'pl'
    check (locale in ('pl', 'en'));

alter table public.waitlist
  add column if not exists confirmation_requested_at timestamptz;

alter table public.waitlist
  add column if not exists confirmation_sent_at timestamptz;

comment on column public.waitlist.locale is
  'Preferowany język wiadomości (pl lub en) wybrany w formularzu zapisu na pilotaż.';

comment on column public.waitlist.confirmation_requested_at is
  'Znacznik czasu ostatniego zlecenia wysyłki e-maila potwierdzającego zapis (ochrona przed spamem/duplikatami).';

comment on column public.waitlist.confirmation_sent_at is
  'Znacznik czasu faktycznego wysłania e-maila potwierdzającego zapis przez SMTP.';

create index if not exists waitlist_confirmation_requested_at_idx
  on public.waitlist (confirmation_requested_at desc)
  where confirmation_requested_at is not null;

-- 2. Kolumna języka w public.pilot_whitelist + synchronizacja z istniejącymi wpisami waitlist
alter table public.pilot_whitelist
  add column if not exists locale text not null default 'pl'
    check (locale in ('pl', 'en'));

comment on column public.pilot_whitelist.locale is
  'Preferowany język e-maila powitalnego pilotażu (pl lub en), dziedziczony z listy oczekujących.';

update public.pilot_whitelist pw
set locale = w.locale
from public.waitlist w
where lower(pw.email) = lower(w.email)
  and w.locale in ('pl', 'en')
  and pw.locale is distinct from w.locale;

-- 3. Aktualizacja polityki RLS dla bezpośredniego insertu do public.waitlist
drop policy if exists waitlist_insert_all on public.waitlist;
create policy waitlist_insert_all on public.waitlist
  for insert
  to anon, authenticated
  with check (
    email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
    and pets_count between 1 and 50
    and status = 'pending'
    and locale in ('pl', 'en')
    and coalesce(notes, '') = ''
    and admin_notified_at is null
    and confirmation_requested_at is null
    and confirmation_sent_at is null
  );

-- 4. Funkcja RPC add_waitlist_entry z parametrem p_locale i bezpieczną wysyłką potwierdzenia
drop function if exists public.add_waitlist_entry(text, integer);

create or replace function public.add_waitlist_entry(
  p_email text,
  p_pets_count integer default 1,
  p_locale text default 'pl'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_norm_email text := lower(btrim(p_email));
  v_count integer := coalesce(p_pets_count, 1);
  v_locale text := case
    when lower(btrim(coalesce(p_locale, 'pl'))) = 'en' then 'en'
    else 'pl'
  end;
  v_now timestamptz := now();
  v_is_test_domain boolean;
  v_recent_confirmations integer := 0;
  v_can_request_confirmation boolean := false;
  v_status text;
  v_requested_at timestamptz;
  v_secret text;
begin
  if v_norm_email is null or v_norm_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Invalid email' using errcode = '22023';
  end if;

  if v_count < 1 or v_count > 50 then
    v_count := 1;
  end if;

  v_is_test_domain := (v_norm_email ~* '@([^@]+\.)?(internal|invalid|localhost|test)$');

  if not v_is_test_domain then
    select count(*) into v_recent_confirmations
    from public.waitlist
    where confirmation_requested_at > v_now - interval '1 hour';

    v_can_request_confirmation := (v_recent_confirmations < 30);
  end if;

  insert into public.waitlist (
    email,
    pets_count,
    locale,
    status,
    admin_notified_at,
    confirmation_requested_at
  )
  values (
    v_norm_email,
    v_count,
    v_locale,
    'pending',
    null,
    case when v_can_request_confirmation then v_now else null end
  )
  on conflict (email) do update
  set
    pets_count = excluded.pets_count,
    locale = excluded.locale,
    status = case
      when public.waitlist.status = 'invited' then 'invited'
      else 'pending'
    end,
    admin_notified_at = case
      when public.waitlist.status = 'invited' then public.waitlist.admin_notified_at
      when public.waitlist.admin_notified_at is not null
           and public.waitlist.admin_notified_at < v_now - interval '15 minutes' then null
      else public.waitlist.admin_notified_at
    end,
    confirmation_requested_at = case
      when not v_can_request_confirmation then public.waitlist.confirmation_requested_at
      when public.waitlist.status = 'invited' then public.waitlist.confirmation_requested_at
      when public.waitlist.confirmation_requested_at is null
           or public.waitlist.confirmation_requested_at < v_now - interval '15 minutes' then v_now
      else public.waitlist.confirmation_requested_at
    end
  returning status, confirmation_requested_at
  into v_status, v_requested_at;

  if v_can_request_confirmation and v_status <> 'invited' and v_requested_at = v_now then
    begin
      select s.secret into v_secret
      from private.cron_dispatch_secret s
      where s.id = 1;

      if v_secret is not null and char_length(v_secret) >= 32 then
        perform net.http_post(
          url := 'https://lrlnqmciarjvngvquchu.supabase.co/functions/v1/schedule-notifications',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', v_secret
          ),
          body := jsonb_build_object(
            'action', 'waitlist_confirmation',
            'email', v_norm_email
          )
        );
      end if;
    exception
      when others then
        raise warning 'waitlist_confirmation dispatch skipped: %', sqlerrm;
    end;
  end if;

  return true;
end;
$$;

revoke all on function public.add_waitlist_entry(text, integer, text) from public;
grant execute on function public.add_waitlist_entry(text, integer, text) to anon, authenticated, service_role;

-- 5. Aktualizacja pomocniczych funkcji administracyjnych (service_role) o przekazywanie locale
drop function if exists public.add_pilot_email(text, text);

create or replace function public.add_pilot_email(
  p_email text,
  p_notes text default '',
  p_locale text default 'pl'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_norm text := lower(btrim(p_email));
  v_locale text := case
    when lower(btrim(coalesce(p_locale, 'pl'))) = 'en' then 'en'
    else 'pl'
  end;
begin
  if v_norm is null or v_norm !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Invalid email address' using errcode = '22023';
  end if;

  insert into public.pilot_whitelist (email, notes, locale)
  values (v_norm, coalesce(p_notes, ''), v_locale)
  on conflict (email) do update
  set
    notes = excluded.notes,
    locale = excluded.locale;

  return true;
end;
$$;

revoke all on function public.add_pilot_email(text, text, text) from public, anon, authenticated;
grant execute on function public.add_pilot_email(text, text, text) to service_role;

create or replace function public.approve_waitlist_entry(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry record;
  v_norm_email text;
  v_locale text;
begin
  select * into v_entry from public.waitlist where id = p_id;
  if not found then
    return false;
  end if;

  v_norm_email := lower(btrim(v_entry.email));
  v_locale := case
    when lower(btrim(coalesce(v_entry.locale, 'pl'))) = 'en' then 'en'
    else 'pl'
  end;

  insert into public.pilot_whitelist (email, notes, locale)
  values (v_norm_email, 'Z listy oczekujących (' || v_entry.pets_count || ' pupili)', v_locale)
  on conflict (email) do update
  set
    notes = excluded.notes,
    locale = excluded.locale;

  update public.waitlist
  set status = 'invited'
  where id = p_id;

  return true;
end;
$$;

revoke all on function public.approve_waitlist_entry(uuid) from public, anon, authenticated;
grant execute on function public.approve_waitlist_entry(uuid) to service_role;
