-- Run in two steps: Postgres can't use a new enum value in the same transaction that adds it.
-- Step 1
alter type app_role add value if not exists 'office' after 'admin';

-- Step 2 (separate transaction)
-- Office = full admin rights, office dashboard. Admin = full rights, teacher dashboard (admins teach).
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('developer','admin','office'), false) $$;
create or replace function is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('developer','admin','office','instructor'), false) $$;
create or replace function portal_instructors() returns table(id uuid, full_name text, phone text, area text) language sql stable security definer set search_path = public as
$$ select id, public_staff_name(full_name), phone, area from profiles where role in ('instructor','admin') and active and auth.uid() is not null order by full_name $$;
create or replace function sender_names(ids uuid[]) returns table(id uuid, full_name text, role app_role) language sql stable security definer set search_path = public as
$$ select id, case when is_staff() or role not in ('developer','admin','office','instructor') then full_name else public_staff_name(full_name) end, role from profiles where id = any(ids) and auth.uid() is not null $$;
update profiles set role = 'office' where is_demo and full_name = 'Kelly Morgan';
