-- 0046: Class 1 is the "Opening class": onboarding, documents, driving logs, school policies, syllabus,
--  class rules and course expectations. It ends with the 20-question Entrance Sign Exam.
--  (Drive Right Lesson 2.1 Traffic Signs stays tagged to Class 1 — it's what the sign exam covers.)
do $$ begin
  perform set_config('app.seeding', 'on', true);
  update curriculum_units set label = 'Opening class', title = 'Opening class',
    reading = 'Opening class — onboarding, documents, driving logs, policies, syllabus, class rules and course expectations. Ends with the Entrance Sign Exam (20 questions).'
    where class_no = 1 and not is_final;
  update course_outline set label = 'Opening class', chapter = 'Opening class' where class_no = 1 and label <> 'Final';
  update teach_resources set unit_label = 'Opening class' where class_no = 1 and unit_label = 'Signs';
  insert into unit_notes(unit_seq, body, updated_at)
    select seq, E'Opening class agenda:\n1. Onboarding — welcome, attendance, the opening-day form (QR code)\n2. Required documents — what is still due for each student\n3. Driving logs — how drives and observation hours are recorded\n4. School policies — electronic device policy and school rules\n5. Syllabus — the 15 class nights and what each one covers\n6. Class rules and course expectations\n7. End of class: Entrance Sign Exam (20 questions) — grade with the key and record the number wrong', now()
    from curriculum_units where class_no = 1 and not is_final
    on conflict (unit_seq) do update set body = excluded.body, updated_at = now();
end $$;
