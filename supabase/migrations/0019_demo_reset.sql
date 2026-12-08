-- 0019_demo_reset: "Reset demo data" (Developer, demo mode only).
-- Clears the sample school the same way Go live does, but the app STAYS in demo mode, the audit log is kept,
-- and demo logins are kept so the edge function can reload fresh demo data right after.
create or replace function public.demo_reset_purge(p_by uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare n_students int; n_lessons int;
begin
  if setting_text('demo_mode', 'false') <> 'true' then raise exception 'The app is live — demo data can no longer be reset.'; end if;
  select count(*) into n_students from students; select count(*) into n_lessons from lessons;
  perform set_config('app.purging', 'on', true);
  perform set_config('app.importing', 'on', true);
  perform set_config('app.unlocking', 'on', true);
  delete from outbox; delete from action_links; delete from invites; delete from square_checkouts; delete from messages; delete from lesson_notes;
  delete from drive_requests; delete from open_slots; delete from grades; delete from grade_items; delete from attendance; delete from chapter_marks;
  delete from green_cards; delete from charges; delete from payments; delete from student_documents; delete from class_documents; delete from records_exports;
  delete from pay_items; delete from student_users; delete from lessons; delete from students; delete from class_sessions; delete from classes;
  delete from vehicles;
  delete from instructors where profile_id in (select id from profiles where is_demo);
  delete from pay_rates where profile_id in (select id from profiles where is_demo);
  perform set_config('app.purging', 'off', true);
  perform set_config('app.importing', 'off', true);
  perform set_config('app.unlocking', 'off', true);
  insert into audit_log(actor, table_name, row_id, action, data)
    values (p_by, 'settings', 'demo_mode', 'DEMO_RESET', jsonb_build_object('demo_students_deleted', n_students, 'demo_drives_deleted', n_lessons));
  return jsonb_build_object('students', n_students, 'drives', n_lessons);
end $$;
-- only the demo-data edge function (service role) may call it
revoke all on function public.demo_reset_purge(uuid) from public, anon, authenticated;
