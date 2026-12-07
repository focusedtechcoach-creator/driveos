-- DriveOS — payment keys entered by the developer inside the app (Settings → Square), stored encrypted in Supabase Vault.
-- The browser can write a key and see whether it is set (last 4 characters), but can never read it back.
-- Only the edge functions (service role) can read the full value. Every change is written to audit_log, without the value.

create table if not exists integration_meta (
  name text primary key, hint text, updated_at timestamptz default now(), updated_by uuid);
alter table integration_meta enable row level security;   -- no policies: read only through integration_status()

create or replace function integration_allowed(p_name text) returns boolean language sql immutable as
$$ select p_name in ('SQUARE_ACCESS_TOKEN','SQUARE_LOCATION_ID','SQUARE_ENV','SQUARE_WEBHOOK_SIGNATURE_KEY') $$;

create or replace function integration_set(p_name text, p_value text) returns void
language plpgsql security definer set search_path = public, vault as $$
declare v text := nullif(trim(coalesce(p_value,'')), ''); sid uuid; vname text := 'driveos.' || p_name;
begin
  if coalesce(my_role()::text, '') <> 'developer' then raise exception 'Only the developer login can change payment keys'; end if;
  if not integration_allowed(p_name) then raise exception 'Unknown key %', p_name; end if;
  if p_name = 'SQUARE_ENV' and v is not null and v not in ('sandbox','production') then raise exception 'Environment must be sandbox or production'; end if;
  select id into sid from vault.secrets where name = vname;
  if v is null then
    if sid is not null then delete from vault.secrets where id = sid; end if;
    delete from integration_meta where name = p_name;
  else
    if sid is null then perform vault.create_secret(v, vname, 'DriveOS ' || p_name);
    else perform vault.update_secret(sid, v); end if;
    insert into integration_meta(name, hint, updated_at, updated_by)
      values (p_name, case when p_name in ('SQUARE_ENV','SQUARE_LOCATION_ID') then v else right(v, 4) end, now(), auth.uid())
      on conflict (name) do update set hint = excluded.hint, updated_at = now(), updated_by = auth.uid();
  end if;
  insert into audit_log(actor, table_name, row_id, action, data)
    values (auth.uid(), 'integration_keys', p_name, case when v is null then 'cleared' else 'set' end, jsonb_build_object('name', p_name));
end $$;

create or replace function integration_status() returns table(name text, hint text, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(my_role()::text, '') <> 'developer' then raise exception 'Only the developer login can see payment keys'; end if;
  return query select m.name, m.hint, m.updated_at from integration_meta m;
end $$;

-- full value: edge functions only
create or replace function integration_get(p_name text) returns text
language sql stable security definer set search_path = public, vault as
$$ select decrypted_secret from vault.decrypted_secrets where name = 'driveos.' || p_name and integration_allowed(p_name) $$;

revoke all on function integration_get(text) from public, anon, authenticated;
grant execute on function integration_get(text) to service_role;
revoke all on function integration_set(text, text) from public, anon;
revoke all on function integration_status() from public, anon;
grant execute on function integration_set(text, text), integration_status() to authenticated;
