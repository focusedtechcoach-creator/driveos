-- Demo mode: sample data for showcasing, wiped by a one-way "Go live".
-- While settings.demo_mode = true:
--   * demo logins are flagged profiles.is_demo
--   * texts go only to settings.demo_text_to (if set), never to the 555-01xx demo numbers
--   * go_live_purge() may delete everything (bypassing 5-year retention) — once. It then sets demo_mode = false forever.

alter table profiles add column if not exists is_demo boolean not null default false;
insert into settings(key, value) values ('demo_mode', 'true') on conflict (key) do nothing;

-- Private key so the database itself can ask the demo-data function to load demo data (no secret ever leaves the database).
create table if not exists demo_control (id int primary key default 1 check (id = 1), seed_key uuid not null default gen_random_uuid());
alter table demo_control enable row level security;
insert into demo_control(id) values (1) on conflict do nothing;
revoke all on demo_control from anon, authenticated;

-- Retention bypass only during a Go-live purge while still in demo mode.
create or replace function purging_demo() returns boolean language sql stable security definer set search_path = public as $$
  select current_setting('app.purging', true) = 'on' and setting_text('demo_mode', 'false') = 'true' $$;

create or replace function retain_records() returns trigger language plpgsql security definer set search_path = public as $$
declare col text := tg_argv[0]; d timestamptz; yrs int;
begin
  if purging_demo() then return old; end if;
  yrs := greatest(5, coalesce(setting_num('records_retention_years', 5)::int, 5));
  d := nullif(to_jsonb(old) ->> col, '')::timestamptz;
  if d is null or d > now() - make_interval(years => yrs) then
    raise exception 'RETENTION: This record must be kept for % years (NH Saf-C 3114.05). It can be archived but not deleted until %.', yrs,
      to_char(coalesce(d, now()) + make_interval(years => yrs), 'Mon DD, YYYY');
  end if;
  return old;
end $$;

-- ---------- one demo drive, nudged to a free day if the instructor/student is busy ----------
create or replace function demo_add_drive(p_student uuid, p_obs uuid, p_inst uuid, p_veh uuid, p_day date, p_hour numeric, p_min int,
  p_status text, p_kind text default 'driver_ed', p_hour_no int default null, p_pickup text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare tz text := 'America/New_York'; d date := p_day; st timestamptz; en timestamptz; id uuid; tries int := 0;
  routes jsonb := coalesce((select value from settings where key = 'drive_routes'), '{}'::jsonb);
  topics jsonb := coalesce((select value from settings where key = 'lesson_topics'), '[]'::jsonb); rt text; tp text[];
begin
  loop
    st := (d::timestamp + make_interval(mins => (p_hour * 60)::int)) at time zone tz; en := st + make_interval(mins => p_min);
    exit when not exists(select 1 from lessons l where l.status in ('scheduled','completed') and (
        (l.instructor_id = p_inst and tstzrange(l.starts_at, l.ends_at) && tstzrange(st, en))
        or (l.student_id in (p_student, p_obs) or l.observer_id in (p_student, p_obs)) and (l.starts_at at time zone tz)::date = d));
    tries := tries + 1; if tries > 40 then return null; end if;
    d := d + case when p_status = 'completed' then -1 else 1 end;
  end loop;
  if p_status = 'completed' and en > now() then return null; end if;
  if p_hour_no is not null then
    rt := routes -> p_hour_no::text ->> 0;
    select array_agg(t.x) into tp from (select x from jsonb_array_elements_text(topics) e(x) order by md5(e.x || p_student::text || p_hour_no) limit 3) t;
  end if;
  insert into lessons(kind, student_id, observer_id, instructor_id, vehicle_id, starts_at, ends_at, actual_start, actual_end, pickup, route, hour_no, topics,
                      rating, status, created_by, created_at)
  values (p_kind, p_student, p_obs, p_inst, p_veh, st, en, case when p_status = 'completed' then st end, case when p_status = 'completed' then en end,
          coalesce(p_pickup, 'Home'), case when p_status = 'completed' then rt end, p_hour_no::text, case when p_status = 'completed' then coalesce(tp, '{}') else '{}' end,
          case when p_status = 'completed' then (array['Excellent','Good','Good','Fair'])[1 + (abs(hashtext(p_student::text || p_hour_no)) % 4)] end,
          p_status, p_inst, least(now(), st - interval '5 days'))
  returning lessons.id into id;
  return id;
end $$;

-- ---------- the demo school ----------
create or replace function seed_demo(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  tz text := 'America/New_York'; today date := (now() at time zone tz)::date;
  u_admin uuid := (p->>'admin')::uuid; u_sarah uuid := (p->>'sarah')::uuid; u_mike uuid := (p->>'mike')::uuid; u_jen uuid := (p->>'jen')::uuid;
  u_ava uuid := (p->>'ava')::uuid; u_dana uuid := (p->>'dana')::uuid; u_noah uuid := (p->>'noah')::uuid;
  l_ports uuid; l_exeter uuid; l_dover uuid; v1 uuid; v2 uuid; v3 uuid;
  c1 uuid; c2 uuid; c3 uuid; c1_start date := today - 100; c2_start date := today - 18; c3_start date := today + 2;
  sid uuid; obs uuid; r record; s record; i int; k int; n int; dday date; lid uuid; price numeric := 945; inst uuid; veh uuid;
  ids_c1 uuid[] := '{}'; ids_c2 uuid[] := '{}'; noah uuid; ava uuid; liam uuid; mia uuid; zoe uuid; emma uuid; jack uuid;
  seed_students jsonb := '[
    {"c":1,"f":"Ethan","l":"Walsh","t":"Rye","hs":"Portsmouth High School","pn":"Karen Walsh","g":true,"pay":"full"},
    {"c":1,"f":"Chloe","l":"Martin","t":"Portsmouth","hs":"Portsmouth High School","pn":"Brian Martin","g":true,"pay":"full"},
    {"c":1,"f":"Lucas","l":"Bennett","t":"Greenland","hs":"Portsmouth High School","pn":"Amy Bennett","g":true,"pay":"full"},
    {"c":1,"f":"Sophie","l":"Turner","t":"New Castle","hs":"Portsmouth High School","pn":"Mark Turner","g":true,"pay":"full"},
    {"c":1,"f":"Owen","l":"Price","t":"Portsmouth","hs":"Portsmouth High School","pn":"Julie Price","g":false,"pay":"full","done":6},
    {"c":1,"f":"Maya","l":"Collins","t":"Rye","hs":"Portsmouth High School","pn":"Steve Collins","g":false,"pay":"part","done":7},
    {"c":2,"f":"Ava","l":"Brooks","t":"Stratham","hs":"Exeter High School","pn":"Dana Brooks","pay":"part","done":3},
    {"c":2,"f":"Liam","l":"Carter","t":"Exeter","hs":"Exeter High School","pn":"Rachel Carter","pay":"full","done":2,"forfeit":"unpaid"},
    {"c":2,"f":"Mia","l":"Diaz","t":"Hampton","hs":"Winnacunnet High School","pn":"Carlos Diaz","pay":"full","done":1,"forfeit":"paid"},
    {"c":2,"f":"Jack","l":"Foley","t":"Exeter","hs":"Exeter High School","pn":"Erin Foley","pay":"deposit","done":0},
    {"c":2,"f":"Emma","l":"Reyes","t":"Newfields","hs":"Exeter High School","pn":"Luis Reyes","pay":"full","done":2},
    {"c":2,"f":"Ben","l":"Ortiz","t":"Kensington","hs":"Exeter High School","pn":"Nina Ortiz","pay":"none","done":0},
    {"c":2,"f":"Lily","l":"Shaw","t":"Stratham","hs":"Exeter High School","pn":"Paul Shaw","pay":"full","done":3},
    {"c":2,"f":"Ryan","l":"Hale","t":"Hampton","hs":"Winnacunnet High School","pn":"Tina Hale","pay":"deposit","done":1},
    {"c":2,"f":"Zoe","l":"Park","t":"Exeter","hs":"Home School","pn":null,"adult":true,"pay":"deposit","done":2},
    {"c":2,"f":"Caleb","l":"Ward","t":"Brentwood","hs":"Exeter High School","pn":"Holly Ward","pay":"full","done":1}
  ]';
  outline record; sess uuid; absent boolean; wrong int; gi uuid; pnum int := 100;
begin
  if setting_text('demo_mode', 'false') <> 'true' then raise exception 'The app is live. Demo data can''t be loaded.'; end if;
  if exists(select 1 from students) then raise exception 'Demo data is already loaded (or real students exist).'; end if;
  perform set_config('app.importing', 'on', true);

  select id into l_ports from locations where name = 'Portsmouth' limit 1;
  select id into l_exeter from locations where name = 'Exeter' limit 1;
  select id into l_dover from locations where name = 'Dover' limit 1;
  l_ports := coalesce(l_ports, (select id from locations order by name limit 1));
  l_exeter := coalesce(l_exeter, l_ports); l_dover := coalesce(l_dover, l_ports);

  -- teachers, licenses, pay, cars
  insert into instructors(profile_id, cert_number, license_active_date, license_expires, cert_type) values
    (u_sarah, '4471', today - 900, today + 41, 'standard'), (u_mike, '4502', today - 400, today + 330, 'standard'), (u_jen, '4618', today - 60, today + 670, 'provisional');
  insert into pay_rates(profile_id, classroom_hour, drive_hour, observation_hour, office_hour, private_hour) values
    (u_sarah, 35, 35, 10, 0, 45), (u_mike, 32, 35, 10, 0, 45), (u_jen, 30, 32, 10, 0, 40), (u_admin, 0, 0, 0, 22, 0);
  insert into vehicles(plate, description, vin, dual_control, passenger_mirror, student_driver_sign, first_aid_kit, inspection_current, insurance_current, instructor_id) values
    ('5821 DS', '2024 Toyota Corolla', 'DEMO1HGCV1F30LA000001', true, true, true, true, true, true, u_sarah) returning id into v1;
  insert into vehicles(plate, description, vin, dual_control, passenger_mirror, student_driver_sign, first_aid_kit, inspection_current, insurance_current, instructor_id) values
    ('5822 DS', '2023 Honda Civic', 'DEMO1HGCV1F30LA000002', true, true, true, true, true, true, u_mike) returning id into v2;
  insert into vehicles(plate, description, vin, dual_control, passenger_mirror, student_driver_sign, first_aid_kit, inspection_current, insurance_current, instructor_id) values
    ('5823 DS', '2022 Subaru Impreza', 'DEMO1HGCV1F30LA000003', true, true, true, true, false, true, u_jen) returning id into v3;

  -- classes: one finished, one in progress, one starting this weekend (not onboarded yet → Day one)
  insert into classes(code, location_id, instructor_id, instructor_ids, course_type, start_date, end_date, meets, status, onboarded_at, dsmv99_sent_at)
    values (to_char(c1_start, 'MMDD') || '.6P', l_ports, u_sarah, array[u_sarah], 'weeknight', c1_start, c1_start + 32, 'Mon / Wed / Thu · 6–8 PM', 'completed', c1_start, c1_start + 3) returning id into c1;
  insert into classes(code, location_id, instructor_id, instructor_ids, course_type, start_date, end_date, meets, status, onboarded_at)
    values (to_char(c2_start, 'MMDD') || '.6E', l_exeter, u_mike, array[u_mike, u_jen], 'weeknight', c2_start, c2_start + 32, 'Mon / Wed / Thu · 6–8 PM', 'active', c2_start) returning id into c2;
  insert into classes(code, location_id, instructor_id, instructor_ids, course_type, start_date, end_date, meets, status)
    values (to_char(c3_start, 'MMDD') || '.6D', l_dover, u_jen, array[u_jen], 'weekend', c3_start, c3_start + 49, 'Sat & Sun · 8–10 AM', 'upcoming') returning id into c3;

  for i in 1..15 loop
    insert into class_sessions(class_id, session_no, class_no, date, start_time, end_time, topic, taught_by, is_motorcycle, is_tractor_trailer)
      values (c1, i, i, c1_start + ((i - 1) * 7) / 3, '18:00', '20:00', 'Class ' || i, case when i = 9 then u_mike else u_sarah end, i = 5, i = 6),
             (c2, i, i, c2_start + ((i - 1) * 7) / 3, '18:00', '20:00', 'Class ' || i, case when i in (4, 7) then u_jen else u_mike end, i = 5, i = 6),
             (c3, i, i, c3_start + ((i - 1) * 7) / 2, '08:00', '10:00', 'Class ' || i, u_jen, i = 5, i = 6);
  end loop;

  -- grade items follow the state outline (a test per chapter, 80-question final)
  insert into grade_items(class_id, name, kind, max_points, sort, outline_seq)
    select c.id, case when o.label = 'Final' then 'Final exam' else o.label || ' test' end, case when o.label = 'Final' then 'final' else 'test' end, o.questions, o.seq, o.seq
    from course_outline o cross join (values (c1), (c2), (c3)) c(id) where o.has_test;

  -- students
  for s in select * from jsonb_to_recordset(seed_students) as x(c int, f text, l text, t text, hs text, pn text, g boolean, pay text, done int, forfeit text, adult boolean) loop
    pnum := pnum + 1;
    insert into students(kind, first_name, last_name, dob, phone, email, address, city, state, zip, high_school, class_id, parent_name, parent_phone, parent_email, payer,
      birth_cert, vision_ok, contract_signed, sign_test, family_10h, policy_signed_at, night_consent, sms_consent, status, onboarded_at, onboarded_by, created_at)
    values ('driver_ed', s.f, s.l,
      case when coalesce(s.adult, false) then today - interval '18 years 3 months' else today - interval '16 years' + make_interval(days => (pnum * 17) % 200) end,
      '(603) 555-01' || lpad((pnum - 100)::text, 2, '0'), lower(s.f) || '.' || lower(s.l) || '@example.com',
      (10 + pnum) || ' ' || (array['Maple St','Ocean Blvd','Front St','Washington Rd','High St','Elm St','Lafayette Rd','Winnicut Rd'])[1 + pnum % 8], s.t, 'NH',
      case s.t when 'Portsmouth' then '03801' when 'Rye' then '03870' when 'Greenland' then '03840' when 'New Castle' then '03854' when 'Stratham' then '03885'
               when 'Exeter' then '03833' when 'Hampton' then '03842' when 'Newfields' then '03856' when 'Kensington' then '03833' else '03833' end,
      s.hs, case s.c when 1 then c1 else c2 end, s.pn,
      case when s.pn is null then null else '(603) 555-01' || lpad((pnum - 60)::text, 2, '0') end,
      case when s.pn is null then null else lower(split_part(s.pn, ' ', 1)) || '.' || lower(s.l) || '@example.com' end,
      case when coalesce(s.adult, false) then 'student' else 'parent' end,
      true, true, s.f <> 'Ben', s.c = 1 or s.f in ('Ava', 'Lily', 'Emma'), s.c = 1, case when s.c = 1 then c1_start else c2_start end + time '18:30',
      s.f in ('Ava', 'Owen'), true, 'enrolled', case when s.c = 1 then c1_start else c2_start end + time '18:20', case when s.c = 1 then u_sarah else u_mike end,
      case when s.c = 1 then c1_start - 20 else c2_start - 25 end)
    returning id into sid;
    if s.c = 1 then ids_c1 := ids_c1 || sid; else ids_c2 := ids_c2 || sid; end if;
    case s.f when 'Ava' then ava := sid; when 'Liam' then liam := sid; when 'Mia' then mia := sid; when 'Zoe' then zoe := sid; when 'Emma' then emma := sid; when 'Jack' then jack := sid; else null; end case;

    -- tuition (deposit + balance) and what's been paid
    price := 945;
    insert into charges(student_id, kind, description, amount, created_by, created_at) values
      (sid, 'deposit', 'Deposit — Weeknight', 395, u_admin, case when s.c = 1 then c1_start - 20 else c2_start - 25 end),
      (sid, 'balance', 'Tuition balance — Weeknight', price - 395, u_admin, case when s.c = 1 then c1_start else c2_start end);
    if s.pay in ('full', 'part', 'deposit') then
      insert into payments(student_id, amount, fee, method, reference, square_payment_id, recorded_by, created_at)
        values (sid, 395, case when pnum % 3 = 0 then 11.85 else 0 end, case pnum % 3 when 0 then 'square' when 1 then 'venmo' else 'check' end,
                case pnum % 3 when 0 then 'DEMO-RCPT-' || pnum when 1 then '@' || lower(s.f) || '-family' else 'Check #' || (1000 + pnum) end,
                case when pnum % 3 = 0 then 'DEMO-SQ-' || pnum || '-a' end, u_admin, case when s.c = 1 then c1_start - 20 else c2_start - 25 end);
    end if;
    if s.pay = 'full' then
      insert into payments(student_id, amount, fee, method, reference, square_payment_id, recorded_by, created_at)
        values (sid, price - 395, case when pnum % 2 = 0 then 16.50 else 0 end, case when pnum % 2 = 0 then 'square' else 'cash' end,
                case when pnum % 2 = 0 then 'DEMO-RCPT-' || pnum || 'b' else 'Cash at class' end, case when pnum % 2 = 0 then 'DEMO-SQ-' || pnum || '-b' end,
                case when s.c = 1 then u_sarah else u_mike end, case when s.c = 1 then c1_start + 2 else c2_start + 2 end);
    elsif s.pay = 'part' then
      insert into payments(student_id, amount, method, reference, recorded_by, created_at) values (sid, 300, 'cash', 'Cash at class', case when s.c = 1 then u_sarah else u_mike end, case when s.c = 1 then c1_start + 4 else c2_start + 4 end);
    end if;
  end loop;

  -- private (adult) student who pays for his own drives
  insert into students(kind, first_name, last_name, dob, phone, email, address, city, state, zip, payer, birth_cert, vision_ok, contract_signed, sms_consent, status, onboarded_at, onboarded_by, notes, created_at)
    values ('private', 'Noah', 'Evans', today - interval '19 years 4 months', '(603) 555-0199', 'noah.evans@example.com', '66 Central Ave', 'Dover', 'NH', '03820', 'student',
            true, true, true, true, 'enrolled', today - 30, u_admin, 'Adult refresher — wants highway and parallel parking before road test.', today - 30)
    returning id into noah;

  -- classroom: chapter marks + attendance for every session held so far
  for k in 1..2 loop
    for outline in select o.seq, o.class_no, o.has_test, o.questions, cs.id sess_id, cs.date from course_outline o
        join class_sessions cs on cs.class_id = (case k when 1 then c1 else c2 end) and cs.class_no = o.class_no where cs.date < today order by o.seq loop
      foreach sid in array (case k when 1 then ids_c1 else ids_c2 end) loop
        absent := (sid = liam and outline.class_no = 3) or (sid = mia and outline.class_no = 5) or (sid = jack and outline.class_no = 2) or (k = 1 and sid = ids_c1[6] and outline.class_no = 7);
        insert into chapter_marks(student_id, outline_seq, status, session_id, essay_received, essay_words, made_up, updated_by, updated_at)
          values (sid, outline.seq, case when absent then 'absent' else 'present' end, outline.sess_id,
                  absent and sid <> mia, case when absent and sid <> mia then 520 end, absent and k = 1, case k when 1 then u_sarah else u_mike end, outline.date + time '20:05')
          on conflict (student_id, outline_seq) do nothing;
        insert into attendance(session_id, student_id, status, minutes, good_cause, absence_reason, recorded_by, recorded_at)
          values (outline.sess_id, sid, case when absent then 'absent' else 'present' end, case when absent then 0 else 120 end, absent and sid <> mia,
                  case when absent then case when sid = liam then 'Sick — note from parent' when sid = jack then 'Away game' else 'No reason given' end end,
                  case k when 1 then u_sarah else u_mike end, outline.date + time '20:05')
          on conflict (session_id, student_id) do nothing;
        if outline.has_test then
          select id into gi from grade_items where class_id = (case k when 1 then c1 else c2 end) and outline_seq = outline.seq;
          wrong := case when outline.questions >= 80 then 4 + abs(hashtext(sid::text)) % 12 else abs(hashtext(sid::text || outline.seq)) % 4 end;
          insert into grades(item_id, student_id, points, wrong, is_makeup, entered_by, updated_at)
            values (gi, sid, outline.questions - wrong, wrong, absent, case k when 1 then u_sarah else u_mike end, outline.date + time '20:10')
            on conflict (item_id, student_id) do nothing;
        end if;
      end loop;
    end loop;
  end loop;

  -- drives. Pairs ride together: one drives, the other observes.
  -- Finished class: four graduates with 10 hours each (6×1h, 2×2h); two still finishing.
  for i in 1..6 loop
    sid := ids_c1[i]; obs := ids_c1[case when i % 2 = 1 then i + 1 else i - 1 end];
    inst := case when i <= 2 then u_sarah when i <= 4 then u_mike else u_jen end; veh := case when i <= 2 then v1 when i <= 4 then v2 else v3 end;
    n := case when i <= 4 then 8 when i = 5 then 6 else 7 end;
    for k in 1..n loop
      perform demo_add_drive(sid, obs, inst, veh, c1_start + 3 + k * 6 + (i % 2) * 2, case when i % 2 = 1 then 15.5 else 17.5 end - case when k > 6 then 1 else 0 end,
                             case when k > 6 then 120 else 60 end, 'completed', 'driver_ed', k, (array['Home', 'Portsmouth High School', 'Home'])[1 + k % 3]);
    end loop;
  end loop;
  -- the two still finishing get 2-hour drives coming up
  perform demo_add_drive(ids_c1[5], ids_c1[6], u_jen, v3, today + 3, 15, 120, 'scheduled', 'driver_ed', 7, 'Portsmouth High School');
  perform demo_add_drive(ids_c1[5], null, u_jen, v3, today + 8, 15, 120, 'scheduled', 'driver_ed', 8, 'Home');
  perform demo_add_drive(ids_c1[6], ids_c1[5], u_jen, v3, today + 5, 15, 120, 'scheduled', 'driver_ed', 8, 'Home');

  -- class in progress
  i := 0;
  for s in select x.f, x.done, x.forfeit from jsonb_to_recordset(seed_students) as x(c int, f text, done int, forfeit text) where x.c = 2 loop
    i := i + 1; sid := ids_c2[i]; obs := ids_c2[case when i % 2 = 1 then least(i + 1, 10) else i - 1 end];
    inst := case when i % 3 = 0 then u_jen when i % 3 = 1 then u_mike else u_sarah end; veh := case when i % 3 = 0 then v3 when i % 3 = 1 then v2 else v1 end;
    for k in 1..coalesce(s.done, 0) loop
      perform demo_add_drive(sid, obs, inst, veh, c2_start + 2 + k * 4 + i % 3, 15 + (i % 3) * 1.5, 60, 'completed', 'driver_ed', k, case when k % 2 = 0 then 'Exeter High School' else 'Home' end);
    end loop;
    if s.forfeit is not null then
      lid := demo_add_drive(sid, null, inst, veh, today - 2 - i % 2, 16, 60, 'scheduled', 'driver_ed', coalesce(s.done, 0) + 1, 'Home');
      perform set_config('app.importing', 'off', true);
      update lessons set status = 'forfeit', cancelled_at = starts_at - interval '20 hours', cancel_reason = 'Forfeited from the text link (within 24 hours)' where id = lid;
      perform set_config('app.importing', 'on', true);
      if s.forfeit = 'paid' then
        insert into payments(student_id, amount, fee, method, reference, square_payment_id, recorded_by, created_at)
          values (sid, setting_num('forfeit_fee', 130), round(setting_num('forfeit_fee', 130) * 0.03, 2), 'square', 'DEMO-RCPT-FF' || i, 'DEMO-SQ-FF-' || i, null, now() - interval '1 day');
        update charges set status = 'paid' where lesson_id = lid and kind = 'forfeit';
      end if;
    end if;
  end loop;
  -- upcoming drives this week (these show on Today / Schedule and in the student's app)
  perform demo_add_drive(ava, ids_c2[8], u_mike, v2, today + 2, 15.5, 60, 'scheduled', 'driver_ed', 4, 'Exeter High School');
  perform demo_add_drive(ava, null, u_mike, v2, today + 6, 15.5, 60, 'scheduled', 'driver_ed', 5, 'Home');
  perform demo_add_drive(emma, ids_c2[6], u_sarah, v1, today + 1, 16, 60, 'scheduled', 'driver_ed', 3, 'Exeter High School');
  perform demo_add_drive(ids_c2[7], ava, u_sarah, v1, today, 17.5, 60, 'scheduled', 'driver_ed', 4, 'Home');
  perform demo_add_drive(zoe, null, u_jen, v3, today + 1, 10, 60, 'scheduled', 'driver_ed', 3, 'Home');
  perform demo_add_drive(ids_c2[10], ids_c2[9], u_mike, v2, today + 3, 14, 60, 'scheduled', 'driver_ed', 2, 'Exeter High School');
  perform demo_add_drive(mia, null, u_jen, v3, today + 4, 15, 60, 'scheduled', 'driver_ed', 2, 'Winnacunnet High School');

  -- private drives for Noah (billed per drive)
  for k in 1..2 loop
    lid := demo_add_drive(noah, null, u_sarah, v1, today - 20 + k * 7, 10, 90, 'completed', 'private', null, '66 Central Ave, Dover');
    insert into charges(student_id, kind, description, amount, lesson_id, created_by, created_at) values (noah, 'private_drive', 'Private drive — 1.5 hr', 225, lid, u_sarah, now() - make_interval(days => 20 - k * 7));
  end loop;
  insert into payments(student_id, amount, fee, method, reference, square_payment_id, created_at) values (noah, 225, 6.75, 'square', 'DEMO-RCPT-NE1', 'DEMO-SQ-NE1', now() - interval '12 days');
  perform demo_add_drive(noah, null, u_sarah, v1, today + 4, 10, 90, 'scheduled', 'private', null, '66 Central Ave, Dover');

  -- graduates: green cards → their records lock automatically
  for i in 1..4 loop
    update students set status = 'completed', completed_at = (c1_start + 60)::timestamp + make_interval(days => i) where id = ids_c1[i];
    insert into green_cards(student_id, cert_no, status, classroom_hours, btw_hours, obs_hours, completed_on, issued_at, issued_by, printed_at)
      values (ids_c1[i], 'D' || to_char(today, 'YY') || lpad((4100 + i)::text, 5, '0'), 'issued', 30, 10, 6, c1_start + 60 + i, (c1_start + 61 + i)::timestamp + time '10:00', u_admin, (c1_start + 61 + i)::timestamp + time '10:05');
  end loop;

  -- scheduling activity
  insert into open_slots(instructor_id, starts_at, ends_at, area, note, status) values
    (u_sarah, ((today + 3)::timestamp + time '13:00') at time zone tz, ((today + 3)::timestamp + time '15:00') at time zone tz, 'Portsmouth / Rye', 'Can pick up from school', 'open'),
    (u_jen, ((today + 5)::timestamp + time '09:00') at time zone tz, ((today + 5)::timestamp + time '11:00') at time zone tz, 'Dover / Durham', null, 'asked'),
    (u_mike, ((today + 7)::timestamp + time '16:00') at time zone tz, ((today + 7)::timestamp + time '18:00') at time zone tz, 'Exeter / Stratham', 'Highway practice', 'open');
  insert into drive_requests(student_id, kind, availability, message, status, requested_by, created_at) values
    (jack, 'book', 'Weekdays after 3:30, pickup at Exeter High', 'First drive — a little nervous!', 'open', null, now() - interval '5 hours'),
    (ids_c2[6], 'book', 'Saturday mornings', null, 'open', null, now() - interval '1 day');
  insert into drive_requests(student_id, kind, slot_id, preferred_instructor_id, availability, status, created_at)
    select ids_c2[9], 'book', id, instructor_id, 'Open spot: ' || to_char(starts_at at time zone tz, 'Dy Mon FMDD FMHH12:MI AM'), 'open', now() - interval '2 hours'
    from open_slots where instructor_id = u_jen limit 1;

  -- logins: Ava (student), her mom Dana (parent, payments only), Noah (adult, pays himself)
  insert into student_users(student_id, profile_id, relation) values (ava, u_ava, 'student'), (ava, u_dana, 'parent'), (noah, u_noah, 'student');

  -- messages and instructor notes
  insert into messages(student_id, sender_id, body, created_at) values
    (ava, u_mike, 'Nice work on lane changes today, Ava. Next drive we''ll start highway merging.', now() - interval '3 days'),
    (ava, u_ava, 'Thanks! Can you pick me up at school on Thursday instead of home?', now() - interval '2 days 20 hours'),
    (ava, u_mike, 'Sure — I''ll be at the front loop at 3:30.', now() - interval '2 days 19 hours'),
    (ava, u_dana, 'Hi, is the rest of the balance due before the final exam?', now() - interval '1 day'),
    (noah, u_noah, 'Could we spend most of the next drive on parallel parking?', now() - interval '6 hours');
  insert into lesson_notes(student_id, author_id, body, created_at) values
    (ava, u_mike, 'Smooth braking, good mirror checks. Still drifting toward the line on right turns.', now() - interval '3 days'),
    (liam, u_sarah, 'Forfeited last drive — remind about the 24-hour rule.', now() - interval '1 day'),
    (ids_c1[5], u_jen, 'Ready for highway. Mock DMV route next.', now() - interval '9 days');

  -- a little text history for the Texts page
  insert into outbox(channel, to_address, body, kind, student_id, status, created_at, sent_at)
    select 'sms', st.phone, setting_text('school_name', 'Driving School') || ': Hi ' || st.first_name || '! Your drive is booked. Need to change it? Use the app at least 24 hrs before. Reply STOP to opt out.',
           'booked', st.id, 'sent', now() - interval '4 days', now() - interval '4 days'
    from students st where st.id in (ava, emma, zoe);

  perform set_config('app.importing', 'off', true);
  return jsonb_build_object('classes', 3, 'students', (select count(*) from students), 'drives', (select count(*) from lessons),
                            'graduated', (select count(*) from students where locked_at is not null));
end $$;

-- ---------- Go live: delete every demo record, once ----------
create or replace function go_live_purge() returns jsonb language plpgsql security definer set search_path = public as $$
declare n_students int; n_lessons int;
begin
  if setting_text('demo_mode', 'false') <> 'true' then raise exception 'The app is already live.'; end if;
  select count(*) into n_students from students; select count(*) into n_lessons from lessons;
  perform set_config('app.purging', 'on', true);
  perform set_config('app.importing', 'on', true);
  perform set_config('app.unlocking', 'on', true);
  delete from outbox; delete from action_links; delete from invites; delete from square_checkouts; delete from messages; delete from lesson_notes;
  delete from drive_requests; delete from open_slots; delete from grades; delete from grade_items; delete from attendance; delete from chapter_marks;
  delete from green_cards; delete from charges; delete from payments; delete from student_documents; delete from class_documents; delete from records_exports;
  delete from pay_items; delete from student_users; delete from lessons; delete from students; delete from class_sessions; delete from classes;
  delete from vehicles;
  delete from instructors where profile_id in (select id from profiles where is_demo);
  delete from pay_rates where profile_id in (select id from profiles where is_demo);
  update settings set value = 'false', updated_at = now() where key = 'demo_mode';
  insert into settings(key, value) values ('went_live_at', to_jsonb(now())) on conflict (key) do update set value = excluded.value, updated_at = now();
  delete from settings where key = 'demo_text_to';
  delete from audit_log;
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), 'settings', 'demo_mode', 'WENT_LIVE', jsonb_build_object('demo_students_deleted', n_students, 'demo_drives_deleted', n_lessons));
  perform set_config('app.purging', 'off', true);
  return jsonb_build_object('students', n_students, 'drives', n_lessons);
end $$;

revoke execute on function demo_add_drive(uuid, uuid, uuid, uuid, date, numeric, int, text, text, int, text), seed_demo(jsonb), go_live_purge(), purging_demo() from public, anon, authenticated;

-- Demo logins don't count: the one-time Developer setup still appears until a real account exists.
create or replace function needs_bootstrap() returns boolean language sql stable security definer set search_path = public as
$$ select not exists(select 1 from profiles where not is_demo) $$;
