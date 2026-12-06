-- Payment receipts and pay links by text (to whoever pays: parent, or the student for adult / private drives).
create or replace function payer_phone(s students) returns text language sql stable as $$ select case when s.payer = 'student' then s.phone else s.parent_phone end $$;

create or replace function payment_receipt() returns trigger language plpgsql security definer set search_path = public as $$
declare s students%rowtype; bal_left numeric; m text;
begin
  select * into s from students where id = new.student_id;
  if not s.sms_consent or coalesce(payer_phone(s), '') = '' or current_setting('app.importing', true) = 'on' then return new; end if;
  bal_left := greatest(0, balance_due(s.id));
  m := case new.method when 'square' then 'card' when 'venmo' then 'Venmo' when 'cash' then 'cash' when 'check' then 'check' else 'payment' end;
  insert into outbox(channel, to_address, body, kind, student_id) values ('sms', payer_phone(s),
    format('%s: Payment received — $%s (%s) for %s. %s Thank you!', setting_text('school_name', 'Driving School'), to_char(new.amount, 'FM999990.00'), m, s.first_name,
      case when bal_left > 0 then 'Remaining balance: $' || to_char(bal_left, 'FM999990.00') || '.' else 'The balance is paid in full.' end), 'receipt', s.id);
  return new;
end $$;
create trigger trg_payment_receipt after insert on payments for each row execute function payment_receipt();

create or replace function send_pay_link(p_student uuid) returns text language plpgsql security definer set search_path = public as $$
declare s students%rowtype; due numeric; tok uuid; ph text;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  select * into s from students where id = p_student;
  due := balance_due(p_student);
  if due <= 0 then raise exception 'Nothing is due for this student.'; end if;
  ph := payer_phone(s);
  if coalesce(ph, '') = '' then raise exception 'Add the % cell number first.', case when s.payer = 'student' then 'student''s' else 'parent''s' end; end if;
  if not s.sms_consent then raise exception 'This family hasn''t agreed to texts. Turn on text consent on the student''s record first.'; end if;
  tok := action_link('pay', null, p_student);
  insert into outbox(channel, to_address, body, kind, student_id) values ('sms', ph,
    format('%s: %s has a balance of $%s. Pay securely by card here: %s#/pay/%s (Venmo, cash or check: call %s.)', setting_text('school_name', 'Driving School'), s.first_name,
      to_char(due, 'FM999990.00'), setting_text('app_url', ''), tok, setting_text('school_phone', '')), 'pay_link', s.id);
  return 'ok';
end $$;
grant execute on function send_pay_link(uuid) to authenticated;
revoke execute on function payer_phone(students), payment_receipt() from public, anon, authenticated;
