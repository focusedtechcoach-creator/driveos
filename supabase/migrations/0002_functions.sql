-- DriveOS — helper functions, rules and triggers.
create or replace function setting_text(k text, dflt text default null) returns text language sql stable security definer set search_path = public as
$$ select coalesce((select value #>> '{}' from settings where key = k), dflt) $$;
create or replace function setting_num(k text, dflt numeric default null) returns numeric language sql stable security definer set search_path = public as
$$ select coalesce((select (value #>> '{}')::numeric from settings where key = k), dflt) $$;

-- ---------- who am I ----------
create or replace function my_role() returns app_role language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() and active $$;
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('developer','admin'), false) $$;
create or replace function is_mgr() returns boolean language sql stable security definer set search_path = public as   -- kept for older code paths: same as admin
$$ select is_admin() $$;
create or replace function is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(my_role() in ('developer','admin','instructor'), false) $$;
create or replace function my_student_ids() returns setof uuid language sql stable security definer set search_path = public as
$$ select su.student_id from student_users su join profiles p on p.id = su.profile_id where su.profile_id = auth.uid() and p.active and su.relation = 'student' $$;
-- The payer for a student: the parent, or the student themself when students.payer = 'student' (adult / private drives).
create or replace function my_paying_student_ids() returns setof uuid language sql stable security definer set search_path = public as
$$ select su.student_id from student_users su join profiles p on p.id = su.profile_id join students s on s.id = su.student_id
   where su.profile_id = auth.uid() and p.active and ((su.relation = 'parent' and s.payer = 'parent') or (su.relation = 'student' and s.payer = 'student')) $$;
create or replace function teaches_class(cid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from classes where id = cid and (instructor_id = auth.uid() or auth.uid() = any(instructor_ids)))
       or exists(select 1 from class_sessions where class_id = cid and taught_by = auth.uid()) $$;
create or replace function needs_bootstrap() returns boolean language sql stable security definer set search_path = public as
$$ select not exists(select 1 from profiles) $$;
create or replace function public_staff_name(p_full text) returns text language sql stable security definer set search_path = public as
$$ select trim(setting_text('staff_prefix', '') || ' ' || split_part(trim(coalesce(p_full,'')), ' ', 1)) $$;

-- ---------- audit + 5-year retention ----------
create or replace function audit() returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), tg_table_name, coalesce(r->>'id', r->>'profile_id', ''), tg_op, r);
  return coalesce(new, old);
end $$;

create or replace function retain_records() returns trigger language plpgsql security definer set search_path = public as $$
declare col text := tg_argv[0]; d timestamptz; yrs int;
begin
  yrs := greatest(5, coalesce(setting_num('records_retention_years', 5)::int, 5));
  d := nullif(to_jsonb(old) ->> col, '')::timestamptz;
  if d is null or d > now() - make_interval(years => yrs) then
    raise exception 'RETENTION: This record must be kept for % years (NH Saf-C 3114.05). It can be archived but not deleted until %.', yrs,
      to_char(coalesce(d, now()) + make_interval(years => yrs), 'Mon DD, YYYY');
  end if;
  return old;
end $$;
create or replace function retain_no_truncate() returns trigger language plpgsql as $$
begin raise exception 'RETENTION: records can''t be bulk-deleted (NH Saf-C 3114.05 — keep 5 years).'; end $$;

-- ---------- graduation lock: a graduated student's records are read-only ----------
create or replace function student_is_locked(p_student uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select locked_at is not null and not (coalesce(unlocked_until, '-infinity') > now()) from students where id = p_student), false)
$$;
create or replace function guard_locked() returns trigger language plpgsql security definer set search_path = public as $$
declare sid uuid; r jsonb;
begin
  if auth.uid() is null or current_setting('app.unlocking', true) = 'on' or current_setting('app.importing', true) = 'on' then return coalesce(new, old); end if;
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  sid := case when tg_table_name = 'students' then (r->>'id')::uuid else (r->>'student_id')::uuid end;
  if tg_table_name = 'grades' and sid is null then sid := (r->>'student_id')::uuid; end if;
  if sid is not null and student_is_locked(sid) then
    raise exception 'LOCKED: This student has graduated, so their records are read-only (kept 5 years for the state). An Admin can open a correction with a reason.';
  end if;
  return coalesce(new, old);
end $$;

create or replace function lock_on_green_card() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.unlocking', 'on', true);
  if new.status = 'issued' and (tg_op = 'INSERT' or old.status is distinct from 'issued') then
    update students set status = 'completed', completed_at = coalesce(completed_at, now()), locked_at = now(), unlocked_until = null where id = new.student_id;
  elsif tg_op = 'UPDATE' and new.status = 'voided' and old.status = 'issued'
        and not exists(select 1 from green_cards g where g.student_id = new.student_id and g.status = 'issued' and g.id <> new.id) then
    update students set locked_at = null, status = 'enrolled', completed_at = null where id = new.student_id;   -- card voided: re-open until a new card is issued
  end if;
  perform set_config('app.unlocking', 'off', true);
  return new;
end $$;

-- Admin opens a 30-minute correction window on a graduated student's record. The reason is kept in the audit log.
create or replace function admin_unlock(p_student uuid, p_reason text) returns timestamptz language plpgsql security definer set search_path = public as $$
declare t timestamptz := now() + interval '30 minutes';
begin
  if not is_admin() then raise exception 'Only an Admin can correct a graduated student''s record.'; end if;
  if length(trim(coalesce(p_reason,''))) < 5 then raise exception 'Please write a reason for the correction.'; end if;
  perform set_config('app.unlocking', 'on', true);
  update students set unlocked_until = t, unlock_reason = p_reason where id = p_student;
  perform set_config('app.unlocking', 'off', true);
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), 'students', p_student::text, 'CORRECTION_OPENED', jsonb_build_object('reason', p_reason, 'until', t));
  return t;
end $$;

create or replace function protect_developer() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  if (tg_op <> 'INSERT' and old.role = 'developer') or (tg_op <> 'DELETE' and new.role = 'developer') then
    if coalesce(my_role()::text, '') <> 'developer' and not (tg_op = 'UPDATE' and old.id = auth.uid()) then raise exception 'Not allowed: this account is protected.'; end if;
  end if;
  return coalesce(new, old);
end $$;

create or replace function set_license_expiry() returns trigger language plpgsql as $$
begin
  if new.license_active_date is not null and (new.license_expires is null or tg_op = 'UPDATE' and
     (new.license_active_date is distinct from old.license_active_date or new.cert_type is distinct from old.cert_type) and new.license_expires is not distinct from old.license_expires) then
    new.license_expires := new.license_active_date + (case when new.cert_type = 'provisional' then interval '2 years' else interval '3 years' end);
  end if;
  return new;
end $$;

-- ---------- money ----------
create or replace function forfeit_due(p_student uuid) returns numeric language sql stable security definer set search_path = public as $$
  with c as (select coalesce(sum(amount) filter (where status <> 'waived'),0) total, coalesce(sum(amount) filter (where status <> 'waived' and kind = 'forfeit'),0) forf
             from charges where student_id = p_student),
       p as (select coalesce(sum(amount),0) paid from payments where student_id = p_student)
  select case when auth.uid() is null or is_staff() or p_student in (select my_student_ids()) or p_student in (select my_paying_student_ids())
              then greatest(0, least(c.forf, c.total - p.paid)) else 0 end from c, p $$;
create or replace function balance_due(p_student uuid) returns numeric language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null or is_staff() or p_student in (select my_paying_student_ids())
    then greatest(0, coalesce((select sum(amount) from charges where student_id = p_student and status <> 'waived'),0) - coalesce((select sum(amount) from payments where student_id = p_student),0))
    else 0 end $$;
create or replace function forfeits_due() returns table(student_id uuid, amount numeric) language sql stable security definer set search_path = public as $$
  select s.id, forfeit_due(s.id) from students s
  where is_staff() and exists(select 1 from charges c where c.student_id = s.id and c.kind = 'forfeit' and c.status <> 'waived') and forfeit_due(s.id) > 0 $$;
create or replace function payment_status() returns table(student_id uuid, charged numeric, paid numeric, status text) language sql stable security definer set search_path = public as $$
  select s.id, c.amt, p.amt, case when c.amt <= 0 then 'none' when p.amt >= c.amt then 'paid' when p.amt > 0 then 'partial' else 'unpaid' end
  from students s
  cross join lateral (select coalesce(sum(amount),0) amt from charges where student_id = s.id and status <> 'waived') c
  cross join lateral (select coalesce(sum(amount),0) amt from payments where student_id = s.id) p
  where is_staff() or s.id in (select my_paying_student_ids()) $$;

create or replace function forfeit_charge() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'forfeit' and old.status is distinct from 'forfeit' and not exists(select 1 from charges where lesson_id = new.id and kind = 'forfeit') then
    insert into charges(student_id, kind, description, amount, status, lesson_id, created_by)
    values (new.student_id, 'forfeit', 'Forfeit — drive ' || to_char(new.starts_at at time zone 'America/New_York','Dy Mon FMDD, FMHH12:MI AM'),
            setting_num('forfeit_fee', 130), 'due', new.id, auth.uid());
    perform queue_text(new.id, 'forfeit_payer');
  end if;
  return new;
end $$;

-- ---------- drive rules (NH Saf-C 3110) ----------
create or replace function check_lesson() returns trigger language plpgsql security definer set search_path = public as $$
declare tz text := 'America/New_York'; st students%rowtype; dur int := extract(epoch from (new.ends_at - new.starts_at))/60;
        done int; inst_day int; lt_start time; lt_end time; latest time;
begin
  if current_setting('app.importing', true) = 'on' then return new; end if;
  if new.status not in ('scheduled','completed') then return new; end if;
  if tg_op = 'UPDATE' and new.starts_at = old.starts_at and new.ends_at = old.ends_at and new.student_id = old.student_id
     and new.instructor_id is not distinct from old.instructor_id and new.vehicle_id is not distinct from old.vehicle_id
     and new.observer_id is not distinct from old.observer_id and old.status in ('scheduled','completed') then return new; end if;
  if new.override_reason is not null and is_admin() then return new; end if;
  if new.instructor_id is null then raise exception 'Pick the instructor for this drive.'; end if;
  select * into st from students where id = new.student_id;
  if tg_op = 'INSERT' and new.status = 'scheduled' and forfeit_due(new.student_id) > 0 then
    raise exception 'FORFEIT_DUE: % has an unpaid forfeit fee of $%. It must be paid before the next drive is booked.',
      st.first_name || ' ' || st.last_name, to_char(forfeit_due(new.student_id),'FM999990.00'); end if;
  lt_start := (new.starts_at at time zone tz)::time; lt_end := (new.ends_at at time zone tz)::time;
  latest := case when st.night_consent then time '22:00' else time '21:00' end;
  if (new.starts_at at time zone tz)::date <> (new.ends_at at time zone tz)::date then raise exception 'A drive must start and end on the same day.'; end if;
  if lt_start < time '06:00' then raise exception 'NH rule (Saf-C 3110.13): drives cannot start before 6:00 a.m.'; end if;
  if lt_end > latest then raise exception 'NH rule (Saf-C 3110.13): drives must end by %.', case when st.night_consent then '10:00 p.m.' else '9:00 p.m. (10:00 p.m. needs parent consent on file)' end; end if;
  if exists(select 1 from lessons l where l.id <> new.id and l.instructor_id = new.instructor_id and l.status in ('scheduled','completed')
            and tstzrange(l.starts_at,l.ends_at) && tstzrange(new.starts_at,new.ends_at)) then raise exception 'This instructor already has a drive at that time.'; end if;
  if exists(select 1 from lessons l where l.id <> new.id and l.status in ('scheduled','completed')
            and (l.student_id in (new.student_id, new.observer_id) or l.observer_id in (new.student_id, new.observer_id))
            and tstzrange(l.starts_at,l.ends_at) && tstzrange(new.starts_at,new.ends_at)) then raise exception 'The student or observer already has a drive at that time.'; end if;
  if new.vehicle_id is not null and new.kind = 'driver_ed' and not (select dual_control from vehicles where id = new.vehicle_id) then
    raise exception 'NH rule (Saf-C 3110.05): driver ed drives and observation must be in a dual-control vehicle.'; end if;
  select coalesce(sum(extract(epoch from (l.ends_at-l.starts_at))/60),0)::int into inst_day from lessons l
    where l.id <> new.id and l.instructor_id = new.instructor_id and l.status in ('scheduled','completed')
    and (l.starts_at at time zone tz)::date = (new.starts_at at time zone tz)::date;
  if inst_day + dur > 600 then raise exception 'NH rule (Saf-C 3110.13): an instructor can give at most 10 hours of drives per day.'; end if;
  if new.kind = 'driver_ed' then
    select st.prior_btw_min + coalesce(sum(extract(epoch from (l.ends_at-l.starts_at))/60),0)::int into done
      from lessons l where l.student_id = new.student_id and l.status = 'completed' and l.id <> new.id;
    if dur > 120 then raise exception 'NH rule (Saf-C 3110.06): drives can be at most 2 hours.'; end if;
    if dur > 60 and done < 360 then raise exception 'NH rule (Saf-C 3110.06): 2-hour drives are only allowed after the first 6 hours (this student has % min).', done; end if;
    if exists(select 1 from lessons l where l.id <> new.id and l.student_id = new.student_id and l.status in ('scheduled','completed')
              and (l.starts_at at time zone tz)::date = (new.starts_at at time zone tz)::date) then
      raise exception 'NH rule (Saf-C 3110.06): only one drive per student per day.'; end if;
  end if;
  return new;
end $$;

create or replace function limit_requests() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; due numeric;
begin
  if is_staff() or new.kind <> 'book' then return new; end if;
  due := forfeit_due(new.student_id);
  if due > 0 then raise exception 'A forfeit fee of $% is still due. Once it''s paid you can request your next drive.', to_char(due,'FM999990.00'); end if;
  select count(*) into n from drive_requests where student_id = new.student_id and kind = 'book'
    and created_at >= date_trunc('week', now() at time zone 'America/New_York') at time zone 'America/New_York';
  if n >= coalesce(setting_num('max_requests_per_week', 3)::int, 3) then
    raise exception 'You can send up to % drive requests per week. Your instructors will get back to you.', coalesce(setting_num('max_requests_per_week', 3)::int, 3); end if;
  return new;
end $$;

-- ---------- text messages (sent through the school's GoHighLevel number) ----------
create or replace function action_link(p_kind text, p_lesson uuid, p_student uuid default null) returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid; l lessons%rowtype;
begin
  if p_lesson is not null then select * into l from lessons where id = p_lesson; select token into t from action_links where kind = p_kind and lesson_id = p_lesson; end if;
  if t is null then
    insert into action_links(kind, lesson_id, student_id, expires_at)
    values (p_kind, p_lesson, coalesce(l.student_id, p_student), case when p_kind = 'forfeit' then l.starts_at else now() + interval '45 days' end) returning token into t;
  end if;
  return t;
end $$;

-- Students get booking/reminder texts. Whoever pays (parent, or the student for adult/private) gets money texts only.
create or replace function queue_text(p_lesson uuid, p_kind text) returns integer language plpgsql security definer set search_path = public as $$
declare l lessons%rowtype; s students%rowtype; ins text; whenx text; url text; fee numeric; n int := 0; body text; to_phone text; school text;
begin
  select * into l from lessons where id = p_lesson; if l.id is null then return 0; end if;
  select * into s from students where id = l.student_id;
  if not s.sms_consent then return 0; end if;
  school := setting_text('school_name', 'Driving School');
  select public_staff_name(full_name) into ins from profiles where id = l.instructor_id;
  whenx := to_char(l.starts_at at time zone 'America/New_York', 'Dy Mon FMDD "at" FMHH12:MI AM');
  url := setting_text('app_url', ''); fee := setting_num('forfeit_fee', 130);
  if p_kind = 'booked' then
    body := format('%s: Hi %s! Your drive is booked for %s with %s.%s Need to change it? Use the app at least 24 hrs before: %s Reply STOP to opt out.', school, s.first_name, whenx, ins, coalesce(' Pickup: '||l.pickup||'.',''), url); to_phone := s.phone;
  elsif p_kind = 'remind48' then
    body := format('%s: Reminder, %s — your drive is in 2 days: %s with %s. To change or cancel, do it in the app before %s: %s', school, s.first_name, whenx, ins,
      to_char((l.starts_at - interval '24 hours') at time zone 'America/New_York','Dy FMHH12:MI AM'), url); to_phone := s.phone;
  elsif p_kind = 'remind24' then
    body := format('%s: Hi %s, your drive is tomorrow, %s with %s. Can''t make it? Tap to forfeit: %s#/f/%s A $%s forfeit fee must be paid before your next drive.', school, s.first_name, whenx, ins, url, action_link('forfeit', l.id), fee::int); to_phone := s.phone;
  elsif p_kind = 'forfeit_payer' then
    if s.payer = 'student' then
      body := format('%s: Your drive on %s was forfeited. A $%s forfeit fee is due before your next drive. Pay here: %s#/pay/%s', school, whenx, fee::int, url, action_link('pay', l.id)); to_phone := s.phone;
    else
      body := format('%s: %s forfeited the drive on %s (cancelled within 24 hours). A $%s forfeit fee is due before %s''s next drive. Pay here: %s#/pay/%s', school, s.first_name, whenx, fee::int, s.first_name, url, action_link('pay', l.id)); to_phone := s.parent_phone;
    end if;
  else return 0; end if;
  if body is not null and coalesce(to_phone,'') <> '' then
    insert into outbox(channel, to_address, body, kind, status, lesson_id, student_id) values ('sms', to_phone, body, p_kind, 'queued', l.id, s.id) on conflict do nothing;
    get diagnostics n = row_count; end if;
  return n;
end $$;

create or replace function lesson_texts() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('app.importing', true) = 'on' then return new; end if;
  if new.status = 'scheduled' and new.starts_at > now() and (tg_op = 'INSERT' or old.starts_at <> new.starts_at or old.instructor_id is distinct from new.instructor_id) then
    if tg_op = 'UPDATE' then delete from outbox where lesson_id = new.id and status = 'queued'; delete from outbox where lesson_id = new.id and kind = 'booked'; end if;
    perform queue_text(new.id, 'booked');
  end if;
  if tg_op = 'UPDATE' and new.status <> 'scheduled' then update outbox set status = 'skipped' where lesson_id = new.id and status = 'queued' and kind like 'remind%'; end if;
  return new;
end $$;

create or replace function queue_reminders() returns integer language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from lessons l where l.status='scheduled' and l.starts_at between now() + interval '24 hours' and now() + interval '48 hours'
           and l.created_at < l.starts_at - interval '48 hours' and not exists(select 1 from outbox o where o.lesson_id=l.id and o.kind='remind48') loop
    n := n + queue_text(r.id, 'remind48'); end loop;
  for r in select id from lessons l where l.status='scheduled' and l.starts_at between now() and now() + interval '24 hours'
           and l.created_at < l.starts_at - interval '24 hours' and not exists(select 1 from outbox o where o.lesson_id=l.id and o.kind='remind24') loop
    n := n + queue_text(r.id, 'remind24'); end loop;
  return n;
end $$;

create or replace function claim_texts(p_limit integer default 25) returns setof outbox language plpgsql security definer set search_path = public as $$
begin
  update outbox set status = 'queued' where status = 'sending' and claimed_at < now() - interval '10 minutes';
  return query update outbox o set status = 'sending', claimed_at = now()
    where o.id in (select id from outbox where channel = 'sms' and status = 'queued' and send_after <= now() order by created_at limit p_limit for update skip locked)
    returning o.*;
end $$;

create or replace function outbox_kick() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists(select 1 from new_rows where channel = 'sms' and status = 'queued' and send_after <= now()) and setting_text('texts_live', 'false') = 'true'
     and setting_text('project_url') is not null then
    perform net.http_post(url := setting_text('project_url') || '/functions/v1/send-texts', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb);
  end if;
  return null;
end $$;

-- Login links for the student and the payer, sent by text the day they're onboarded.
create or replace function queue_invite_messages(inv invites) returns void language plpgsql security definer set search_path = public as $$
declare url text := setting_text('app_url', '') || '#/join/' || inv.token; first text := split_part(coalesce(inv.full_name,''), ' ', 1); school text := setting_text('school_name', 'Driving School');
begin
  if coalesce(inv.phone,'') <> '' then
    insert into outbox(channel, to_address, body, kind, invite_id, student_id) values ('sms', inv.phone,
      case when inv.relation = 'parent'
        then format('%s: Hi %s! Set up your parent login for %s to see and pay balances and fees: %s Reply STOP to opt out.', school, first, inv.student_name, url)
        else format('%s: Hi %s! Set up your login to schedule your drives and get reminders: %s Reply STOP to opt out.', school, first, url) end, 'invite', inv.id, inv.student_id);
  end if;
end $$;

create or replace function create_student_invites(p_student uuid) returns integer language plpgsql security definer set search_path = public as $$
declare s students; inv invites; n int := 0;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  select * into s from students where id = p_student;
  if coalesce(s.phone,'') <> '' or coalesce(s.email,'') <> '' then
    insert into invites(student_id, relation, full_name, email, phone, student_name) values (s.id, 'student', s.first_name||' '||s.last_name, s.email, s.phone, s.first_name||' '||s.last_name) returning * into inv;
    perform queue_invite_messages(inv); n := n + 1; end if;
  if s.payer = 'parent' and (coalesce(s.parent_phone,'') <> '' or coalesce(s.parent_email,'') <> '') then
    insert into invites(student_id, relation, full_name, email, phone, student_name) values (s.id, 'parent', coalesce(s.parent_name,'Parent'), s.parent_email, s.parent_phone, s.first_name||' '||s.last_name) returning * into inv;
    perform queue_invite_messages(inv); n := n + 1; end if;
  return n;
end $$;

-- ---------- text-message links (no login needed) ----------
create or replace function link_info(p_token uuid) returns table(kind text, valid boolean, reason text, student_first text, payer text, starts_at timestamptz, ends_at timestamptz,
  instructor text, pickup text, lesson_status text, fee numeric, due numeric, school_name text, school_phone text, card_fee_pct numeric)
language plpgsql stable security definer set search_path = public as $$
declare a action_links%rowtype; l lessons%rowtype; s students%rowtype; d numeric;
begin
  select * into a from action_links where token = p_token;
  if a.token is null then return query select null::text, false, 'This link is not valid.', null::text, null::text, null::timestamptz, null::timestamptz, null::text, null::text, null::text, null::numeric, null::numeric, null::text, null::text, null::numeric; return; end if;
  select * into l from lessons where id = a.lesson_id; select * into s from students where id = a.student_id;
  select greatest(0, coalesce(sum(c.amount),0) - coalesce((select sum(amount) from payments where student_id = s.id),0)) into d from charges c where c.student_id = s.id and c.status <> 'waived';
  return query select a.kind,
    case when a.kind = 'forfeit' then l.status = 'scheduled' and l.starts_at > now() else d > 0 and a.expires_at > now() end,
    case when a.kind = 'forfeit' and l.status = 'forfeit' then 'This drive was already forfeited.'
         when a.kind = 'forfeit' and l.status <> 'scheduled' then 'This drive was already changed or cancelled.'
         when a.kind = 'forfeit' and l.starts_at <= now() then 'This drive has already started.'
         when a.kind = 'pay' and d <= 0 then 'Nothing is due — thank you!'
         when a.kind = 'pay' and a.expires_at <= now() then 'This link has expired. Please pay in the app.'
         else null end,
    s.first_name, s.payer, l.starts_at, l.ends_at, (select public_staff_name(full_name) from profiles where id = l.instructor_id), l.pickup, l.status,
    setting_num('forfeit_fee', 130), d, setting_text('school_name'), setting_text('school_phone'), setting_num('card_fee_pct', 3);
end $$;

create or replace function link_forfeit(p_token uuid) returns text language plpgsql security definer set search_path = public as $$
declare a action_links%rowtype; l lessons%rowtype;
begin
  select * into a from action_links where token = p_token and kind = 'forfeit';
  if a.token is null then raise exception 'This link is not valid.'; end if;
  select * into l from lessons where id = a.lesson_id for update;
  if l.status <> 'scheduled' or l.starts_at <= now() then raise exception 'This drive can no longer be changed.'; end if;
  if l.starts_at > now() + interval '24 hours' then raise exception 'This drive is more than 24 hours away — cancel it in the app instead.'; end if;
  update lessons set status = 'forfeit', cancelled_at = now(), cancel_reason = 'Student forfeited from text link (within 24 hours)' where id = l.id;
  insert into drive_requests(student_id, kind, lesson_id, message, status) values (l.student_id, 'cancel', l.id, 'Student forfeited this drive within 24 hours (from the text link).', 'closed');
  update action_links set used_at = now() where token = p_token;
  return 'ok';
end $$;

create or replace function student_forfeit(p_lesson uuid) returns numeric language plpgsql security definer set search_path = public as $$
declare l lessons%rowtype;
begin
  select * into l from lessons where id = p_lesson;
  if l.id is null or l.student_id not in (select my_student_ids()) then raise exception 'Only the student can change or cancel their drive.'; end if;
  if l.status <> 'scheduled' or l.starts_at <= now() then raise exception 'This drive can no longer be changed.'; end if;
  if l.starts_at > now() + interval '24 hours' then raise exception 'This drive is more than 24 hours away — cancel it without a fee instead.'; end if;
  update lessons set status = 'forfeit', cancelled_at = now(), cancel_reason = 'Student cancelled within 24 hours (forfeit)' where id = p_lesson;
  insert into drive_requests(student_id, kind, lesson_id, message, status, requested_by) values (l.student_id, 'cancel', l.id, 'Student forfeited this drive within 24 hours.', 'closed', auth.uid());
  return forfeit_due(l.student_id);
end $$;

-- Students cancel their own drive for free when it's more than 24 hours away.
create or replace function student_cancel(p_lesson uuid) returns void language plpgsql security definer set search_path = public as $$
declare l lessons%rowtype;
begin
  select * into l from lessons where id = p_lesson;
  if l.id is null or l.student_id not in (select my_student_ids()) then raise exception 'Only the student can change or cancel their drive.'; end if;
  if l.status <> 'scheduled' then raise exception 'This drive can no longer be changed.'; end if;
  if l.starts_at <= now() + interval '24 hours' then raise exception 'Less than 24 hours away — this would be a forfeit.'; end if;
  update lessons set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Cancelled by student (24+ hours ahead)' where id = p_lesson;
  insert into drive_requests(student_id, kind, lesson_id, message, status, requested_by) values (l.student_id, 'cancel', l.id, 'Student cancelled more than 24 hours ahead.', 'closed', auth.uid());
end $$;

-- ---------- progress, portal views ----------
create or replace function student_progress() returns table(student_id uuid, classroom_min integer, absent_min integer, good_cause_min integer, btw_min integer, obs_min integer,
  btw_week_3h_count integer, first_drive date, last_drive date, scheduled_count integer, chapters_present integer, chapters_absent integer, essays_missing integer)
language sql stable security definer set search_path = public as $$
  with vis as (select id from students where is_staff() or id in (select my_student_ids())),
  per_class as (select class_no, count(*) n from course_outline group by class_no),
  marks as (select cm.*, o.class_no, pc.n from chapter_marks cm join course_outline o on o.seq = cm.outline_seq join per_class pc on pc.class_no = o.class_no)
  select s.id,
    coalesce((select sum(extract(epoch from (cs.end_time-cs.start_time))/60) from class_sessions cs
       where exists (select 1 from chapter_marks m where m.student_id = s.id and m.session_id = cs.id and m.status = 'present')),0)::int,
    coalesce((select sum(120.0/m.n) from marks m where m.student_id = s.id and m.status = 'absent'),0)::int,
    coalesce((select sum(120.0/m.n) from marks m where m.student_id = s.id and m.status = 'absent' and m.essay_received),0)::int,
    s.prior_btw_min + coalesce((select sum(extract(epoch from (l.ends_at-l.starts_at))/60) from lessons l where l.student_id=s.id and l.status='completed'),0)::int,
    s.prior_obs_min + coalesce((select sum(extract(epoch from (l.ends_at-l.starts_at))/60) from lessons l where l.observer_id=s.id and l.status='completed'),0)::int,
    coalesce((select count(*) from (select date_trunc('week', l.starts_at at time zone 'America/New_York' + interval '1 day') w
        from lessons l where l.student_id=s.id and l.status in ('completed','scheduled') group by 1 having sum(extract(epoch from (l.ends_at-l.starts_at))/60) >= 180) x),0)::int,
    (select min((l.starts_at at time zone 'America/New_York')::date) from lessons l where l.student_id=s.id and l.status='completed'),
    (select max((l.starts_at at time zone 'America/New_York')::date) from lessons l where l.student_id=s.id and l.status='completed'),
    (select count(*) from lessons l where (l.student_id=s.id or l.observer_id=s.id) and l.status='scheduled')::int,
    (select count(*) from chapter_marks m where m.student_id = s.id and m.status = 'present')::int,
    (select count(*) from chapter_marks m where m.student_id = s.id and m.status = 'absent')::int,
    (select count(*) from chapter_marks m where m.student_id = s.id and m.status = 'absent' and not m.essay_received)::int
  from students s join vis on vis.id = s.id $$;

create or replace function portal_lessons() returns table(id uuid, student_id uuid, role text, starts_at timestamptz, ends_at timestamptz, status text, instructor_name text, pickup text, description text)
language sql stable security definer set search_path = public as $$
  select l.id, s.id, case when l.student_id = s.id then 'driver' else 'observer' end, l.starts_at, l.ends_at, l.status,
    coalesce(public_staff_name(p.full_name), l.instructor_name), l.pickup, null::text
  from lessons l join students s on s.id in (l.student_id, l.observer_id) left join profiles p on p.id = l.instructor_id
  where s.id in (select my_student_ids()) order by l.starts_at $$;
create or replace function portal_classes() returns table(student_id uuid, class_code text, location text, class_no integer, chapters text, date date, start_time time, end_time time)
language sql stable security definer set search_path = public as $$
  select s.id, c.code, l.name, cs.class_no, (select string_agg(o.label, ' & ' order by o.seq) from course_outline o where o.class_no = cs.class_no), cs.date, cs.start_time, cs.end_time
  from students s join classes c on c.id = s.class_id join class_sessions cs on cs.class_id = c.id left join locations l on l.id = c.location_id
  where s.id in (select my_student_ids()) order by cs.date $$;
create or replace function portal_contacts() returns table(student_id uuid, instructor_id uuid, instructor_name text, instructor_phone text)
language sql stable security definer set search_path = public as $$
  select s.id, p.id, public_staff_name(p.full_name), p.phone from students s left join classes c on c.id = s.class_id left join profiles p on p.id = c.instructor_id
  where s.id in (select my_student_ids()) $$;
create or replace function portal_instructors() returns table(id uuid, full_name text, phone text, area text)
language sql stable security definer set search_path = public as $$
  select id, public_staff_name(full_name), phone, area from profiles where role = 'instructor' and active and auth.uid() is not null order by full_name $$;
create or replace function portal_open_slots() returns table(id uuid, instructor_id uuid, instructor text, area text, starts_at timestamptz, ends_at timestamptz, note text, asked boolean)
language sql stable security definer set search_path = public as $$
  select o.id, o.instructor_id, public_staff_name(p.full_name), coalesce(o.area, p.area), o.starts_at, o.ends_at, o.note,
    exists(select 1 from drive_requests r where r.slot_id = o.id and r.status = 'open' and r.student_id in (select my_student_ids()))
  from open_slots o join profiles p on p.id = o.instructor_id
  where o.status in ('open','asked') and o.starts_at > now() + interval '2 hours' and auth.uid() is not null order by o.starts_at limit 40 $$;
create or replace function sender_names(ids uuid[]) returns table(id uuid, full_name text, role app_role) language sql stable security definer set search_path = public as $$
  select id, case when is_staff() or role not in ('developer','admin','instructor') then full_name else public_staff_name(full_name) end, role
  from profiles where id = any(ids) and auth.uid() is not null $$;
create or replace function find_makeup(p_class_no integer) returns table(session_id uuid, class_code text, location text, date date, start_time time, end_time time, instructor text)
language sql stable security definer set search_path = public as $$
  select cs.id, c.code, l.name, cs.date, cs.start_time, cs.end_time, coalesce(t.full_name, p.full_name)
  from class_sessions cs join classes c on c.id = cs.class_id left join locations l on l.id = c.location_id
  left join profiles p on p.id = c.instructor_id left join profiles t on t.id = cs.taught_by
  where cs.class_no = p_class_no and cs.date >= current_date and auth.uid() is not null order by cs.date, cs.start_time limit 8 $$;

create or replace function set_student_check(p_student uuid, p_field text, p_value boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  if student_is_locked(p_student) then raise exception 'LOCKED: This student has graduated, so their records are read-only.'; end if;
  if p_field = 'birth_cert' then update students set birth_cert = p_value where id = p_student;
  elsif p_field = 'policy' then update students set policy_signed_at = case when p_value then coalesce(policy_signed_at, now()) end where id = p_student;
  elsif p_field = 'family_10h' then update students set family_10h = p_value where id = p_student;
  elsif p_field = 'sign_test' then update students set sign_test = p_value where id = p_student;
  elsif p_field = 'contract_signed' then update students set contract_signed = p_value where id = p_student;
  elsif p_field = 'glasses' then update students set glasses = p_value where id = p_student;
  else raise exception 'Unknown field'; end if;
end $$;

-- ---------- triggers ----------
create trigger protect_developer before insert or update or delete on profiles for each row execute function protect_developer();
create trigger instructors_expiry before insert or update on instructors for each row execute function set_license_expiry();
create trigger lessons_check before insert or update on lessons for each row execute function check_lesson();
create trigger trg_forfeit_charge after update of status on lessons for each row execute function forfeit_charge();
create trigger trg_lesson_texts after insert or update of starts_at, instructor_id, status on lessons for each row execute function lesson_texts();
create trigger drive_requests_limit before insert on drive_requests for each row execute function limit_requests();
create trigger trg_outbox_kick after insert on outbox referencing new table as new_rows for each statement execute function outbox_kick();
create trigger trg_lock_on_green_card after insert or update of status on green_cards for each row execute function lock_on_green_card();

do $$
declare t text;
begin
  foreach t in array array['students','lessons','attendance','chapter_marks','grades','charges','payments','classes','vehicles','instructors','pay_items','pay_rates','green_cards'] loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function audit()', t || '_audit', t); end loop;
  -- graduated students: records read-only (money may still come in, so payments aren't locked)
  foreach t in array array['students','lessons','attendance','chapter_marks','grades','student_documents'] loop
    execute format('create trigger %I before insert or update or delete on %I for each row execute function guard_locked()', t || '_locked', t); end loop;
end $$;
-- retention: no deletes for 5 years, no bulk deletes ever
create trigger trg_retain before delete on students for each row execute function retain_records('created_at');
create trigger trg_retain before delete on lessons for each row execute function retain_records('starts_at');
create trigger trg_retain before delete on chapter_marks for each row execute function retain_records('updated_at');
create trigger trg_retain before delete on charges for each row execute function retain_records('created_at');
create trigger trg_retain before delete on payments for each row execute function retain_records('created_at');
create trigger trg_retain before delete on classes for each row execute function retain_records('start_date');
create trigger trg_retain before delete on class_sessions for each row execute function retain_records('date');
create trigger trg_retain before delete on grade_items for each row execute function retain_records('created_at');
create trigger trg_retain before delete on green_cards for each row execute function retain_records('issued_at');
create trigger trg_retain before delete on instructors for each row execute function retain_records('created_at');
create trigger trg_retain before delete on lesson_notes for each row execute function retain_records('created_at');
create trigger trg_retain before delete on student_documents for each row execute function retain_records('uploaded_at');
create trigger trg_retain before delete on class_documents for each row execute function retain_records('uploaded_at');
create trigger trg_retain before delete on records_exports for each row execute function retain_records('created_at');
do $$
declare t text;
begin
  foreach t in array array['students','lessons','attendance','chapter_marks','grades','charges','payments','classes','class_sessions','grade_items','green_cards',
                           'instructors','lesson_notes','student_documents','class_documents','records_exports','audit_log'] loop
    execute format('create trigger trg_retain_trunc before truncate on %I for each statement execute function retain_no_truncate()', t); end loop;
end $$;
