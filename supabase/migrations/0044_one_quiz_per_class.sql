-- 0044: Every class night ends with ONE 25-question quiz; the instructor records the number wrong.
--  (Before: one 10-question test per chapter, so nights covering two chapters had two.)
--  * Each class night keeps a single test (its first chapter unit carries it), 25 questions. The final is unchanged.
--  * Gradebook columns with no grades yet follow: one "Class N quiz" per night, 25 questions; the extra per-chapter
--    columns are archived (hidden, never deleted — 5-year records).
--    Columns that already have grades keep their record.
alter table grade_items add column if not exists archived_at timestamptz;   -- kept 5 years, just hidden
do $$ begin
  perform set_config('app.seeding', 'on', true);
  update curriculum_units u set questions = 25, has_test = true
    where not u.is_final and u.has_test and u.seq = (select min(x.seq) from curriculum_units x where x.version_id = u.version_id and x.class_no = u.class_no and x.has_test and not x.is_final);
  update curriculum_units u set has_test = false
    where not u.is_final and u.has_test and u.seq <> (select min(x.seq) from curriculum_units x where x.version_id = u.version_id and x.class_no = u.class_no and x.has_test and not x.is_final);
  update course_outline o set questions = 25 where o.has_test and o.label <> 'Final' and o.seq = (select min(x.seq) from course_outline x where x.class_no = o.class_no and x.has_test and x.label <> 'Final');
  update course_outline o set has_test = false where o.has_test and o.label <> 'Final' and o.seq <> (select min(x.seq) from course_outline x where x.class_no = o.class_no and x.has_test and x.label <> 'Final');
  update grade_items gi set archived_at = now() where gi.kind = 'test' and gi.archived_at is null and not exists (select 1 from grades g where g.item_id = gi.id)
    and gi.outline_seq in (select seq from curriculum_units where not has_test and not is_final);
  update grade_items gi set max_points = 25, name = 'Class ' || u.class_no || ' quiz'
    from curriculum_units u where u.seq = gi.outline_seq and gi.kind = 'test' and u.has_test and not u.is_final
      and not exists (select 1 from grades g where g.item_id = gi.id);
end $$;
