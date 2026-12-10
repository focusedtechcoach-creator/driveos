-- 0042: Documents signed in the app are signed by hand — a finger (or mouse) signature on the screen.
--  * Day-one form: the electronic device policy now needs a drawn signature (kept with the record, shown on the
--    signed copy) as well as the printed name.
alter table students add column if not exists device_policy_sig text;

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
  if coalesce(p->>'policy_sig', '') !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' or length(p->>'policy_sig') > 300000 then raise exception 'Please sign the policy with your finger in the signature box.'; end if;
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
    device_policy_name = trim(p->>'policy_name'), device_policy_sig = p->>'policy_sig', device_policy_signed_at = now(),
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
