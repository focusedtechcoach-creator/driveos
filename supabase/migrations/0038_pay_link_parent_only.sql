-- 0038: "Text pay link" (Payments page) texts only the parent / guardian's cell, never the student.
create or replace function send_pay_link(p_student uuid) returns text language plpgsql security definer set search_path = public as $$
declare s students%rowtype; due numeric; tok uuid; ph text;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  select * into s from students where id = p_student;
  due := balance_due(p_student);
  if due <= 0 then raise exception 'Nothing is due for this student.'; end if;
  ph := nullif(trim(coalesce(s.parent_phone, '')), '');
  if ph is null then raise exception 'No parent cell number on file for %. Add it on the student''s record first.', s.first_name; end if;
  if not s.sms_consent then raise exception 'This family hasn''t agreed to texts. Turn on text consent on the student''s record first.'; end if;
  tok := action_link('pay', null, p_student);
  insert into outbox(channel, to_address, body, kind, student_id) values ('sms', ph,
    format('%s: %s has a balance of $%s. Pay securely by card here: %s#/pay/%s (Venmo, cash or check: call %s.)', setting_text('school_name', 'Driving School'), s.first_name,
      to_char(due, 'FM999990.00'), setting_text('app_url', ''), tok, setting_text('school_phone', '')), 'pay_link', s.id);
  return 'ok';
end $$;
grant execute on function send_pay_link(uuid) to authenticated;
