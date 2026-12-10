-- 0032: Parents only ever see payments. School documents are for students and staff.
--  * 'all' now means students (and staff); 'students' is kept as the same thing; 'parents' docs become staff-only.
--  * Parent logins can no longer read school documents or their files.
create or replace function public.can_see_school_doc(aud text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select is_staff()
    or aud in ('all', 'students') and my_role() = 'student' and exists(select 1 from my_student_ids())
$$;
update school_documents set audience = 'all' where audience = 'students';
update school_documents set audience = 'staff' where audience = 'parents';
