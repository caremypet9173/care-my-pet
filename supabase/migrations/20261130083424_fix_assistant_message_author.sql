-- The Edge Function writes with service_role after validating the user and pet.
-- Preserve its explicitly supplied author; authenticated callers remain bound to auth.uid().
create or replace function public.validate_pet_assistant_message()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.zwierze
    where id = new.pet_id and gospodarstwo_id = new.household_id
  ) then
    raise exception 'Pet mismatch' using errcode = '42501';
  end if;
  if (select auth.uid()) is not null then
    new.created_by := (select auth.uid());
  elsif current_user <> 'service_role' or new.created_by is null then
    raise exception 'Missing message author' using errcode = '42501';
  end if;
  new.created_at := coalesce(new.created_at, now());
  return new;
end $$;
