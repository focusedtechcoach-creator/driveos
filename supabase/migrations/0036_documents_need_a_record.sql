-- 0036: A required document counts as received only when a copy is on file.
--  * Nobody can tick or untick birth certificate, school policies, contract or 10-hours-with-family by hand.
--    The flags on students are now kept in step with student_documents: a photo/upload of that document
--    turns it on, and the flag can't be set any other way (student form, set_student_check, import).
--  * set_student_check still handles the non-document items (sign test, glasses).
--  * Graduated (locked) students are left exactly as they were: their records are read-only.

create or replace function sync_doc_flags() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.birth_cert      := exists (select 1 from student_documents d where d.student_id = new.id and d.doc_key = 'birth_cert');
  new.contract_signed := exists (select 1 from student_documents d where d.student_id = new.id and d.doc_key = 'contract');
  new.family_10h      := exists (select 1 from student_documents d where d.student_id = new.id and d.doc_key = 'family_10h');
  new.policy_signed_at := (select min(d.uploaded_at) from student_documents d where d.student_id = new.id and d.doc_key = 'policy');
  return new;
end $$;
drop trigger if exists students_doc_flags on students;
create trigger students_doc_flags before insert or update on students for each row execute function sync_doc_flags();

-- a new document on file re-checks that student's flags
create or replace function doc_flags_touch() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.doc_key in ('birth_cert','contract','family_10h','policy') then
    update students set birth_cert = birth_cert where id = new.student_id;
  end if;
  return null;
end $$;
drop trigger if exists student_documents_flags on student_documents;
create trigger student_documents_flags after insert on student_documents for each row execute function doc_flags_touch();

create or replace function set_student_check(p_student uuid, p_field text, p_value boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  if student_is_locked(p_student) then raise exception 'LOCKED: This student has graduated, so their records are read-only.'; end if;
  if p_field in ('birth_cert','policy','family_10h','contract_signed') then
    raise exception 'Documents can''t be checked off by hand. Take a photo or upload the document and it is marked received.';
  elsif p_field = 'sign_test' then update students set sign_test = p_value where id = p_student;
  elsif p_field = 'glasses' then update students set glasses = p_value where id = p_student;
  else raise exception 'Unknown field'; end if;
end $$;

-- bring every active student in line with what is actually on file
update students set birth_cert = birth_cert where locked_at is null;
