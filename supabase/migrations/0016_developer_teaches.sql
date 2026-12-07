-- A developer who also teaches: profiles.teaches = true makes the developer account a full teacher
-- (visible to staff, assignable to classes and drives, teacher home screen) while keeping developer powers.
alter table profiles add column if not exists teaches boolean not null default false;
update profiles set teaches = true where role = 'developer' and not is_demo;   -- 603: Josh teaches

create or replace function is_teacher(p profiles) returns boolean language sql immutable as
$$ select p.role in ('instructor','admin') or (p.role = 'developer' and p.teaches) $$;

-- staff can see a developer who teaches (still can't edit them: p_admin keeps developers locked to developers)
drop policy if exists p_sel on profiles;
create policy p_sel on profiles for select using (
  id = auth.uid() or (is_staff() and (role <> 'developer' or teaches or my_role() = 'developer')));

create or replace function portal_instructors() returns table(id uuid, full_name text, phone text, area text) language sql stable security definer set search_path = public as
$$ select id, public_staff_name(full_name), phone, area from profiles p where is_teacher(p) and active and auth.uid() is not null order by full_name $$;

create or replace function join_class(p_class uuid, p_instructor uuid default null) returns uuid[] language plpgsql security definer set search_path = public as $$
declare who uuid := coalesce(p_instructor, auth.uid()); c classes; pr profiles;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  select * into c from classes where id = p_class; if c.id is null then raise exception 'Class not found.'; end if;
  select * into pr from profiles where id = who and active;
  if pr.id is null or not is_teacher(pr) then raise exception 'Only teachers can be on a teaching team.'; end if;
  if who <> auth.uid() and not (is_admin() or c.instructor_id = auth.uid() or auth.uid() = any(coalesce(c.instructor_ids, '{}'))) then
    raise exception 'Only this class''s teachers can add someone else.'; end if;
  if c.instructor_id = who or who = any(coalesce(c.instructor_ids, '{}')) then return c.instructor_ids; end if;
  update classes set instructor_ids = array_append(coalesce(instructor_ids, '{}'), who) where id = p_class;
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), 'classes', p_class::text, 'TEAM_JOIN',
    jsonb_build_object('class', c.code, 'instructor', pr.full_name));
  return array_append(coalesce(c.instructor_ids, '{}'), who);
end $$;
revoke execute on function join_class(uuid, uuid) from public, anon;
grant execute on function join_class(uuid, uuid) to authenticated;
