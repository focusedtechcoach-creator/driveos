-- DriveOS — who can see and change what (row-level security).
-- Admin: everything. Teacher (instructor): classes, students, drives, grades, state forms, cash/Venmo payments.
-- Student: own schedule, classes, progress. Parent / paying student: money only.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop execute format('alter table %I enable row level security', t); end loop;
end $$;

-- profiles (developer stays invisible to everyone else)
create policy p_sel on profiles for select using (id = auth.uid() or (is_staff() and (role <> 'developer' or my_role() = 'developer')));
create policy p_admin on profiles for all using (is_admin() and (role <> 'developer' or my_role() = 'developer')) with check (is_admin() and (role <> 'developer' or my_role() = 'developer'));
create policy p_upd_self on profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = my_role() and active);

create policy s_sel on settings for select using (auth.uid() is not null);
create policy s_admin on settings for all using (is_admin()) with check (is_admin());
create policy l_sel on locations for select using (auth.uid() is not null);
create policy l_admin on locations for all using (is_admin()) with check (is_admin());
create policy i_sel on instructors for select using (is_staff());
create policy i_admin on instructors for all using (is_admin()) with check (is_admin());
create policy v_sel on vehicles for select using (is_staff());
create policy v_admin on vehicles for all using (is_admin()) with check (is_admin());
create policy co_sel on course_outline for select using (auth.uid() is not null);
create policy co_admin on course_outline for all using (is_admin()) with check (is_admin());

-- classes & sessions: teachers see all (their own by default in the app), edit classes they teach; admin everything
create policy c_sel on classes for select using (is_staff() or id in (select class_id from students where id in (select my_student_ids())));
create policy c_admin on classes for all using (is_admin()) with check (is_admin());
create policy c_teach on classes for update using (teaches_class(id)) with check (teaches_class(id));
create policy cs_sel on class_sessions for select using (is_staff() or class_id in (select class_id from students where id in (select my_student_ids())));
create policy cs_admin on class_sessions for all using (is_admin()) with check (is_admin());
create policy cs_teach on class_sessions for update using (teaches_class(class_id)) with check (teaches_class(class_id));

-- students: teachers onboard and update them (graduated students are locked by trigger)
create policy st_sel on students for select using (is_staff() or id in (select my_student_ids()) or id in (select my_paying_student_ids()));
create policy st_ins on students for insert with check (is_staff());
create policy st_upd on students for update using (is_staff()) with check (is_staff());
create policy su_sel on student_users for select using (is_staff() or profile_id = auth.uid());
create policy su_admin on student_users for all using (is_admin()) with check (is_admin());
create policy inv_sel on invites for select using (is_staff());

-- drives: any teacher can schedule any student with any instructor
create policy le_sel on lessons for select using (is_staff());
create policy le_ins on lessons for insert with check (is_staff());
create policy le_upd on lessons for update using (is_staff());
create policy n_sel on lesson_notes for select using (is_staff());
create policy n_ins on lesson_notes for insert with check (is_staff() and author_id = auth.uid());
create policy os_sel on open_slots for select using (is_staff() or (auth.uid() is not null and status in ('open','asked') and starts_at > now()));
create policy os_ins on open_slots for insert with check (is_staff());
create policy os_upd on open_slots for update using (is_staff());
create policy os_del on open_slots for delete using (is_admin() or instructor_id = auth.uid());
create policy dr_sel on drive_requests for select using (is_staff() or student_id in (select my_student_ids()));
create policy dr_ins on drive_requests for insert with check (is_staff() or student_id in (select my_student_ids()));
create policy dr_upd on drive_requests for update using (is_staff());

-- classroom: attendance, chapters, grades — teachers of the class, or admin; teachers may open other classes to help
create policy a_sel on attendance for select using (is_staff() or student_id in (select my_student_ids()));
create policy a_w on attendance for all using (is_staff() and (is_admin() or not locked)) with check (is_staff());
create policy cm_sel on chapter_marks for select using (is_staff() or student_id in (select my_student_ids()));
create policy cm_ins on chapter_marks for insert with check (is_staff());
create policy cm_upd on chapter_marks for update using (is_staff());
create policy gi_sel on grade_items for select using (is_staff() or class_id in (select class_id from students where id in (select my_student_ids())));
create policy gi_w on grade_items for all using (is_staff()) with check (is_staff());
create policy g_sel on grades for select using (is_staff() or student_id in (select my_student_ids()));
create policy g_w on grades for all using (is_staff()) with check (is_staff());

-- money: teachers record cash/Venmo/check; Square payments are written by the server (webhook)
create policy ch_sel on charges for select using (is_staff() or student_id in (select my_paying_student_ids()));
create policy ch_ins on charges for insert with check (is_staff());
create policy ch_upd on charges for update using (is_admin());
create policy pm_sel on payments for select using (is_staff() or student_id in (select my_paying_student_ids()));
create policy pm_ins on payments for insert with check ((is_admin() or (is_staff() and method in ('cash','venmo','check'))) and square_payment_id is null);
create policy sq_sel on square_checkouts for select using (is_staff() or student_id in (select my_paying_student_ids()));

-- state forms & records
create policy gc_sel on green_cards for select using (is_staff());
create policy gc_ins on green_cards for insert with check (is_staff());
create policy gc_upd on green_cards for update using (is_staff());
create policy sd_sel on student_documents for select using (is_staff());
create policy sd_ins on student_documents for insert with check (is_staff() and uploaded_by = auth.uid());
create policy cd_sel on class_documents for select using (is_staff() or (shared_with_students and archived_at is null and class_id in (select class_id from students where id in (select my_student_ids()))));
create policy cd_ins on class_documents for insert with check (is_staff() and uploaded_by = auth.uid());
create policy cd_upd on class_documents for update using (is_admin() or uploaded_by = auth.uid());
create policy re_sel on records_exports for select using (is_admin());
create policy re_ins on records_exports for insert with check (is_admin());
create policy au_sel on audit_log for select using (is_admin());

-- messages
create policy m_sel on messages for select using ((student_id is not null and (is_staff() or student_id in (select my_student_ids())))
  or (recipient_id is not null and (sender_id = auth.uid() or recipient_id = auth.uid() or is_admin())));
create policy m_ins on messages for insert with check (sender_id = auth.uid() and ((student_id is not null and (is_staff() or student_id in (select my_student_ids())))
  or (student_id is null and recipient_id is not null and is_staff())));
create policy ob_sel on outbox for select using (is_admin());
create policy ob_upd on outbox for update using (is_admin());

-- payroll (admin only; teachers see their own)
create policy pr_sel on pay_rates for select using (is_admin() or profile_id = auth.uid());
create policy pr_admin on pay_rates for all using (is_admin()) with check (is_admin());
create policy pi_sel on pay_items for select using (is_admin() or profile_id = auth.uid());
create policy pi_ins on pay_items for insert with check (is_admin());

-- private file storage: student documents, class documents, records exports
insert into storage.buckets(id, name, public, file_size_limit) values
  ('student-docs','student-docs',false,15728640), ('class-docs','class-docs',false,26214400), ('records','records',false,104857600)
  on conflict (id) do nothing;
create policy "student-docs staff read" on storage.objects for select to authenticated using (bucket_id = 'student-docs' and is_staff());
create policy "student-docs staff write" on storage.objects for insert to authenticated with check (bucket_id = 'student-docs' and is_staff());
create policy "class-docs read" on storage.objects for select to authenticated using (bucket_id = 'class-docs' and (is_staff() or exists(select 1 from class_documents d
  where d.file_path = objects.name and d.shared_with_students and d.class_id in (select s.class_id from students s where s.id in (select my_student_ids())))));
create policy "class-docs write" on storage.objects for insert to authenticated with check (bucket_id = 'class-docs' and is_staff());
create policy "records admin read" on storage.objects for select to authenticated using (bucket_id = 'records' and is_admin());
create policy "records admin write" on storage.objects for insert to authenticated with check (bucket_id = 'records' and is_admin());
-- no delete policies on any bucket: stored records can't be removed from the app (5-year rule)

-- function access
-- Helpers used inside policies must be callable by everyone (they check auth themselves);
-- internal functions that send texts or claim the queue are server-only.
grant execute on all functions in schema public to anon, authenticated;
revoke execute on function queue_text(uuid, text), action_link(text, uuid, uuid), claim_texts(integer), queue_reminders(),
  queue_invite_messages(invites) from public, anon, authenticated;
revoke execute on function setting_text(text, text), setting_num(text, numeric) from public, anon;
