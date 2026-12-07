-- Day-one welcome texts: thank the family for enrolling and send the login link. Skipped if they didn't agree to texts.
create or replace function queue_invite_messages(inv invites) returns void language plpgsql security definer set search_path = public as $$
declare url text := setting_text('app_url', '') || '#/join/' || inv.token; first text := split_part(coalesce(inv.full_name,''), ' ', 1);
  school text := setting_text('school_name', 'Driving School'); s students; what text; kid text;
begin
  select * into s from students where id = inv.student_id;
  if coalesce(inv.phone,'') = '' or (s.id is not null and not coalesce(s.sms_consent, false)) then return; end if;
  what := case when s.kind = 'private' then 'driving lessons' else 'driver''s ed' end;
  kid := coalesce(s.first_name, split_part(coalesce(inv.student_name,''), ' ', 1));
  insert into outbox(channel, to_address, body, kind, invite_id, student_id) values ('sms', inv.phone,
    case when inv.relation = 'parent'
      then format('%s: Hi %s! Thank you for enrolling %s in %s with %s. Create your parent login to view and pay the balance: %s Reply STOP to opt out.', school, first, kid, what, school, url)
      when s.payer = 'student'
      then format('%s: Hi %s! Thank you for enrolling in %s with %s. Create your login to schedule drives, get reminders and pay your balance: %s Reply STOP to opt out.', school, first, what, school, url)
      else format('%s: Hi %s! Thank you for enrolling in %s with %s. Create your login to schedule your drives and get reminders: %s Reply STOP to opt out.', school, first, what, school, url) end,
    'invite', inv.id, inv.student_id);
end $$;
revoke execute on function queue_invite_messages(invites) from public, anon, authenticated;
