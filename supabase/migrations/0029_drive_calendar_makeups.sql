-- 0029 (Dec 10, 2026): instructor availability (bookable or "just ask"), school calendar location colors, make-up bookings.
--
-- Availability reuses open_slots: an instructor adds blocks one date at a time. mode = 'book' (staff book a drive into it,
-- students send a request) or 'ask' (students tap "Just ask" and text the instructor). Replaces the old "Open spots" list.
-- Make-up bookings: staff put a student from another class into a class night ahead of time. The student shows on that
-- night's roster/attendance with a Make-up badge, gets graded on that night's quizzes (saved to their own class's gradebook),
-- sees it on their schedule, and gets a reminder text (queued in outbox; demo mode / texts_live rules apply as usual).

alter table open_slots add column if not exists mode text not null default 'book' check (mode in ('book','ask'));

alter table locations add column if not exists color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$');
with p(i, c) as (values (1,'#2563eb'),(2,'#dc2626'),(3,'#16a34a'),(4,'#9333ea'),(5,'#ea580c'),(6,'#0891b2'),(7,'#ca8a04'),(8,'#db2777')),
     l as (select id, row_number() over (order by name) i from locations where color is null)
update locations set color = p.c from l join p on p.i = ((l.i - 1) % 8) + 1 where locations.id = l.id;

create table if not exists makeup_bookings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references class_sessions(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  status text not null default 'booked' check (status in ('booked','cancelled')),
  note text,
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (session_id, student_id));
alter table makeup_bookings enable row level security;
drop policy if exists mb_sel on makeup_bookings;
create policy mb_sel on makeup_bookings for select using (is_staff() or student_id in (select my_student_ids()));
drop policy if exists mb_w on makeup_bookings;
create policy mb_w on makeup_bookings for all using (is_staff()) with check (is_staff());

-- Book (or re-book) a make-up night and queue a reminder text to the student (and the parent for minors who pay through a parent).
create or replace function book_makeup(p_session uuid, p_student uuid, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; s students; cs class_sessions; c classes; loc text; school text; d text; body text; ph text;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  select * into s from students where id = p_student; if s.id is null then raise exception 'Student not found.'; end if;
  select * into cs from class_sessions where id = p_session; if cs.id is null then raise exception 'Class night not found.'; end if;
  select * into c from classes where id = cs.class_id;
  if s.class_id = cs.class_id then raise exception '% is already in this class.', s.first_name || ' ' || s.last_name; end if;
  if cs.date < (now() at time zone 'America/New_York')::date then raise exception 'That class night has already happened. Use Attendance → Add make-up student instead.'; end if;
  insert into makeup_bookings(session_id, student_id, note) values (p_session, p_student, nullif(trim(p_note), ''))
    on conflict (session_id, student_id) do update set status = 'booked', note = excluded.note, created_by = auth.uid(), created_at = now()
    returning id into v;
  select name into loc from locations where id = c.location_id;
  school := setting_text('school_name', 'Driving School');
  d := to_char(cs.date, 'Dy Mon FMDD') || ' at ' || to_char(cs.start_time, 'FMHH12:MI AM');
  body := format('%s: %s is booked for a make-up class (Class %s) on %s%s, class %s. Reply STOP to opt out.',
    school, s.first_name, coalesce(cs.class_no::text, ''), d, coalesce(' in ' || loc, ''), c.code);
  ph := nullif(trim(coalesce(s.phone, '')), '');
  if ph is not null and coalesce(s.sms_consent, true) then
    insert into outbox(channel, to_address, body, kind, student_id) values ('sms', ph, body, 'makeup', s.id);
  end if;
  begin ph := payer_phone(s); exception when others then ph := null; end;
  if ph is not null and ph is distinct from s.phone then
    insert into outbox(channel, to_address, body, kind, student_id) values ('sms', ph, body, 'makeup', s.id);
  end if;
  return v;
end $$;

create or replace function cancel_makeup(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  update makeup_bookings set status = 'cancelled' where id = p_id;
end $$;

-- Student/parent: their make-up nights.
create or replace function portal_makeups() returns table(id uuid, student_id uuid, session_id uuid, class_code text, location text, class_no int, chapters text,
  date date, start_time time, end_time time) language sql stable security definer set search_path = public as $$
  select m.id, m.student_id, cs.id, c.code, l.name, cs.class_no,
    (select string_agg(o.label, ' & ' order by o.seq) from curriculum_units o where o.version_id = c.curriculum_version_id and o.class_no = cs.class_no),
    cs.date, cs.start_time, cs.end_time
  from makeup_bookings m join class_sessions cs on cs.id = m.session_id join classes c on c.id = cs.class_id left join locations l on l.id = c.location_id
  where m.status = 'booked' and m.student_id in (select my_student_ids()) order by cs.date $$;

-- Students: every instructor's upcoming availability (bookable and "just ask"), with the instructor's cell for "just ask" texts.
drop function if exists portal_open_slots();
create or replace function portal_open_slots() returns table(id uuid, instructor_id uuid, instructor text, phone text, area text,
  starts_at timestamptz, ends_at timestamptz, note text, mode text, asked boolean) language sql stable security definer set search_path = public as $$
  select o.id, o.instructor_id, public_staff_name(p.full_name), case when o.mode = 'ask' then p.phone end, coalesce(o.area, p.area), o.starts_at, o.ends_at, o.note, o.mode,
    exists(select 1 from drive_requests r where r.slot_id = o.id and r.status = 'open' and r.student_id in (select my_student_ids()))
  from open_slots o join profiles p on p.id = o.instructor_id
  where o.status in ('open','asked') and o.starts_at > now() + interval '2 hours' and o.starts_at < now() + interval '60 days' and p.active and auth.uid() is not null
  order by o.starts_at limit 200 $$;

revoke execute on function book_makeup(uuid, uuid, text), cancel_makeup(uuid), portal_makeups(), portal_open_slots() from public, anon;
grant execute on function book_makeup(uuid, uuid, text), cancel_makeup(uuid), portal_makeups(), portal_open_slots() to authenticated;
grant select, insert, update, delete on makeup_bookings to authenticated;
