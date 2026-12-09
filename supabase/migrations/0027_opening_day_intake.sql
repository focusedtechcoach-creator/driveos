-- 0027: Opening day — students fill in their own intake form from a QR code on the projector (or a texted link).
--  * Each class has an intake_token. The form link #/intake/<token> sets the class automatically.
--  * intake_info / intake_submit work without a login (anon) but only for that class, only while the link is open
--    (from 14 days before the first class to 7 days after; always open in demo mode), with simple flood limits.
--  * A submission creates (or updates, if the same name + birth date is already on the roster) the student,
--    marks the record "needs review" for the teacher, records the e-signed electronic device policy, and queues the
--    student + parent login texts.
--  * intake_text: a teacher texts the form link to phone numbers typed in on day one (camera broken, etc.).
--  * Incomplete documents: docs_missing covers the e-signed device policy; my_missing_docs lets students AND parents see the list.

alter table classes add column if not exists intake_token uuid not null default gen_random_uuid();
create unique index if not exists classes_intake_token on classes(intake_token);
alter table students
  add column if not exists address2 text,
  add column if not exists house_color text,
  add column if not exists intake_status text check (intake_status in ('needs_review', 'confirmed')),
  add column if not exists intake_at timestamptz,
  add column if not exists intake_reviewed_by uuid references profiles(id) on delete set null,
  add column if not exists device_policy_name text,
  add column if not exists device_policy_signed_at timestamptz;

-- the electronic device policy is a required document (signed in the form, or a photo of the paper copy)
update settings set value = value || '[{"key":"device_policy","label":"Electronic device policy (signed)"}]'::jsonb
  where key = 'required_documents' and jsonb_typeof(value) = 'array' and not value @> '[{"key":"device_policy"}]'::jsonb;
insert into settings(key, value) values ('device_policy_text', to_jsonb('Any electronic device(s) usage; cell phone, ear pods, apple watch, laptop, I pad etc. will not be allowed during any classroom session and/or during any of your behind the wheel instruction. You will be asked to put your electronic devices onto a table in the classroom before class begins and in the center console of the vehicle before your driving instruction begins. The penalty for not following these directions will result in automatic dismissal from the 603 Driving School program and no refund will be issued.'::text))
  on conflict (key) do nothing;

create or replace function docs_missing(p_student uuid) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(r->>'label' order by ord), '{}')
  from students s, jsonb_array_elements(coalesce((select value from settings where key = 'required_documents'), '[]'::jsonb)) with ordinality as e(r, ord)
  where s.id = p_student and s.kind = 'driver_ed'
    and (is_staff() or auth.uid() is null or s.id in (select my_student_ids()) or s.id in (select my_paying_student_ids()))
    and not case r->>'key'
      when 'birth_cert'    then coalesce(s.birth_cert, false)
      when 'contract'      then coalesce(s.contract_signed, false)
      when 'family_10h'    then coalesce(s.family_10h, false)
      when 'policy'        then s.policy_signed_at is not null
      when 'device_policy' then s.device_policy_signed_at is not null
      else false end
    and not exists (select 1 from student_documents d where d.student_id = s.id and d.doc_key = r->>'key')
$$;

create or replace function my_missing_docs() returns table(student_id uuid, missing text[]) language sql stable security definer set search_path = public as $$
  select s.id, docs_missing(s.id) from students s
  where s.kind = 'driver_ed' and s.status <> 'withdrawn' and (s.id in (select my_student_ids()) or s.id in (select my_paying_student_ids()))
$$;

create or replace function intake_open(c classes) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select value from settings where key = 'demo_mode'), 'false'::jsonb) = 'true'::jsonb
    or (c.start_date is not null and current_date between c.start_date - 14 and c.start_date + 7)
$$;

create or replace function intake_info(p_token uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c classes; loc text;
begin
  select * into c from classes where intake_token = p_token;
  if c.id is null then raise exception 'This form link isn''t valid. Ask your instructor for the class QR code.'; end if;
  select name into loc from locations where id = c.location_id;
  return jsonb_build_object('class_code', c.code, 'location', loc, 'start_date', c.start_date, 'meets', c.meets, 'open', intake_open(c),
    'school', setting_text('school_name', 'Driving School'), 'phone', setting_text('school_phone', ''),
    'policy', coalesce((select value #>> '{}' from settings where key = 'device_policy_text'), ''),
    'documents', coalesce((select jsonb_agg(r->>'label') from jsonb_array_elements(coalesce((select value from settings where key = 'required_documents'), '[]'::jsonb)) r where r->>'key' <> 'device_policy'), '[]'::jsonb));
end $$;

create or replace function intake_submit(p_token uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c classes; sid uuid; s students; inv invites; fresh boolean := false; n int; v text; v_dob date;
  req text[] := array['first_name','last_name','dob','phone','address','city','zip','high_school','house_color','parent_name','parent_phone','policy_name'];
  clean_phone text; clean_pphone text;
begin
  select * into c from classes where intake_token = p_token;
  if c.id is null then raise exception 'This form link isn''t valid. Ask your instructor for the class QR code.'; end if;
  if not intake_open(c) then raise exception 'This class''s form is closed. Please see your instructor.'; end if;
  foreach v in array req loop
    if coalesce(trim(p->>v), '') = '' then raise exception 'Please fill in: %', replace(v, '_', ' '); end if;
  end loop;
  if coalesce((p->>'agree_policy')::boolean, false) is not true then raise exception 'Please agree to the electronic device policy.'; end if;
  begin v_dob := (p->>'dob')::date; exception when others then raise exception 'Please check the date of birth.'; end;
  if v_dob > current_date - interval '14 years' or v_dob < current_date - interval '90 years' then raise exception 'Please check the date of birth.'; end if;
  clean_phone := regexp_replace(p->>'phone', '\D', '', 'g'); clean_pphone := regexp_replace(p->>'parent_phone', '\D', '', 'g');
  if length(clean_phone) <> 10 or length(clean_pphone) <> 10 then raise exception 'Phone numbers need 10 digits, area code first.'; end if;
  -- flood limits: at most 40 submissions per class per 10 minutes, and capacity + 10 students per class
  select count(*) into n from students where class_id = c.id and intake_at > now() - interval '10 minutes';
  if n >= 40 then raise exception 'Too many forms at once — wait a minute and try again.'; end if;

  select id into sid from students where class_id = c.id and lower(first_name) = lower(trim(p->>'first_name')) and lower(last_name) = lower(trim(p->>'last_name')) and dob = (p->>'dob')::date;
  if sid is null then
    select count(*) into n from students where class_id = c.id and status <> 'withdrawn';
    if n >= c.capacity + 10 then raise exception 'This class is full. Please see your instructor.'; end if;
    insert into students(kind, class_id, payer, status, first_name, last_name) values ('driver_ed', c.id, 'parent', 'enrolled', trim(p->>'first_name'), trim(p->>'last_name')) returning id into sid;
    fresh := true;
  end if;
  update students set
    first_name = trim(p->>'first_name'), middle_name = nullif(trim(p->>'middle_name'), ''), last_name = trim(p->>'last_name'), dob = (p->>'dob')::date,
    email = nullif(lower(trim(p->>'email')), ''), phone = format('(%s) %s-%s', substr(clean_phone,1,3), substr(clean_phone,4,3), substr(clean_phone,7,4)),
    high_school = trim(p->>'high_school'), address = trim(p->>'address'), city = trim(p->>'city'), state = coalesce(nullif(trim(p->>'state'), ''), 'NH'), zip = trim(p->>'zip'),
    house_color = trim(p->>'house_color'), address2 = nullif(trim(p->>'address2'), ''), notes = coalesce(nullif(trim(p->>'notes'), ''), notes),
    parent_name = trim(p->>'parent_name'), parent_phone = format('(%s) %s-%s', substr(clean_pphone,1,3), substr(clean_pphone,4,3), substr(clean_pphone,7,4)),
    parent_email = nullif(lower(trim(p->>'parent_email')), ''), sms_consent = coalesce((p->>'sms_consent')::boolean, false),
    device_policy_name = trim(p->>'policy_name'), device_policy_signed_at = now(),
    intake_status = 'needs_review', intake_at = now(), onboarded_at = coalesce(onboarded_at, now())
  where id = sid returning * into s;
  insert into audit_log(actor, table_name, row_id, action, data) values (null, 'students', sid::text, case when fresh then 'INTAKE_FORM' else 'INTAKE_FORM_UPDATE' end, jsonb_build_object('class', c.code));

  if fresh then   -- login texts for the student and the parent (same as staff "Send login links")
    insert into invites(student_id, relation, full_name, email, phone, student_name) values (s.id, 'student', s.first_name||' '||s.last_name, s.email, s.phone, s.first_name||' '||s.last_name) returning * into inv;
    perform queue_invite_messages(inv);
    insert into invites(student_id, relation, full_name, email, phone, student_name) values (s.id, 'parent', s.parent_name, s.parent_email, s.parent_phone, s.first_name||' '||s.last_name) returning * into inv;
    perform queue_invite_messages(inv);
  end if;
  return jsonb_build_object('ok', true, 'first_name', s.first_name, 'updated', not fresh, 'missing', to_jsonb(docs_missing(sid)));
end $$;

create or replace function intake_text(p_class uuid, p_phones text[]) returns int language plpgsql security definer set search_path = public as $$
declare c classes; ph text; d text; n int := 0; url text; school text;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  select * into c from classes where id = p_class; if c.id is null then raise exception 'Class not found.'; end if;
  url := setting_text('app_url', '') || '#/intake/' || c.intake_token; school := setting_text('school_name', 'Driving School');
  foreach ph in array coalesce(p_phones, '{}') loop
    d := regexp_replace(ph, '\D', '', 'g'); if length(d) = 11 and left(d, 1) = '1' then d := substr(d, 2); end if;
    if length(d) <> 10 then continue; end if;
    insert into outbox(channel, to_address, body, kind) values ('sms', format('(%s) %s-%s', substr(d,1,3), substr(d,4,3), substr(d,7,4)),
      format('%s: Welcome to class %s! Please fill out your student information form now: %s Reply STOP to opt out.', school, c.code, url), 'intake');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function intake_confirm(p_student uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  update students set intake_status = 'confirmed', intake_reviewed_by = auth.uid() where id = p_student;
end $$;

revoke execute on function intake_info(uuid), intake_submit(uuid, jsonb), intake_text(uuid, text[]), intake_confirm(uuid), my_missing_docs(), intake_open(classes) from public;
revoke execute on function intake_text(uuid, text[]), intake_confirm(uuid), my_missing_docs() from anon;
grant execute on function intake_info(uuid), intake_submit(uuid, jsonb) to anon, authenticated;
grant execute on function intake_text(uuid, text[]), intake_confirm(uuid), my_missing_docs() to authenticated;
grant execute on function docs_missing(uuid) to authenticated;
