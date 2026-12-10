-- 0030 (Dec 10, 2026): full-size demo school, so the drive calendar can be shown the way a busy school looks.
-- Adds 6 demo instructors (9 demo instructors in all, plus the school's real staff), one active class per classroom
-- (Portsmouth, Dover, Epping, North Hampton, plus the Exeter demo class topped up), about 28 students each,
-- completed and upcoming drives, and each instructor's availability for the next 3 weeks.
-- Called by the demo-data edge function after seed_demo (new loads and resets), or once with action "scale"
-- on a demo that's already loaded. Demo mode only. Everything it adds is removed by Reset / Go live like the rest of the demo.

create or replace function public.seed_demo_scale(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  tz text := 'America/New_York'; today date := (now() at time zone tz)::date; mon date;
  u_admin uuid := (p->>'admin')::uuid;
  u_sarah uuid := (p->>'sarah')::uuid; u_mike uuid := (p->>'mike')::uuid; u_jen uuid := (p->>'jen')::uuid;
  u_lisa uuid := (p->>'lisa')::uuid; u_tony uuid := (p->>'tony')::uuid; u_rachel uuid := (p->>'rachel')::uuid;
  u_amanda uuid := (p->>'amanda')::uuid; u_dan uuid := (p->>'dan')::uuid; u_chris uuid := (p->>'chris')::uuid;
  firsts text[] := array['Aiden','Harper','Mason','Ella','Logan','Avery','Jacob','Grace','Wyatt','Nora','Carter','Lucy','Hunter','Addison','Dylan','Brooke','Tyler','Paige',
    'Gavin','Kayla','Cole','Megan','Nathan','Abby','Evan','Jenna','Connor','Molly','Ian','Riley','Sean','Hailey','Luke','Morgan','Jake','Claire','Max','Delia','Trevor','Sadie',
    'Brady','Leah','Colin','Ivy','Derek','Tessa','Grant','Elise','Adam','Faith','Blake','Quinn','Seth','Rose','Kyle','Anna','Drew','Jade','Owen','Mila'];
  lasts text[] := array['Murphy','Sullivan','Doyle','Fitzgerald','Kelley','Lavoie','Gagnon','Pelletier','Roy','Cote','Bouchard','Morin','Nadeau','Thibodeau','Fortin','Levesque',
    'Hayes','Brennan','Quinn','Donovan','Shea','Lynch','Burke','Casey','Nolan','Riley','Keane','Flynn','Callahan','Dunn','Ward','Foster','Grady','Healey','Knox','Lowe','Mercer','Pratt',
    'Rowe','Stone','Tate','Vance','Webb','York','Abbott','Barry','Chase','Dwyer','Emery','Frost'];
  cfg jsonb; cl record; cid uuid; cstart date; pool uuid[]; inst uuid; obs uuid; veh uuid; sid uuid; sids uuid[]; j int; k int; n int; need int; pn int := 300;
  towns text[]; t text; dday date; hr numeric; dow int; sess record; absent boolean; wrong int; gi uuid; added int := 0; s_tot int := 0;
  i int; w int; ins record; alln uuid[] := '{}';
begin
  if setting_text('demo_mode', 'false') <> 'true' then raise exception 'The app is live. Demo data can''t be loaded.'; end if;
  if exists(select 1 from instructors where profile_id = u_lisa) then raise exception 'The full-size demo is already loaded.'; end if;
  perform set_config('app.importing', 'on', true);
  mon := today - ((extract(isodow from today)::int) - 1);

  -- six more demo instructors
  insert into instructors(profile_id, cert_number, license_active_date, license_expires, cert_type) values
    (u_lisa, '4655', today - 700, today + 400, 'standard'), (u_tony, '4671', today - 500, today + 52, 'standard'),
    (u_rachel, '4689', today - 300, today + 760, 'standard'), (u_amanda, '4702', today - 120, today + 610, 'provisional'),
    (u_dan, '4715', today - 1000, today + 210, 'standard'), (u_chris, '4733', today - 650, today + 330, 'standard')
  on conflict (profile_id) do nothing;
  insert into pay_rates(profile_id, classroom_hour, drive_hour, observation_hour, office_hour, private_hour) values
    (u_lisa, 33, 35, 10, 0, 45), (u_tony, 32, 34, 10, 0, 45), (u_rachel, 32, 34, 10, 0, 45), (u_amanda, 30, 32, 10, 0, 40), (u_dan, 35, 35, 10, 0, 45), (u_chris, 33, 35, 10, 0, 45)
  on conflict (profile_id) do nothing;
  insert into vehicles(plate, description, vin, dual_control, passenger_mirror, student_driver_sign, first_aid_kit, inspection_current, insurance_current, instructor_id)
  select x.plate, x.descr, 'DEMO1HGCV1F30LA0000' || x.n, true, true, true, true, true, true, x.inst
  from (values ('5824 DS', '2024 Toyota Corolla', '04', u_lisa), ('5825 DS', '2023 Hyundai Elantra', '05', u_tony), ('5826 DS', '2024 Honda Civic', '06', u_rachel),
               ('5827 DS', '2022 Toyota Corolla', '07', u_amanda), ('5828 DS', '2023 Subaru Impreza', '08', u_dan), ('5829 DS', '2024 Kia Forte', '09', u_chris)) x(plate, descr, n, inst)
  where not exists (select 1 from vehicles v where v.plate = x.plate);

  -- one active class per classroom (Exeter reuses the demo's active class)
  cfg := jsonb_build_array(
    jsonb_build_object('loc','Portsmouth','sfx','P','start',today - 15,'days','[2,3,4]','t0','18:00','t1','20:00','meets','Tue / Wed / Thu · 6–8 PM','pool',jsonb_build_array(u_lisa,u_sarah),
      'towns','["Portsmouth","Rye","Greenland","New Castle","Newington"]','hs','Portsmouth High School'),
    jsonb_build_object('loc','Dover','sfx','D','start',today - 9,'days','[2,3,4]','t0','18:00','t1','20:00','meets','Tue / Wed / Thu · 6–8 PM','pool',jsonb_build_array(u_tony,u_jen),
      'towns','["Dover","Durham","Somersworth","Rollinsford","Madbury"]','hs','Dover High School'),
    jsonb_build_object('loc','Epping','sfx','E','start',today - 12,'days','[2,3,4]','t0','18:00','t1','20:00','meets','Tue / Wed / Thu · 6–8 PM','pool',jsonb_build_array(u_rachel,u_amanda),
      'towns','["Epping","Raymond","Fremont","Nottingham","Brentwood"]','hs','Epping High School'),
    jsonb_build_object('loc','North Hampton','sfx','N','start',today - 6,'days','[1,2,3]','t0','16:00','t1','18:00','meets','Mon / Tue / Wed · 4–6 PM','pool',jsonb_build_array(u_dan,u_lisa),
      'towns','["North Hampton","Hampton","Hampton Falls","Rye"]','hs','Winnacunnet High School'),
    jsonb_build_object('loc','Exeter','sfx','Ex','start',today - 18,'days','[2,3,4]','t0','18:00','t1','20:00','meets','Tue / Wed / Thu · 6–8 PM','pool',jsonb_build_array(u_chris,u_mike),
      'towns','["Exeter","Stratham","Newfields","Kensington","Brentwood"]','hs','Exeter High School'));

  for cl in select x from jsonb_array_elements(cfg) e(x) loop
    pool := array(select (jsonb_array_elements_text(cl.x->'pool'))::uuid);
    towns := array(select jsonb_array_elements_text((cl.x->>'towns')::jsonb));
    cid := null;
    if cl.x->>'loc' = 'Exeter' then
      select c.id into cid from classes c join locations l on l.id = c.location_id where l.name = 'Exeter' and c.status = 'active' order by c.start_date desc limit 1;
      if cid is not null then update classes set instructor_ids = (select array_agg(distinct z) from unnest(coalesce(instructor_ids, '{}') || array[u_chris]) z) where id = cid; end if;
    end if;
    if cid is null then
      cstart := (cl.x->>'start')::date;
      insert into classes(code, location_id, instructor_id, instructor_ids, course_type, start_date, end_date, meets, status, onboarded_at, curriculum_version_id)
        values (to_char(cstart, 'MMDD') || '.' || right(to_char(cstart, 'YYYY'), 1) || (cl.x->>'sfx'), (select id from locations where name = cl.x->>'loc' limit 1),
                pool[1], pool, 'weeknight', cstart, cstart + 35, cl.x->>'meets', 'active', cstart, new_class_curriculum_version())
        returning id into cid;
      for i in 1..15 loop
        insert into class_sessions(class_id, session_no, class_no, date, start_time, end_time, topic, taught_by, is_motorcycle, is_tractor_trailer)
          values (cid, i, i, (class_nights(cstart, array(select jsonb_array_elements_text((cl.x->>'days')::jsonb)::int), 15))[i], (cl.x->>'t0')::time, (cl.x->>'t1')::time,
                  'Class ' || i, case when i in (4, 9) and array_length(pool, 1) > 1 then pool[2] else pool[1] end, i = 5, i = 6);
      end loop;
      update classes k set start_date = x.mn, end_date = x.mx, code = to_char(x.mn, 'MMDD') || substr(k.code, 5)
        from (select class_id, min(date) mn, max(date) mx from class_sessions where class_id = cid group by class_id) x where k.id = cid;
      insert into grade_items(class_id, name, kind, max_points, sort, outline_seq)
        select cid, case when o.label = 'Final' then 'Final exam' else o.label || ' test' end, case when o.label = 'Final' then 'final' else 'test' end, o.questions, o.seq, o.seq
        from curriculum_units o where o.version_id = coalesce((select curriculum_version_id from classes where id = cid), new_class_curriculum_version()) and o.has_test;
    end if;
    select start_date into cstart from classes where id = cid;

    -- students: up to 28 in the class
    need := 28 - (select count(*) from students where class_id = cid);
    sids := '{}';
    for j in 1..greatest(need, 0) loop
      pn := pn + 1; t := towns[1 + (pn * 7) % array_length(towns, 1)];
      insert into students(kind, first_name, last_name, dob, phone, email, address, city, state, zip, high_school, class_id, parent_name, parent_phone, parent_email, payer, sex,
        birth_cert, vision_ok, contract_signed, sign_test, family_10h, policy_signed_at, night_consent, sms_consent, status, onboarded_at, onboarded_by, created_at)
      values ('driver_ed', firsts[1 + (pn * 13) % array_length(firsts, 1)], lasts[1 + (pn * 7 + pn / 50) % array_length(lasts, 1)],
        today - interval '16 years' + make_interval(days => (pn * 23) % 210), '(603) 555-01' || lpad((pn % 100)::text, 2, '0'),
        lower(firsts[1 + (pn * 13) % array_length(firsts, 1)]) || '.' || lower(lasts[1 + (pn * 7 + pn / 50) % array_length(lasts, 1)]) || pn || '@example.com',
        (5 + pn % 180) || ' ' || (array['Maple St','Ocean Blvd','Front St','Washington Rd','High St','Elm St','Lafayette Rd','Central Ave','Main St','Pine St'])[1 + pn % 10],
        t, 'NH', case t when 'Portsmouth' then '03801' when 'Rye' then '03870' when 'Greenland' then '03840' when 'New Castle' then '03854' when 'Newington' then '03801'
          when 'Dover' then '03820' when 'Durham' then '03824' when 'Somersworth' then '03878' when 'Rollinsford' then '03869' when 'Madbury' then '03823'
          when 'Epping' then '03042' when 'Raymond' then '03077' when 'Fremont' then '03044' when 'Nottingham' then '03290' when 'Brentwood' then '03833'
          when 'North Hampton' then '03862' when 'Hampton' then '03842' when 'Hampton Falls' then '03844' when 'Stratham' then '03885' when 'Newfields' then '03856' else '03833' end,
        cl.x->>'hs', cid, (array['Kim','Mark','Lisa','Dave','Jen','Rob','Sue','Tom','Amy','Pete'])[1 + pn % 10] || ' ' || lasts[1 + (pn * 7 + pn / 50) % array_length(lasts, 1)],
        '(603) 555-01' || lpad(((pn + 37) % 100)::text, 2, '0'), 'parent' || pn || '@example.com', 'parent', case when pn % 2 = 0 then 'F' else 'M' end,
        true, true, true, pn % 3 <> 0, pn % 4 <> 0, cstart + time '18:30', pn % 5 = 0, true, 'enrolled', cstart + time '18:20', pool[1], cstart - 21)
      returning id into sid;
      sids := sids || sid; alln := alln || sid; added := added + 1;
      insert into charges(student_id, kind, description, amount, created_by, created_at) values
        (sid, 'deposit', 'Deposit — Weeknight', 395, u_admin, cstart - 21), (sid, 'balance', 'Tuition balance — Weeknight', 550, u_admin, cstart);
      if pn % 7 <> 0 then
        insert into payments(student_id, amount, fee, method, reference, recorded_by, created_at)
          values (sid, 395, 0, case pn % 3 when 0 then 'venmo' when 1 then 'check' else 'cash' end, case pn % 3 when 0 then '@family-' || pn when 1 then 'Check #' || (2000 + pn) else 'Cash at class' end, u_admin, cstart - 21);
      end if;
      if pn % 2 = 0 then
        insert into payments(student_id, amount, fee, method, reference, recorded_by, created_at) values (sid, 550, 0, 'cash', 'Cash at class', pool[1], cstart + 2);
      end if;
    end loop;

    -- attendance, chapter marks and quiz grades for class nights already held (new students only)
    for sess in select cs.id sess_id, cs.date, o.seq, o.has_test, o.questions from class_sessions cs
        join curriculum_units o on o.version_id = coalesce((select curriculum_version_id from classes where id = cid), new_class_curriculum_version()) and o.class_no = cs.class_no
        where cs.class_id = cid and cs.date < today order by o.seq loop
      foreach sid in array sids loop
        absent := abs(hashtext(sid::text || sess.seq)) % 23 = 0;
        insert into chapter_marks(student_id, outline_seq, status, session_id, essay_received, updated_by, updated_at)
          values (sid, sess.seq, case when absent then 'absent' else 'present' end, sess.sess_id, false, pool[1], sess.date + time '20:05') on conflict (student_id, outline_seq) do nothing;
        insert into attendance(session_id, student_id, status, minutes, good_cause, absence_reason, recorded_by, recorded_at)
          values (sess.sess_id, sid, case when absent then 'absent' else 'present' end, case when absent then 0 else 120 end, false, case when absent then 'No reason given' end, pool[1], sess.date + time '20:05')
          on conflict (session_id, student_id) do nothing;
        if sess.has_test and not absent then
          select id into gi from grade_items where class_id = cid and outline_seq = sess.seq;
          if gi is not null then
            wrong := abs(hashtext(sid::text || sess.seq)) % 4;
            insert into grades(item_id, student_id, points, wrong, entered_by, updated_at) values (gi, sid, sess.questions - wrong, wrong, pool[1], sess.date + time '20:10') on conflict (item_id, student_id) do nothing;
          end if;
        end if;
      end loop;
    end loop;

    -- drives: a few done, most students with one coming up, some with two
    j := 0;
    foreach sid in array sids loop
      j := j + 1; inst := pool[1 + j % array_length(pool, 1)];
      select id into veh from vehicles where instructor_id = inst and active order by plate limit 1;
      obs := sids[case when j < array_length(sids, 1) then j + 1 else 1 end];
      n := least((j * 7 + 3) % 5, greatest((today - cstart) / 5, 0));
      for k in 1..n loop
        dday := cstart + 2 + k * 4 + j % 3; dow := extract(dow from dday)::int;
        hr := case when dow in (0, 6) then (array[9, 10, 11, 13])[1 + (j + k) % 4] else (array[14, 15, 16, 17])[1 + (j + k) % 4] end;
        if inst = u_dan and dow in (1, 2, 3) and hr >= 15 then hr := hr - 2; end if;
        perform demo_add_drive(sid, case when k % 2 = 0 then obs end, inst, veh, dday, hr, 60, 'completed', 'driver_ed', k, case when k % 2 = 0 then cl.x->>'hs' else 'Home' end);
      end loop;
      if j % 6 <> 5 then
        for k in 1..(case when j % 3 = 0 then 2 else 1 end) loop
          dday := today + (j * 5 + k * 7) % 15; dow := extract(dow from dday)::int;
          hr := case when dow in (0, 6) then (array[9, 10, 11, 13, 14])[1 + (j * 3 + k) % 5] else (array[14, 15, 15.5, 16, 17])[1 + (j * 3 + k) % 5] end;
          if dday = today then hr := greatest(hr, 17); end if;
          if inst = u_dan and dow in (1, 2, 3) and hr >= 15 then hr := hr - 2; end if;
          perform demo_add_drive(sid, case when j % 4 = 0 then obs end, inst, veh, dday, hr, 60, 'scheduled', 'driver_ed', n + k, case when k = 1 then 'Home' else cl.x->>'hs' end);
        end loop;
      end if;
    end loop;
    s_tot := s_tot + coalesce(array_length(sids, 1), 0);
  end loop;

  -- availability for the next 3 weeks: a morning block and an afternoon block (some "just ask") per instructor per week
  i := 0;
  for ins in select id, coalesce(area, '') area from profiles where id in (u_sarah, u_mike, u_jen, u_lisa, u_tony, u_rachel, u_amanda, u_dan, u_chris) order by full_name loop
    i := i + 1;
    for w in 0..2 loop
      dday := mon + w * 7 + (i + w) % 5;
      if dday > today then
        insert into open_slots(instructor_id, starts_at, ends_at, area, note, status, mode)
          values (ins.id, (dday::timestamp + time '09:00') at time zone tz, (dday::timestamp + time '12:00') at time zone tz, nullif(ins.area, ''),
                  case when i % 4 = 0 then 'Can pick up from school' end, 'open', 'book');
      end if;
      dday := mon + w * 7 + case when i % 3 = 0 then 5 else (i + w + 2) % 5 end;
      if dday > today then
        insert into open_slots(instructor_id, starts_at, ends_at, area, note, status, mode)
          values (ins.id, (dday::timestamp + time '14:00') at time zone tz, (dday::timestamp + time '17:00') at time zone tz, nullif(ins.area, ''),
                  case when i % 3 = 0 then 'Weekend highway practice' end, 'open', case when i % 3 = 0 then 'ask' else 'book' end);
      end if;
    end loop;
  end loop;

  -- a few open requests from the new classes
  insert into drive_requests(student_id, kind, availability, status, created_at)
    select s.id, 'book', (array['Weekdays after 3', 'Saturday mornings', 'Any afternoon but Friday', 'Tue or Thu after school'])[1 + (row_number() over (order by s.last_name))::int % 4], 'open',
           now() - make_interval(hours => (row_number() over (order by s.last_name))::int * 3)
    from students s where s.id = any(alln) and s.id not in (select student_id from lessons where status = 'scheduled')
    order by s.last_name limit 5;

  perform set_config('app.importing', 'off', true);
  return jsonb_build_object('students_added', added, 'students', (select count(*) from students), 'instructors', (select count(*) from instructors),
    'drives', (select count(*) from lessons), 'upcoming_drives', (select count(*) from lessons where status = 'scheduled' and starts_at > now()),
    'availability', (select count(*) from open_slots where ends_at > now()));
end $$;
revoke all on function public.seed_demo_scale(jsonb) from public, anon, authenticated;
