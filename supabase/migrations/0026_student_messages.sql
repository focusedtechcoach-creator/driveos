-- 0026: Student ↔ instructor/office messages are the student's alone — parents never see or post in them
-- (RLS already limits threads to staff and the student login; this removes the demo's parent message from Ava's thread).
delete from messages m using profiles p where p.id = m.sender_id and p.role = 'parent' and p.is_demo and m.student_id is not null;
do $$ declare d text; d0 text; begin
  d := pg_get_functiondef('public.seed_demo(jsonb)'::regprocedure); d0 := d;
  d := replace(d, $q$    (ava, u_dana, 'Hi, is the rest of the balance due before the final exam?', now() - interval '1 day'),
$q$, '');
  if d = d0 or d like '%balance due before the final%' then raise exception 'seed_demo patch failed'; end if;
  execute d;
end $$;
