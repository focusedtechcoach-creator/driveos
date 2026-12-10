-- 0035: State paperwork is Admin-only; everyone can see each student's paperwork checklist.
--  * is_state_admin(): Admin and Developer. Only they can issue/void green cards (DSMV 210) and mark the
--    DSMV 99 enrollee report sent. (The app also hides the state tabs from everyone else.)
--  * student_paperwork(student): required documents + final exam copy + prior-hours letter + DSMV 210,
--    each 'submitted' / 'needed' / 'not_due'. Readable by staff, the student and the paying parent.
create or replace function is_state_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('admin','developer'), false) $$;

drop policy if exists gc_ins on green_cards;
create policy gc_ins on green_cards for insert with check (is_state_admin());
drop policy if exists gc_upd on green_cards;
create policy gc_upd on green_cards for update using (is_state_admin()) with check (is_state_admin());

create or replace function set_dsmv99_sent(p_class uuid, p_sent boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_state_admin() then raise exception 'Only an Admin can mark state reports sent'; end if;
  update classes set dsmv99_sent_at = case when p_sent then now() end, dsmv99_sent_by = case when p_sent then auth.uid() end where id = p_class;
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), 'classes', p_class::text, case when p_sent then 'DSMV99_SENT' else 'DSMV99_UNSENT' end, null);
end $$;

create or replace function student_paperwork(p_student uuid) returns table(key text, label text, status text, ord int)
language sql stable security definer set search_path = public as $$
  with s as (
    select s.*, c.end_date from students s left join classes c on c.id = s.class_id
    where s.id = p_student and s.kind = 'driver_ed'
      and (is_staff() or s.id in (select my_student_ids()) or s.id in (select my_paying_student_ids()))
  ), d as (select distinct doc_key from student_documents where student_id = p_student)
  select r->>'key', r->>'label',
    case when (case r->>'key'
        when 'birth_cert' then coalesce(s.birth_cert, false) when 'contract' then coalesce(s.contract_signed, false)
        when 'family_10h' then coalesce(s.family_10h, false) when 'policy' then s.policy_signed_at is not null
        when 'device_policy' then s.device_policy_signed_at is not null else false end)
      or exists (select 1 from d where d.doc_key = r->>'key') then 'submitted' else 'needed' end, ord::int
  from s, jsonb_array_elements(coalesce((select value from settings where key = 'required_documents'), '[]'::jsonb)) with ordinality e(r, ord)
  union all
  select 'final_exam', 'Final exam (graded copy)',
    case when exists (select 1 from d where doc_key = 'final_exam') then 'submitted'
         when s.status = 'completed' or (s.end_date is not null and s.end_date < current_date) then 'needed' else 'not_due' end, 100 from s
  union all
  select 'prior_hours', 'Letter for hours from another program',
    case when exists (select 1 from d where doc_key = 'prior_hours') then 'submitted' else 'needed' end, 101
    from s where coalesce(s.prior_btw_min, 0) + coalesce(s.prior_obs_min, 0) > 0
  union all
  select 'dsmv210', 'Completion certificate (DSMV 210 green card)',
    case when exists (select 1 from green_cards g where g.student_id = s.id and g.status = 'issued') then 'submitted'
         when s.status = 'completed' then 'needed' else 'not_due' end, 102 from s
  order by 4
$$;
revoke all on function student_paperwork(uuid) from public, anon;
grant execute on function student_paperwork(uuid) to authenticated;
