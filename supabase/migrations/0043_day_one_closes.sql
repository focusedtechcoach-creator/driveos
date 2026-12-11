-- 0043: Day one is a one-time step. Once a class's first night has passed:
--  * the opening-day form (QR code / texted link) is closed — demo mode included, so the demo works like live;
--  * only an Admin (admin or developer login) can add a student to the class (NH: no enrollment after the
--    course starts, Saf-C 3110.09; Admin handles the rare exception). Imports, demo data and server jobs are unaffected
--    (the opening-day form can't add anyone because it is closed).
create or replace function class_first_date(p_class uuid) returns date language sql stable security definer set search_path = public as $$
  select coalesce((select min(date) from class_sessions where class_id = p_class), (select start_date from classes where id = p_class)) $$;

create or replace function intake_open(c classes) returns boolean language sql stable security definer set search_path = public as $$
  select c.start_date is not null and current_date between c.start_date - 14 and coalesce(class_first_date(c.id), c.start_date) $$;

create or replace function students_enroll_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or new.class_id is null or new.kind <> 'driver_ed' or current_setting('app.importing', true) = 'on' or current_setting('app.seeding', true) = 'on' then return new; end if;
  if tg_op = 'UPDATE' and new.class_id is not distinct from old.class_id then return new; end if;
  if class_first_date(new.class_id) < (now() at time zone 'America/New_York')::date and not coalesce(is_state_admin(), false) then
    raise exception 'This class has already started — NH does not allow enrollment after the course starts. Only an Admin can add a student now.';
  end if;
  return new;
end $$;
drop trigger if exists trg_students_enroll_guard on students;
create trigger trg_students_enroll_guard before insert or update of class_id on students for each row execute function students_enroll_guard();
