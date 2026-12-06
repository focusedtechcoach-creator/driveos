-- Spreadsheet import (Settings → Import). Re-running it is safe: classes, students, drives and grades are matched, not duplicated.
-- Blocked in demo mode, so real records can't be mixed into demo data that Go live deletes.
create or replace function import_batch(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c jsonb; s jsonb; x jsonb; l jsonb; v jsonb;
  cid uuid; sid uuid; sess uuid; lid uuid; vid uuid; loc uuid; prof uuid; gi uuid;
  n jsonb := jsonb_build_object('classes_new',0,'classes_updated',0,'sessions',0,'students_new',0,'students_updated',0,'attendance',0,'grades',0,'drives',0,'drives_skipped',0,'vehicles',0,'paid',0,'green_cards',0);
  price numeric; st timestamptz; en timestamptz; maxp numeric; ref text;
  progs jsonb := (select value from settings where key = 'programs');
  adult int := coalesce(setting_num('adult_age', 18)::int, 18);
begin
  if not is_admin() then raise exception 'Only an Admin can import.'; end if;
  if setting_text('demo_mode', 'false') = 'true' then raise exception 'The app is still showing demo data. Go live first (Settings → Demo mode), then import your records.'; end if;
  perform set_config('app.importing', 'on', true);
  ref := 'Spreadsheet import ' || to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD');

  for v in select * from jsonb_array_elements(coalesce(p->'vehicles','[]')) loop
    select id into prof from profiles where active and role in ('instructor','admin') and split_part(lower(full_name),' ',1) = lower(trim(v->>'driver')) limit 1;
    insert into vehicles(plate, description, vin, transponder, active, instructor_id)
      values (v->>'plate', v->>'description', v->>'vin', v->>'transponder', coalesce((v->>'active')::bool, true), prof)
      on conflict (plate) do update set description = coalesce(excluded.description, vehicles.description), vin = coalesce(excluded.vin, vehicles.vin),
        transponder = coalesce(excluded.transponder, vehicles.transponder), active = excluded.active, instructor_id = coalesce(excluded.instructor_id, vehicles.instructor_id);
    n := jsonb_set(n, '{vehicles}', to_jsonb((n->>'vehicles')::int + 1));
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p->'classes','[]')) loop
    select id into loc from locations where lower(name) = lower(c->>'location') limit 1;
    select id into prof from profiles where active and role in ('instructor','admin') and split_part(lower(full_name),' ',1) = lower(trim(c->>'instructor')) limit 1;
    select id into cid from classes where code = c->>'code' limit 1;
    if cid is null then
      insert into classes(code, location_id, instructor_id, instructor_ids, course_type, start_date, end_date, status, meets, capacity, import_ref, onboarded_at)
        values (c->>'code', loc, prof, case when prof is null then '{}'::uuid[] else array[prof] end, c->>'course_type', (c->>'start_date')::date, (c->>'end_date')::date,
                c->>'status', c->>'meets', 30, ref, (c->>'start_date')::date) returning id into cid;
      n := jsonb_set(n, '{classes_new}', to_jsonb((n->>'classes_new')::int + 1));
    else
      update classes set location_id = coalesce(location_id, loc), instructor_id = coalesce(instructor_id, prof), start_date = (c->>'start_date')::date,
        end_date = (c->>'end_date')::date, status = c->>'status', meets = coalesce(meets, c->>'meets') where id = cid;
      n := jsonb_set(n, '{classes_updated}', to_jsonb((n->>'classes_updated')::int + 1));
    end if;
    for x in select * from jsonb_array_elements(c->'sessions') loop
      select id into sess from class_sessions where class_id = cid and date = (x->>'date')::date limit 1;
      if sess is null then
        insert into class_sessions(class_id, session_no, date, start_time, end_time, class_no, taught_by)
          values (cid, (x->>'session_no')::int, (x->>'date')::date, (x->>'start')::time, (x->>'end')::time, nullif(x->>'class_no','')::int, prof);
        n := jsonb_set(n, '{sessions}', to_jsonb((n->>'sessions')::int + 1));
      else
        update class_sessions set session_no = (x->>'session_no')::int, class_no = coalesce(class_no, nullif(x->>'class_no','')::int) where id = sess;
      end if;
    end loop;
    insert into grade_items(class_id, name, kind, max_points, sort, outline_seq)
      select cid, case when o.label = 'Final' then 'Final exam' else o.label || ' test' end, case when o.label = 'Final' then 'final' else 'test' end, coalesce(o.questions, 10), o.seq, o.seq
      from course_outline o where o.has_test and not exists (select 1 from grade_items g where g.class_id = cid and g.outline_seq = o.seq);
    price := coalesce((select (e->>'price')::numeric from jsonb_array_elements(progs) e where e->>'key' = c->>'course_type' limit 1), 945);

    for s in select * from jsonb_array_elements(coalesce(p->'students','[]')) e where e->>'class_code' = c->>'code' loop
      select id into sid from students where class_id = cid and lower(first_name) = lower(s->>'first_name') and lower(last_name) = lower(s->>'last_name') limit 1;
      if sid is null then
        insert into students(kind, first_name, last_name, class_id, status, import_ref, onboarded_at)
          values (case when (c->>'private')::bool then 'private' else 'driver_ed' end, s->>'first_name', s->>'last_name', cid, 'enrolled', ref, (c->>'start_date')::date) returning id into sid;
        n := jsonb_set(n, '{students_new}', to_jsonb((n->>'students_new')::int + 1));
        if (s->>'paid')::bool then
          insert into charges(student_id, kind, description, amount, status) values (sid, 'balance', 'Tuition (imported — marked PAID in spreadsheet)', price, 'paid');
          insert into payments(student_id, amount, method, reference) values (sid, price, 'other', 'Marked PAID in spreadsheet (import)');
          n := jsonb_set(n, '{paid}', to_jsonb((n->>'paid')::int + 1));
        end if;
      else
        n := jsonb_set(n, '{students_updated}', to_jsonb((n->>'students_updated')::int + 1));
      end if;
      update students set
        dob = coalesce(dob, nullif(s->>'dob','')::date), phone = coalesce(phone, nullif(s->>'phone','')), email = coalesce(email, nullif(s->>'email','')),
        address = coalesce(address, nullif(s->>'address','')), city = coalesce(city, nullif(s->>'city','')), state = coalesce(nullif(s->>'state',''), state),
        zip = coalesce(zip, nullif(s->>'zip','')), high_school = coalesce(high_school, nullif(s->>'high_school','')), parent_phone = coalesce(parent_phone, nullif(s->>'parent_phone','')),
        birth_cert = coalesce(birth_cert, false) or coalesce((s->>'birth_cert')::bool, false), family_10h = coalesce(family_10h, false) or coalesce((s->>'family_10h')::bool, false),
        sign_test = coalesce(sign_test, false) or coalesce((s->>'sign_test')::bool, false), contract_signed = coalesce(contract_signed, false) or coalesce((s->>'contract_signed')::bool, false),
        glasses = coalesce(glasses, false) or coalesce((s->>'glasses')::bool, false),
        policy_signed_at = case when policy_signed_at is null and (s->>'policy')::bool then (c->>'start_date')::timestamptz else policy_signed_at end,
        prior_obs_min = greatest(coalesce(prior_obs_min, 0), coalesce((s->>'obs_minutes')::numeric, 0)::int),
        notes = nullif(concat_ws(' · ', notes, case when (s->>'paid')::bool is false and coalesce(notes,'') not like '%NOT PAID%' then 'Spreadsheet showed NOT PAID at import — check the balance.' end,
                       case when s->>'comment' is not null and coalesce(notes,'') not like '%' || (s->>'comment') || '%' then s->>'comment' end), '')
        where id = sid;
      -- adults and private-drive students pay for themselves
      update students set payer = 'student' where id = sid and payer = 'parent'
        and (kind = 'private' or (dob is not null and dob <= (now() at time zone 'America/New_York')::date - make_interval(years => adult)));
      for x in select * from jsonb_array_elements(coalesce(s->'marks','[]')) loop
        select id into sess from class_sessions where class_id = cid and date = (x->>'date')::date limit 1;
        insert into chapter_marks(student_id, outline_seq, status, session_id, made_up, essay_received, updated_at)
          values (sid, (x->>'seq')::int, x->>'status', sess, false, false, now())
          on conflict (student_id, outline_seq) do update set status = excluded.status, session_id = coalesce(chapter_marks.session_id, excluded.session_id), updated_at = now()
          where chapter_marks.status is distinct from excluded.status and not chapter_marks.made_up;
        n := jsonb_set(n, '{attendance}', to_jsonb((n->>'attendance')::int + 1));
      end loop;
      for x in select * from jsonb_array_elements(coalesce(s->'grades','[]')) loop
        select id, max_points into gi, maxp from grade_items where class_id = cid and outline_seq = (x->>'seq')::int limit 1;
        if gi is not null then
          insert into grades(item_id, student_id, wrong, points) values (gi, sid, (x->>'wrong')::numeric, greatest(maxp - (x->>'wrong')::numeric, 0))
            on conflict (item_id, student_id) do update set wrong = excluded.wrong, points = excluded.points;
          n := jsonb_set(n, '{grades}', to_jsonb((n->>'grades')::int + 1));
        end if;
      end loop;
      for l in select * from jsonb_array_elements(coalesce(s->'lessons','[]')) loop
        st := ((l->>'date') || ' ' || (l->>'start'))::timestamp at time zone 'America/New_York';
        en := ((l->>'date') || ' ' || (l->>'end'))::timestamp at time zone 'America/New_York';
        if en <= st then en := st + interval '1 hour'; end if;
        if exists (select 1 from lessons where student_id = sid and starts_at = st) then
          n := jsonb_set(n, '{drives_skipped}', to_jsonb((n->>'drives_skipped')::int + 1)); continue; end if;
        select id into prof from profiles where active and role in ('instructor','admin') and split_part(lower(full_name),' ',1) = lower(trim(l->>'instructor')) limit 1;
        select id into vid from vehicles where replace(plate,' ','') = replace(coalesce(l->>'plate',''),' ','') limit 1;
        insert into lessons(kind, student_id, instructor_id, instructor_name, vehicle_id, starts_at, ends_at, actual_start, actual_end, route, status, hour_no, topics, areas, rating, misc, created_at)
          values (case when (c->>'private')::bool then 'private' else 'driver_ed' end, sid, prof, case when prof is null then coalesce(nullif(l->>'instructor',''), 'Unknown') end, vid, st, en,
                  case when l->>'status' = 'completed' then st end, case when l->>'status' = 'completed' then en end, l->>'route', l->>'status', l->>'hour_no',
                  array(select jsonb_array_elements_text(coalesce(l->'topics','[]'))), array(select jsonb_array_elements_text(coalesce(l->'areas','[]'))),
                  nullif(l->>'rating',''), nullif(array_to_string(array(select jsonb_array_elements_text(coalesce(l->'misc','[]'))), ', '), ''), now())
          returning id into lid;
        if nullif(l->>'note','') is not null then insert into lesson_notes(student_id, lesson_id, author_id, body) values (sid, lid, auth.uid(), l->>'note'); end if;
        n := jsonb_set(n, '{drives}', to_jsonb((n->>'drives')::int + 1));
      end loop;
      if nullif(trim(s->>'cert_no'),'') is not null and not exists (select 1 from green_cards where cert_no = upper(trim(s->>'cert_no'))) then
        insert into green_cards(student_id, cert_no, status, issued_by) values (sid, upper(trim(s->>'cert_no')), 'issued', auth.uid());
        n := jsonb_set(n, '{green_cards}', to_jsonb((n->>'green_cards')::int + 1));
      end if;
    end loop;
  end loop;
  insert into audit_log(actor, table_name, action, data) values (auth.uid(), 'import', 'SPREADSHEET_IMPORT', n || jsonb_build_object('ref', ref));
  return n;
end $$;
revoke execute on function import_batch(jsonb) from public, anon;
grant execute on function import_batch(jsonb) to authenticated;
