-- 0022: One curriculum + student study guide
--  * 603 teaches one course: the Chapter Due Dates order. The chapter numbers come from the previous NH Driver's Manual
--    edition (Parts 1–18); students read the current manual (DSMV 360, Rev. 11/25). Each chapter is linked to the
--    sections of the current manual that hold the same material (mapping approved by the school, Dec 9 2026).
--  * The extra "Standard 15-class" curriculum and the empty draft copy are removed (no class ever used them).
--  * Teachers approve the manual's 100 review-question answers; students only see approved ones.
--  * study_progress: which classes a student has marked studied, and their best practice score.

select set_config('app.seeding', 'on', true);

-- 1. Remove the curricula that aren't 603's (guarded: only if no class, attendance mark or grade points at them)
do $$ declare r record; begin
  for r in select cv.id from curriculum_versions cv join curricula c on c.id = cv.curriculum_id
           where (c.name = 'Standard 15-class') or (cv.status = 'draft' and c.is_default) loop
    if exists(select 1 from classes where curriculum_version_id = r.id)
       or exists(select 1 from chapter_marks m join curriculum_units u on u.seq = m.outline_seq where u.version_id = r.id)
       or exists(select 1 from grade_items g join curriculum_units u on u.seq = g.outline_seq where u.version_id = r.id) then
      raise exception 'Curriculum version % is in use and was not removed', r.id;
    end if;
    update curriculum_versions set status = 'draft' where id = r.id;
    delete from curriculum_units where version_id = r.id;
    delete from curriculum_versions where id = r.id;
  end loop;
  delete from curricula c where not exists(select 1 from curriculum_versions v where v.curriculum_id = c.id);
end $$;

update curricula set name = '603 Course — NH Driver''s Manual', is_default = true,
  description = 'The school''s 15 classes in the Chapter Due Dates order. Chapter numbers are from the previous manual edition; each is linked to the matching sections of the current NH Driver''s Manual (DSMV 360, Rev. 11/25), which students read.'
  where is_default;

-- 2. Link each chapter to the current manual
insert into unit_manual_refs (unit_seq, section_id)
select u.seq, m.sid from curriculum_units u
join curriculum_versions v on v.id = u.version_id and v.status = 'legacy'
join (values
  ('Signs', array['6.4','6.5','6.6','6.7','6.8','6.9','6.10']),
  ('Ch 2',  array['1.7','1.8','1.9','1.10','2']),
  ('Ch 1',  array['1.1','1.2','1.3','1.4','1.5','1.6']),
  ('Ch 5',  array['6.1','6.2','6.3','6.11','5.2']),
  ('Ch 15', array['2.2','2.7','3.1','3.2','3.3','3.4','3.6']),
  ('Ch 9',  array['5.3']),
  ('Ch 4',  array['4','5.12']),
  ('Ch 10', array['7.7','7.8','7.9','5.8']),
  ('Ch 6',  array['5.1','5.4','7.2','7.3','7.4','7.5']),
  ('Ch 11', array['5.9','5.10','5.11']),
  ('Ch 14', array['3.5','2.8']),
  ('Ch 8',  array['5.5','7.6','6.9']),
  ('Ch 12', array['10']),
  ('Ch 16', array['9']),
  ('Ch 17', array['8','3.7']),
  ('Ch 13', array['5.6','7.1']),
  ('Ch 7',  array['5.6','5.7','8.3']),
  ('Ch 18', array['11']),
  ('Final', array['12'])
) as map(label, secs) on map.label = u.label
cross join lateral unnest(map.secs) as m(sid)
on conflict do nothing;

update curriculum_units u set reading = 'Verbal lesson in class — not in the manual'
  from curriculum_versions v where v.id = u.version_id and v.status = 'legacy' and u.label = 'Ch 3';
update curriculum_units u set is_final = true
  from curriculum_versions v where v.id = u.version_id and v.status = 'legacy' and u.label = 'Final';

-- 3. Teachers approve answers; students see approved, active questions
drop policy if exists qb_upd on question_bank;
create policy qb_upd on question_bank for update using (is_staff()) with check (is_staff());
drop policy if exists qb_portal on question_bank;
create policy qb_portal on question_bank for select using (active and answer_status = 'reviewed' and exists(select 1 from my_student_ids()));
alter table question_bank add column if not exists reviewed_by uuid references profiles(id) on delete set null;
alter table question_bank add column if not exists reviewed_at timestamptz;

-- 4. Study progress
create table if not exists study_progress (
  student_id uuid not null references students(id) on delete cascade,
  unit_seq int not null references curriculum_units(seq),
  studied_at timestamptz,
  best_right int, best_total int,
  updated_at timestamptz not null default now(),
  primary key (student_id, unit_seq)
);
alter table study_progress enable row level security;
drop policy if exists sp_sel on study_progress;
create policy sp_sel on study_progress for select using (is_staff() or student_id in (select my_student_ids()));
drop policy if exists sp_ins on study_progress;
create policy sp_ins on study_progress for insert with check (student_id in (select my_student_ids()));
drop policy if exists sp_upd on study_progress;
create policy sp_upd on study_progress for update using (student_id in (select my_student_ids())) with check (student_id in (select my_student_ids()));
