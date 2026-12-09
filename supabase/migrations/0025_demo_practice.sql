-- 0025: In demo mode, students can practice with the drafted answers (marked as drafts in the app) so the school
-- can see the Study guide and final practice test working. After Go live, students only see teacher-approved answers.
drop policy if exists qb_portal on question_bank;
create policy qb_portal on question_bank for select using (
  active and answer is not null and exists(select 1 from my_student_ids())
  and (answer_status = 'reviewed' or coalesce((select value from settings where key = 'demo_mode'), 'false'::jsonb) = 'true'::jsonb));
