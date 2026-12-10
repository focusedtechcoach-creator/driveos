-- 0037: "Send a text reminder" for missing paperwork (Documents → Student documents).
--  * docs_reminder(student, 'student' | 'parent' | 'both') texts the numbers given at onboarding (day one)
--    with the list of required documents that have no copy on file yet.
--  * Only staff. Needs the family's text opt-in (sms_consent). Returns how many texts were queued.
--  * Goes through the normal outbox, so demo mode still sends only to the demo phone.
create or replace function docs_reminder(p_student uuid, p_to text) returns int
language plpgsql security definer set search_path = public as $$
declare s students; miss text[]; body text; school text; n int := 0; sp text; pp text;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  if p_to not in ('student','parent','both') then raise exception 'Choose student, parent or both.'; end if;
  select * into s from students where id = p_student; if s.id is null then raise exception 'Student not found.'; end if;
  if not coalesce(s.sms_consent, false) then raise exception 'This family hasn''t agreed to texts. Turn on text opt-in on the student''s record first.'; end if;
  select coalesce(array_agg(r->>'label' order by ord), '{}') into miss
    from jsonb_array_elements(coalesce((select value from settings where key = 'required_documents'), '[]'::jsonb)) with ordinality e(r, ord)
    where not exists (select 1 from student_documents d where d.student_id = s.id and d.doc_key = r->>'key');
  if cardinality(miss) = 0 then raise exception 'All of %''s documents are already on file.', s.first_name; end if;
  school := setting_text('school_name', 'Driving School');
  body := format('%s: Reminder — %s still needs to turn in: %s. Please bring them to the next class. Questions? Call %s. Reply STOP to opt out.',
    school, s.first_name, array_to_string(miss, ', '), setting_text('school_phone', 'the office'));
  sp := nullif(trim(coalesce(s.phone, '')), '');
  pp := nullif(trim(coalesce(s.parent_phone, '')), '');
  if p_to in ('student','both') and sp is not null then
    insert into outbox(channel, to_address, body, kind, student_id) values ('sms', sp, body, 'docs_reminder', s.id); n := n + 1; end if;
  if p_to in ('parent','both') and pp is not null and (p_to = 'parent' or pp is distinct from sp) then
    insert into outbox(channel, to_address, body, kind, student_id) values ('sms', pp, body, 'docs_reminder', s.id); n := n + 1; end if;
  if n = 0 then raise exception 'No % phone number on file for %.', case p_to when 'student' then 'student' when 'parent' then 'parent' else 'student or parent' end, s.first_name; end if;
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), 'students', s.id::text, 'DOCS_REMINDER', jsonb_build_object('to', p_to, 'missing', miss));
  return n;
end $$;
revoke all on function docs_reminder(uuid, text) from public, anon;
grant execute on function docs_reminder(uuid, text) to authenticated;
