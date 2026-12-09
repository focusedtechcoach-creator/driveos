-- 0021: School documents — generic documents for every classroom (state forms, school forms, study help).
-- Shown to students and parents under Documents in their portal, and to all staff under Documents → School documents.
-- A document is either a file uploaded to the private 'school-docs' bucket (file_path) or a blank form shipped with the app (url, under app/docs/).
-- Audience: all = students + parents, students = students only, parents = payers only (parents, and adult/private students who pay for themselves), staff = staff only.

create table if not exists school_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  category text not null default 'School forms',
  audience text not null default 'all' check (audience in ('all','students','parents','staff')),
  file_path text,
  url text,
  mime text default 'application/pdf',
  sort int not null default 100,
  uploaded_by uuid references profiles(id) default auth.uid(),
  uploaded_at timestamptz not null default now(),
  archived_at timestamptz,
  check (file_path is not null or url is not null)
);
alter table school_documents enable row level security;

create or replace function can_see_school_doc(aud text) returns boolean language sql stable security definer set search_path = public as $$
  select is_staff()
    or aud = 'all' and (my_role() in ('student','parent'))
    or aud = 'students' and exists(select 1 from my_student_ids())
    or aud = 'parents' and exists(select 1 from my_paying_student_ids())
$$;

drop policy if exists sdoc_sel on school_documents;
create policy sdoc_sel on school_documents for select using (is_staff() or (archived_at is null and can_see_school_doc(audience)));
drop policy if exists sdoc_ins on school_documents;
create policy sdoc_ins on school_documents for insert with check (is_admin());
drop policy if exists sdoc_upd on school_documents;
create policy sdoc_upd on school_documents for update using (is_admin()) with check (is_admin());
-- no delete policy: kept 5 years like every other record; archive instead

insert into storage.buckets(id, name, public, file_size_limit) values ('school-docs', 'school-docs', false, 52428800) on conflict (id) do nothing;
drop policy if exists "school-docs read" on storage.objects;
create policy "school-docs read" on storage.objects for select to authenticated using (bucket_id = 'school-docs' and (is_staff() or exists(select 1 from school_documents d
  where d.file_path = objects.name and d.archived_at is null and can_see_school_doc(d.audience))));
drop policy if exists "school-docs write" on storage.objects;
create policy "school-docs write" on storage.objects for insert to authenticated with check (bucket_id = 'school-docs' and is_admin());
