-- 0033: Parents get a read-only Documents section: legal documents + their own student's saved documents.
--  * New audience 'legal' = students, parents and staff (DMV license forms and school forms).
--    'all' stays students + staff (e.g. the Drive Right book). Parents never see anything else.
--  * Parents can read (never add or remove) their student's saved documents and those files.
alter table school_documents drop constraint if exists school_documents_audience_check;
alter table school_documents add constraint school_documents_audience_check check (audience in ('all','students','parents','staff','legal'));

create or replace function public.can_see_school_doc(aud text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select is_staff()
    or aud in ('all', 'students', 'legal') and my_role() = 'student' and exists(select 1 from my_student_ids())
    or aud = 'legal' and exists(select 1 from my_paying_student_ids())
$$;

update school_documents set audience = 'legal'
 where archived_at is null and (category = 'DMV license forms' or category = 'School forms');

drop policy if exists sd_sel on student_documents;
create policy sd_sel on student_documents for select using (is_staff() or student_id in (select my_paying_student_ids()));

drop policy if exists "student-docs parent read" on storage.objects;
create policy "student-docs parent read" on storage.objects for select to authenticated using (
  bucket_id = 'student-docs' and exists (select 1 from student_documents d
    where d.file_path = objects.name and d.student_id in (select my_paying_student_ids())));
