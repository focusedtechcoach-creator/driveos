-- 0045: Class 1's quiz is the 20-question Entrance Sign Exam (every other class night: 25 questions).
--  Gradebook columns with no grades yet are renamed "Entrance Sign Exam" and set to 20 questions.
do $$ begin
  perform set_config('app.seeding', 'on', true);
  update curriculum_units set questions = 20 where class_no = 1 and has_test and not is_final;
  update course_outline set questions = 20 where class_no = 1 and has_test and label <> 'Final';
  update grade_items gi set max_points = 20, name = 'Entrance Sign Exam'
    from curriculum_units u where u.seq = gi.outline_seq and u.class_no = 1 and u.has_test and not u.is_final and gi.kind = 'test'
      and not exists (select 1 from grades g where g.item_id = gi.id);
end $$;
