-- 0017_curriculum: Curriculum builder + NH Driver's Manual coverage (DSMV 360, Rev. 11/25)
-- Run 0017_curriculum.sql, then 0017b_curriculum_seed.sql. After the app code that reads curricula is deployed,
-- run 0017c_curriculum_live.sql to make "Standard 15-class" the curriculum for new classes.
-- Adds tables only. course_outline stays as-is (legacy) and becomes curriculum version 1
-- of "Original course outline" with the SAME seq numbers 1–20, so every existing attendance mark,
-- test and essay keeps pointing at the same chapter.

-- 1. Manual library -------------------------------------------------------------
create table manual_sections (
  id text primary key,                       -- '5' = Section 5, '5.3' = a subsection
  section_no int not null,
  parent_id text references manual_sections(id),
  title text not null,
  page int,
  sort int not null
);
create or replace function block_manual_delete() returns trigger language plpgsql as $$
begin raise exception 'Manual sections are fixed and can''t be deleted.'; end $$;
create trigger trg_no_delete before delete on manual_sections for each row execute function block_manual_delete();

create table question_bank (
  id uuid primary key default gen_random_uuid(),
  section_id text not null references manual_sections(id),
  prompt text not null,
  answer text,
  answer_status text not null default 'needs_review' check (answer_status in ('needs_review','reviewed')),
  source text not null default 'custom' check (source in ('manual_s12','custom')),
  source_no int,
  active boolean not null default true,
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on question_bank(section_id);

-- 2. Curricula ------------------------------------------------------------------
create table curricula (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  is_default boolean not null default false,
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index curricula_one_default on curricula(is_default) where is_default;

create table curriculum_versions (
  id uuid primary key default gen_random_uuid(),
  curriculum_id uuid not null references curricula(id) on delete cascade,
  version_no int not null,
  status text not null default 'draft' check (status in ('draft','published','retired','legacy')),
  notes text,
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  published_by uuid references profiles(id) on delete set null,
  published_at timestamptz,
  unique (curriculum_id, version_no)
);
create unique index curriculum_one_draft on curriculum_versions(curriculum_id) where status = 'draft';

create sequence curriculum_unit_seq start 1001;
create table curriculum_units (
  seq int primary key default nextval('curriculum_unit_seq'),   -- same number space as chapter_marks.outline_seq
  id uuid not null unique default gen_random_uuid(),
  version_id uuid not null references curriculum_versions(id) on delete cascade,
  class_no int not null check (class_no > 0),
  sort int not null,
  label text not null,
  title text,
  has_test boolean not null default true,
  is_final boolean not null default false,
  questions int not null default 10 check (questions >= 0),
  reading text
);
alter sequence curriculum_unit_seq owned by curriculum_units.seq;
create index on curriculum_units(version_id, class_no);

create table unit_manual_refs (
  unit_seq int not null references curriculum_units(seq) on delete cascade,
  section_id text not null references manual_sections(id),
  primary key (unit_seq, section_id)
);
create table unit_notes (                      -- staff-only teacher notes (kept apart so students can't read them)
  unit_seq int primary key references curriculum_units(seq) on delete cascade,
  body text,
  updated_by uuid references profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table classes add column curriculum_version_id uuid references curriculum_versions(id) on delete restrict;

-- 3. Legacy outline -> version 1 of "Original course outline" (same seq numbers) ---
do $$ declare cid uuid; vid uuid; begin
  insert into curricula(name, description, created_by) values ('Original course outline',
    'The chapter order the school used before the curriculum builder. Version 1 is kept for classes that started on it.', null) returning id into cid;
  insert into curriculum_versions(curriculum_id, version_no, status, notes, created_by)
    values (cid, 1, 'legacy', 'Original course outline (textbook chapters, before manual tagging).', null) returning id into vid;
  insert into curriculum_units(seq, version_id, class_no, sort, label, title, has_test, is_final, questions)
    select seq, vid, class_no, seq, label, case when chapter ~ '^\d+$' then 'Textbook chapter ' || chapter end,
           has_test, label = 'Final', coalesce(questions, 0) from course_outline order by seq;
  update classes set curriculum_version_id = vid where curriculum_version_id is null;
end $$;

alter table chapter_marks drop constraint chapter_marks_outline_seq_fkey,
  add constraint chapter_marks_outline_seq_fkey foreign key (outline_seq) references curriculum_units(seq);
alter table grade_items drop constraint grade_items_outline_seq_fkey,
  add constraint grade_items_outline_seq_fkey foreign key (outline_seq) references curriculum_units(seq);

-- 4. Locks ----------------------------------------------------------------------
create or replace function curriculum_lock() returns trigger language plpgsql as $$
declare vid uuid; st text;
begin
  if coalesce(current_setting('app.seeding', true), '') = 'on' then return coalesce(new, old); end if;
  if tg_table_name = 'curriculum_units' then vid := coalesce(new.version_id, old.version_id);
  else select version_id into vid from curriculum_units where seq = coalesce(new.unit_seq, old.unit_seq); end if;
  select status into st from curriculum_versions where id = vid;
  if st is not null and st <> 'draft' then   -- null = the draft itself is being deleted
    raise exception 'This curriculum version is published and locked. Click "New version" to make changes.';
  end if;
  if tg_table_name = 'curriculum_units' and tg_op = 'UPDATE' and new.version_id <> old.version_id then
    raise exception 'A class can''t be moved to another curriculum version.';
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_lock before insert or update or delete on curriculum_units for each row execute function curriculum_lock();
create trigger trg_lock before insert or update or delete on unit_manual_refs for each row execute function curriculum_lock();

create or replace function curriculum_version_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Only a draft can be deleted. Published versions are kept for the records.'; end if;
    return old;
  end if;
  if coalesce(current_setting('app.publishing', true), '') <> 'on' and coalesce(current_setting('app.seeding', true), '') <> 'on'
     and new.status is distinct from old.status then
    raise exception 'Use Publish to change a version''s status.';
  end if;
  return new;
end $$;
create trigger trg_guard before update or delete on curriculum_versions for each row execute function curriculum_version_guard();

-- 5. Coverage + publish + new version -----------------------------------------
-- Leaves = subsections, plus sections that have none (e.g. Section 12). A leaf is covered when the
-- unit references it directly or references its whole section.
create or replace function curriculum_coverage(vid uuid)
returns table(section_id text, section_no int, title text, parent_title text, class_nos int[])
language sql stable security definer set search_path to 'public' as $$
  with leaves as (
    select m.* from manual_sections m where not exists (select 1 from manual_sections c where c.parent_id = m.id)
  ), hits as (
    select l.id, u.class_no from leaves l
      join unit_manual_refs r on r.section_id = l.id or r.section_id = l.parent_id
      join curriculum_units u on u.seq = r.unit_seq and u.version_id = vid
  )
  select l.id, l.section_no, l.title, p.title,
         coalesce((select array_agg(distinct h.class_no order by h.class_no) from hits h where h.id = l.id), '{}')
  from leaves l left join manual_sections p on p.id = l.parent_id
  where auth.uid() is not null
  order by l.sort
$$;

create or replace function publish_curriculum_version(vid uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v curriculum_versions; missing text; n int; mx int;
begin
  if not is_mgr() then raise exception 'Only Admin, Office or Developer can publish a curriculum.'; end if;
  select * into v from curriculum_versions where id = vid for update;
  if v.status <> 'draft' then raise exception 'Only a draft can be published.'; end if;
  select count(distinct class_no), max(class_no) into n, mx from curriculum_units where version_id = vid;
  if coalesce(n,0) = 0 then raise exception 'Add at least one class before publishing.'; end if;
  if n <> mx then raise exception 'Class numbers must run 1 to % with no gaps.', mx; end if;
  select string_agg(c.section_id || ' ' || c.title, ', ') into missing from curriculum_coverage(vid) c where cardinality(c.class_nos) = 0;
  if missing is not null then raise exception 'Not every part of the manual is covered yet. Missing: %', missing; end if;
  perform set_config('app.publishing', 'on', true);
  update curriculum_versions set status = 'retired' where curriculum_id = v.curriculum_id and status = 'published';
  update curriculum_versions set status = 'published', published_at = now(), published_by = auth.uid() where id = vid;
end $$;

-- Copies the newest version of a curriculum into a new draft (or returns the existing draft).
create or replace function new_curriculum_version(cid uuid) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare src uuid; nv uuid; vno int; u record; ns int;
begin
  if not is_mgr() then raise exception 'Only Admin, Office or Developer can edit curricula.'; end if;
  select id into nv from curriculum_versions where curriculum_id = cid and status = 'draft';
  if nv is not null then return nv; end if;
  select id into src from curriculum_versions where curriculum_id = cid order by version_no desc limit 1;
  select coalesce(max(version_no), 0) + 1 into vno from curriculum_versions where curriculum_id = cid;
  insert into curriculum_versions(curriculum_id, version_no, status, notes) values (cid, vno, 'draft', null) returning id into nv;
  for u in select * from curriculum_units where version_id = src order by sort loop
    insert into curriculum_units(version_id, class_no, sort, label, title, has_test, is_final, questions, reading)
      values (nv, u.class_no, u.sort, u.label, u.title, u.has_test, u.is_final, u.questions, u.reading) returning seq into ns;
    insert into unit_manual_refs(unit_seq, section_id) select ns, section_id from unit_manual_refs where unit_seq = u.seq;
    insert into unit_notes(unit_seq, body) select ns, body from unit_notes where unit_seq = u.seq;
  end loop;
  return nv;
end $$;

-- Latest published version of the default curriculum (used for new classes).
create or replace function default_curriculum_version() returns uuid
language sql stable security definer set search_path to 'public' as $$
  select v.id from curriculum_versions v join curricula c on c.id = v.curriculum_id
  where c.is_default and v.status = 'published' order by v.version_no desc limit 1
$$;
create or replace function legacy_curriculum_version() returns uuid
language sql stable security definer set search_path to 'public' as $$
  select id from curriculum_versions where status = 'legacy' order by created_at limit 1
$$;
create or replace function classes_default_curriculum() returns trigger language plpgsql as $$
begin
  if new.curriculum_version_id is null then new.curriculum_version_id := coalesce(default_curriculum_version(), legacy_curriculum_version()); end if;
  return new;
end $$;
create trigger trg_default_curriculum before insert on classes for each row execute function classes_default_curriculum();
create or replace function new_class_curriculum_version() returns uuid
language sql stable security definer set search_path to 'public' as $$ select coalesce(default_curriculum_version(), legacy_curriculum_version()) $$;

-- Only published (or legacy) versions can be assigned to a class; and once a class has attendance
-- or grades its version can't change.
create or replace function classes_curriculum_guard() returns trigger language plpgsql as $$
declare st text;
begin
  if new.curriculum_version_id is distinct from old.curriculum_version_id then
    select status into st from curriculum_versions where id = new.curriculum_version_id;
    if st not in ('published','legacy','retired') then raise exception 'Pick a published curriculum.'; end if;
    if exists (select 1 from chapter_marks m join students s on s.id = m.student_id where s.class_id = new.id)
       or exists (select 1 from grades g join grade_items gi on gi.id = g.item_id where gi.class_id = new.id) then
      raise exception 'This class already has attendance or grades, so its curriculum is locked.';
    end if;
  end if;
  return new;
end $$;
create trigger trg_curriculum_guard before update of curriculum_version_id on classes for each row execute function classes_curriculum_guard();

-- 6. Existing functions now read the class's own curriculum ----------------------
do $$ declare d text; d0 text; begin
  -- student_progress
  d := pg_get_functiondef('public.student_progress()'::regprocedure); d0 := d;
  d := replace(d, 'per_class as (select class_no, count(*) n from course_outline group by class_no)',
                  'per_class as (select version_id, class_no, count(*) n from curriculum_units group by version_id, class_no)');
  d := replace(d, 'join course_outline o on o.seq = cm.outline_seq join per_class pc on pc.class_no = o.class_no',
                  'join curriculum_units o on o.seq = cm.outline_seq join per_class pc on pc.version_id = o.version_id and pc.class_no = o.class_no');
  if d = d0 or d like '%course_outline%' then raise exception 'student_progress patch failed'; end if;
  execute d;
  -- portal_classes
  d := pg_get_functiondef('public.portal_classes()'::regprocedure); d0 := d;
  d := replace(d, 'from course_outline o where o.class_no = cs.class_no', 'from curriculum_units o where o.version_id = c.curriculum_version_id and o.class_no = cs.class_no');
  if d = d0 or d like '%course_outline%' then raise exception 'portal_classes patch failed'; end if;
  execute d;
  -- import_batch: spreadsheet imports use the original chapter numbers, so imported classes use the original outline
  d := pg_get_functiondef('public.import_batch(jsonb)'::regprocedure); d0 := d;
  if (length(d) - length(replace(d, ') returning id into cid;', ''))) / length(') returning id into cid;') <> 1 then raise exception 'import_batch: unexpected shape'; end if;
  d := replace(d, ') returning id into cid;', ') returning id into cid;
      update classes set curriculum_version_id = legacy_curriculum_version() where id = cid and curriculum_version_id is distinct from legacy_curriculum_version();');
  d := replace(d, 'from course_outline o where o.has_test and not exists',
                  'from curriculum_units o where o.version_id = (select curriculum_version_id from classes where id = cid) and o.has_test and not exists');
  if d like '%course_outline%' then raise exception 'import_batch patch failed'; end if;
  execute d;
  -- seed_demo: demo classes follow the curriculum new classes get
  d := pg_get_functiondef('public.seed_demo(jsonb)'::regprocedure); d0 := d;
  d := replace(d, 'from course_outline o', 'from (select seq, class_no, label, title as chapter, has_test, is_final, questions from curriculum_units where version_id = new_class_curriculum_version()) o');
  if d = d0 or d like '%course_outline%' then raise exception 'seed_demo patch failed'; end if;
  execute d;
end $$;

-- 7. Row-level security ---------------------------------------------------------
alter table manual_sections enable row level security;
alter table question_bank enable row level security;
alter table curricula enable row level security;
alter table curriculum_versions enable row level security;
alter table curriculum_units enable row level security;
alter table unit_manual_refs enable row level security;
alter table unit_notes enable row level security;

create policy ms_sel on manual_sections for select using (auth.uid() is not null);
create policy qb_sel on question_bank for select using (is_staff());
create policy qb_ins on question_bank for insert with check (is_mgr());
create policy qb_upd on question_bank for update using (is_mgr()) with check (is_mgr());
create policy qb_del on question_bank for delete using (is_mgr() and source = 'custom');
create policy cu_sel on curricula for select using (auth.uid() is not null);
create policy cu_w on curricula for all using (is_mgr()) with check (is_mgr());
create policy cv_sel on curriculum_versions for select using (auth.uid() is not null);
create policy cv_w on curriculum_versions for all using (is_mgr()) with check (is_mgr());
create policy un_sel on curriculum_units for select using (auth.uid() is not null);
create policy un_w on curriculum_units for all using (is_mgr()) with check (is_mgr());
create policy ur_sel on unit_manual_refs for select using (auth.uid() is not null);
create policy ur_w on unit_manual_refs for all using (is_mgr()) with check (is_mgr());
create policy nt_sel on unit_notes for select using (is_staff());
create policy nt_w on unit_notes for all using (is_mgr()) with check (is_mgr());

revoke all on function publish_curriculum_version(uuid), new_curriculum_version(uuid) from public, anon;
grant execute on function publish_curriculum_version(uuid), new_curriculum_version(uuid), curriculum_coverage(uuid) to authenticated;

-- 8. Audit trail on the new tables
create trigger curricula_audit after insert or update or delete on curricula for each row execute function audit();
create trigger curriculum_versions_audit after insert or update or delete on curriculum_versions for each row execute function audit();
create trigger curriculum_units_audit after insert or update or delete on curriculum_units for each row execute function audit();
create trigger question_bank_audit after insert or update or delete on question_bank for each row execute function audit();

comment on table course_outline is 'LEGACY. Replaced by curriculum_units in 0017_curriculum; version 1 of "Original course outline" mirrors these rows with the same seq. Becomes read-only in 0017c.';

-- Make-up sessions only count when the other class follows the same curriculum version.
drop function if exists find_makeup(integer);
create function find_makeup(p_class_no integer, p_version uuid default null)
 returns table(session_id uuid, class_code text, location text, date date, start_time time, end_time time, instructor text)
 language sql stable security definer set search_path to 'public' as $$
  select cs.id, c.code, l.name, cs.date, cs.start_time, cs.end_time, coalesce(t.full_name, p.full_name)
  from class_sessions cs join classes c on c.id = cs.class_id left join locations l on l.id = c.location_id
  left join profiles p on p.id = c.instructor_id left join profiles t on t.id = cs.taught_by
  where cs.class_no = p_class_no and cs.date >= current_date and auth.uid() is not null
    and (p_version is null or c.curriculum_version_id = p_version)
  order by cs.date, cs.start_time limit 8 $$;
revoke all on function find_makeup(integer, uuid) from public, anon;
grant execute on function find_makeup(integer, uuid) to authenticated;
