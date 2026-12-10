-- 0040: Class 1's end-of-class quiz is 603's 20-question Entrance Sign Exam (graded by the instructor at the end of class).
--  * The "Signs" unit's test is now 20 questions (curriculum lock bypassed with app.seeding for this one change).
--  * Class 1 gradebook columns with no grades yet move to 20 points; ones already graded keep their 10-point record.
--  The exam and its answer key are added in the app: Class 1 → Teach → Teaching guide → Add file.
do $$ begin
  perform set_config('app.seeding', 'on', true);
  update curriculum_units set questions = 20 where class_no = 1 and label = 'Signs' and has_test;
  update course_outline set questions = 20 where class_no = 1 and label = 'Signs' and has_test;
  update grade_items gi set max_points = 20
    where gi.outline_seq in (select seq from curriculum_units where class_no = 1 and label = 'Signs')
      and not exists (select 1 from grades g where g.item_id = gi.id);
end $$;
