-- Teaching team: any instructor can join a class; the class's teachers can add others.
-- Membership is kept for the rest of the class (classes.instructor_ids).
create or replace function join_class(p_class uuid, p_instructor uuid default null) returns uuid[] language plpgsql security definer set search_path = public as $$
declare who uuid := coalesce(p_instructor, auth.uid()); c classes; r app_role;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  select * into c from classes where id = p_class; if c.id is null then raise exception 'Class not found.'; end if;
  select role into r from profiles where id = who and active;
  if r is null or r not in ('instructor', 'admin') then raise exception 'Only teachers can be on a teaching team.'; end if;
  -- you can add yourself; adding someone else takes a teacher of this class (or Admin/Office)
  if who <> auth.uid() and not (is_admin() or c.instructor_id = auth.uid() or auth.uid() = any(coalesce(c.instructor_ids, '{}'))) then
    raise exception 'Only this class''s teachers can add someone else.'; end if;
  if c.instructor_id = who or who = any(coalesce(c.instructor_ids, '{}')) then return c.instructor_ids; end if;
  update classes set instructor_ids = array_append(coalesce(instructor_ids, '{}'), who) where id = p_class;
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), 'classes', p_class::text, 'TEAM_JOIN',
    jsonb_build_object('class', c.code, 'instructor', (select full_name from profiles where id = who)));
  return array_append(coalesce(c.instructor_ids, '{}'), who);
end $$;
revoke execute on function join_class(uuid, uuid) from public, anon;
grant execute on function join_class(uuid, uuid) to authenticated;

-- whoever is set as "Taught by" on a class night joins the team for the rest of the class
create or replace function session_teacher_joins() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.taught_by is not null and new.taught_by is distinct from old.taught_by then
    update classes set instructor_ids = array_append(coalesce(instructor_ids, '{}'), new.taught_by)
      where id = new.class_id and instructor_id is distinct from new.taught_by and not (new.taught_by = any(coalesce(instructor_ids, '{}')));
  end if;
  return new;
end $$;
drop trigger if exists trg_session_teacher_joins on class_sessions;
create trigger trg_session_teacher_joins after update of taught_by on class_sessions for each row execute function session_teacher_joins();
revoke execute on function session_teacher_joins() from public, anon, authenticated;
