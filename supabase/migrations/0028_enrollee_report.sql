-- 0028: Enrollee report (DSMV 99) — due before each class's 3rd meeting (Saf-C 3110.18).
--  * Built from the opening-day form; the form now asks for sex (M/F) because the DMV form requires it.
--  * Any staff member can mark a class's report as sent (recorded with who and when).
--  * dsmv99_due(): started classes whose report hasn't been sent, with the 3rd-meeting deadline (menu badge + overview).
alter table classes add column if not exists dsmv99_sent_by uuid references profiles(id) on delete set null;

create or replace function set_dsmv99_sent(p_class uuid, p_sent boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  update classes set dsmv99_sent_at = case when p_sent then now() end, dsmv99_sent_by = case when p_sent then auth.uid() end where id = p_class;
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), 'classes', p_class::text, case when p_sent then 'DSMV99_SENT' else 'DSMV99_UNSENT' end, null);
end $$;

create or replace function dsmv99_due() returns table(class_id uuid, code text, first_class date, third_class date) language sql stable security definer set search_path = public as $$
  select c.id, c.code, min(s.date), (array_agg(s.date order by s.date))[3]
  from classes c join class_sessions s on s.class_id = c.id
  where is_staff() and c.dsmv99_sent_at is null and c.status <> 'completed'
  group by c.id, c.code having min(s.date) <= current_date
$$;
revoke execute on function set_dsmv99_sent(uuid, boolean), dsmv99_due() from public, anon;
grant execute on function set_dsmv99_sent(uuid, boolean), dsmv99_due() to authenticated;

do $$ declare d text; d0 text; begin
  d := pg_get_functiondef('public.intake_submit(uuid, jsonb)'::regprocedure); d0 := d;
  d := replace(d, $q$array['first_name','last_name','dob',$q$, $q$array['first_name','last_name','sex','dob',$q$);
  d := replace(d, $q$  begin v_dob := (p->>'dob')::date;$q$, $q$  if upper(p->>'sex') not in ('M','F') then raise exception 'Please choose M or F.'; end if;
  begin v_dob := (p->>'dob')::date;$q$);
  d := replace(d, $q$dob = (p->>'dob')::date,
    email$q$, $q$dob = (p->>'dob')::date, sex = upper(p->>'sex'),
    email$q$);
  if d = d0 or d not like '%sex = upper(p->>''sex'')%' or d not like '%Please choose M or F%' then raise exception 'intake_submit patch failed'; end if;
  execute d;
end $$;
