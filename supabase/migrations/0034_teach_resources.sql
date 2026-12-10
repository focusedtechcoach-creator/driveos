-- 0034: the school's Drive Right tests, activities, answer keys and final exam, by class (staff only).
--  Files: private bucket 'teach-resources' (staff read, admin write). Rows: teach_resources, matched to
--  curriculum_units.label ('Ch 2', 'Final'). The Teach tab shows them in a "Teaching guide" for each class night.
--  603's 49 files were loaded Dec 10 2026 (rows listed in supabase/seed/teach_resources_603.sql).
--  Also adds Drive Right Chapter 18 "Planning Your Travel" (Class 14), which the school's edition has.
insert into storage.buckets(id, name, public, file_size_limit) values ('teach-resources', 'teach-resources', false, 52428800) on conflict (id) do nothing;
create table if not exists teach_resources (
  id uuid primary key default gen_random_uuid(),
  class_no int not null,
  unit_label text not null,
  chapter int,
  kind text not null check (kind in ('test','activity','exam','other')),
  title text not null,
  is_key boolean not null default false,
  file_path text not null unique,
  mime text not null default 'application/pdf',
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table teach_resources enable row level security;
drop policy if exists tr_sel on teach_resources;
create policy tr_sel on teach_resources for select using (is_staff());
drop policy if exists tr_mgr on teach_resources;
create policy tr_mgr on teach_resources for all using (is_admin()) with check (is_admin());
drop policy if exists "teach-resources staff read" on storage.objects;
create policy "teach-resources staff read" on storage.objects for select to authenticated using (bucket_id = 'teach-resources' and is_staff());
drop policy if exists "teach-resources admin write" on storage.objects;
create policy "teach-resources admin write" on storage.objects for insert to authenticated with check (bucket_id = 'teach-resources' and is_admin());
