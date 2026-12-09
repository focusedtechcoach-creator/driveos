-- 0023: Students never see payments. Only the parent/payer login sees balances and pays.
--  * my_paying_student_ids(): only 'parent' relations (a student login never pays, even an adult's).
--    An adult who pays for themself gets a separate parent/payer login.
--  * Demo: Noah Evans (private drives) gets a parent, Laura Evans, so the forfeit → parent-pays flow can be shown.

create or replace function my_paying_student_ids() returns setof uuid language sql stable security definer set search_path = public as
$$ select su.student_id from student_users su join profiles p on p.id = su.profile_id
   where su.profile_id = auth.uid() and p.active and su.relation = 'parent' $$;

do $$ declare d text; d0 text; begin
  d := pg_get_functiondef('public.seed_demo(jsonb)'::regprocedure); d0 := d;
  d := replace(d, $q$'NH', '03820', 'student',$q$, $q$'NH', '03820', 'parent',$q$);
  d := replace(d, $q$(noah, u_noah, 'student');$q$,
    $q$(noah, u_noah, 'student');
  if (p->>'laura') is not null then
    insert into student_users(student_id, profile_id, relation) values (noah, (p->>'laura')::uuid, 'parent');
    update students set parent_name = 'Laura Evans', parent_phone = '(603) 555-0198', parent_email = 'laura.evans@example.com' where id = noah;
  end if;$q$);
  if d = d0 or d not like '%(p->>''laura'')%' or d like $q$%'NH', '03820', 'student',%$q$ then raise exception 'seed_demo patch failed'; end if;
  execute d;
end $$;
